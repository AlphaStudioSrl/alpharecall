import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import { apiFetch, errorText, peekGet } from "@/admin/lib/api";
import { DASHBOARD_ROWS } from "@/admin/hooks/use-dashboard";
import { ApiRequestError, RateLimitError, isMissingRoute } from "@/admin/lib/rate-limit";
import { CHAT_INBOX_CHANGED, markThreadRead, markThreadsRead, type InboxStateUpdate } from "@/admin/lib/chat-inbox";
import { createPoller, type PollContext, type Poller } from "@/admin/lib/poll";
import { toast } from "sonner";
import { useNotificationPreferences, type NotificationType } from "@/admin/lib/notification-preferences";
import { appointmentEmail, appointmentName, personName } from "@/admin/lib/record-fields";
import { appointmentDate, appointmentService, clock, shortDay } from "@/admin/components/conversions/request-model";
import type { AppointmentRecord } from "@/admin/hooks/use-conversions-data";
import { anonymousVisitorLabel, previewTitle } from "@/admin/components/conversations/inbox-format";
import { createT, getStoredLang, type TFunction } from "@/admin/lib/i18n";

const POLL_MS = 30000;
/** Unread chats are read 200 a page; the bell shows counts, so three pages (600) is plenty. */
const UNREAD_PAGE = 200;
const UNREAD_MAX_PAGES = 3;

export interface NotificationItem {
  id: string;
  type: NotificationType;
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
  conversationId?: number;
  unreadMessages?: number;
  lastVisitorMessageId?: number;
  /** Who a chat notification is from, as the inbox names them ("Visitatore 271"). */
  person?: string;
  meta?: Record<string, unknown>;
}

function storageKeyFor(name: string): string {
  const config = window.AlphaRecallAdmin as (typeof window.AlphaRecallAdmin & { currentUser?: { id: number } });
  return `${name}:${config?.siteUrl ?? ""}:${config?.settings?.tenant_id ?? ""}:${config?.currentUser?.id ?? ""}`;
}

export function notificationStorageKey(): string {
  return storageKeyFor("ar-notifications-read");
}

/** The rows "Cancella tutto" removed: every poll reads them again from the server. */
export function dismissedStorageKey(): string {
  return storageKeyFor("ar-notifications-dismissed");
}

/**
 * The read set keeps the newest ids only: it grew by one entry for every
 * notification ever read in that browser, and was parsed at every load.
 * The bell lists far fewer than this at once.
 */
export const READ_IDS_MAX = 2000;

/** The newest `max` ids, oldest first (a Set keeps the order they were read in). */
export function newestReadIds(ids: Iterable<unknown>, max = READ_IDS_MAX): string[] {
  const list = [...ids].filter((id): id is string => typeof id === "string");
  return list.length > max ? list.slice(list.length - max) : list;
}

function loadIds(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return new Set(newestReadIds(Array.isArray(parsed) ? parsed : []));
  } catch {
    return new Set();
  }
}

function storeIds(key: string, ids: Set<string>) {
  try {
    localStorage.setItem(key, JSON.stringify(newestReadIds(ids)));
  } catch {
    // Private browsing and storage quotas must not break notification actions.
  }
}

export function getReadIds(): Set<string> {
  return loadIds(notificationStorageKey());
}

export function saveReadIds(ids: Set<string>) {
  storeIds(notificationStorageKey(), ids);
}

function collectionItems(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  const record = value as Record<string, unknown> | null;
  const items = record?.items;
  return Array.isArray(items) ? items as Record<string, unknown>[] : [];
}

/**
 * An appointment row of the API as the typed record the Richieste helpers
 * read. Every field is checked: a row from an older API (no starts_at, a
 * user_info that is not an object) gives an empty value, never a wrong type.
 */
export function appointmentFromRow(row: Record<string, unknown>): AppointmentRecord {
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  const optional = (value: unknown) => (typeof value === "string" ? value : null);
  const info = row.user_info;
  const id = Number(row.id);
  return {
    id: Number.isFinite(id) ? id : 0,
    user_info: info && typeof info === "object" && !Array.isArray(info) ? (info as Record<string, unknown>) : {},
    timeslot: text(row.timeslot),
    starts_at: optional(row.starts_at),
    ends_at: optional(row.ends_at),
    timezone: optional(row.timezone),
    status: text(row.status),
    created_at: text(row.created_at),
  };
}

/** "Paola Gatti · Seduta di igiene · mer 9 dic, 15:00", as the Richieste card reads. */
export function appointmentNotificationText(
  a: AppointmentRecord,
  t: TFunction = createT(getStoredLang()),
): string {
  const name = appointmentName(a) || appointmentEmail(a) || t("conversions.board.visitor");
  const when = appointmentDate(a);
  const slot = when ? `${shortDay(when)}, ${clock(when)}` : String(a.timeslot || "");
  return [name, appointmentService(a), slot].filter(Boolean).join(" · ");
}

/** The kinds the Ctrl K palette names too (SUBMISSION_LABEL); any other is a plain request. */
const SUBMISSION_TYPE_KEYS: Record<string, string> = {
  quote: "nav.palette.quote",
  callback: "nav.palette.callback",
  job_application: "nav.palette.job",
};

/** "Mario Rossi · Preventivo impianto", or the kind of request when it has no subject. */
export function submissionNotificationText(
  row: Record<string, unknown>,
  t: TFunction = createT(getStoredLang()),
): string {
  const name = personName(row.name) || t("conversions.board.visitor");
  const subject = String(row.subject || "").trim();
  return `${name} · ${subject || t(SUBMISSION_TYPE_KEYS[String(row.type)] ?? "nav.palette.inquiry")}`;
}

/** Escalations nobody has taken yet (the API's _ESCALATION_OPEN_STATUSES). */
const OPEN_ESCALATION_STATUSES = new Set(["pending", "delivered", "failed"]);

/** Convert the chat thread summary into notification entries for the bell. */
export function buildChatNotifications(
  value: unknown,
  t: TFunction = createT(getStoredLang()),
): NotificationItem[] {
  const result: NotificationItem[] = [];

  for (const thread of collectionItems(value)) {
    if (!thread || typeof thread !== "object") continue;
    const threadId = Number(thread.id);
    if (!Number.isSafeInteger(threadId) || threadId <= 0 || thread.thread_type === "support") continue;
    const unread = Number(thread.unread_count);
    if (!Number.isSafeInteger(unread) || unread <= 0) continue;
    const message = thread.last_visitor_message && typeof thread.last_visitor_message === "object"
      ? thread.last_visitor_message as Record<string, unknown>
      : null;
    const messageId = Number(message?.id);
    if (message?.role !== "user" || !Number.isSafeInteger(messageId) || messageId <= 0) continue;
    if (message.thread_id != null && Number(message.thread_id) !== threadId) continue;
    const messageText = String(message.content || "").trim();
    const visitor = thread.visitor && typeof thread.visitor === "object"
      ? thread.visitor as Record<string, unknown>
      : null;
    // No name: "Visitatore <visitor id>", the label the inbox shows for this
    // person. Without a visitor id the title stands in, unless it is the
    // visitor's first message again ("Ciao vorrei... - Ciao vorrei..."). Then
    // the message alone.
    const title = String(thread.title || "").trim();
    const visitorId = Number(visitor?.id ?? thread.visitor_id);
    const visitorName = String(personName(thread.visitor_name) || personName(visitor?.display_name) || visitor?.email
      || (Number.isSafeInteger(visitorId) && visitorId > 0 ? anonymousVisitorLabel(visitorId, t) : "")
      || (previewTitle(title, "", messageText) ? title : ""));

    const isInitialChat = Number(thread.last_read_message_id || 0) === 0;
    result.push({
      id: `thread-${threadId}-${messageId}`,
      type: isInitialChat ? "chat" : "message",
      title: isInitialChat ? "notifications.chat" : "notifications.message",
      description: (visitorName ? `${visitorName} - ${messageText.slice(0, 120)}` : messageText.slice(0, 120)).trim(),
      timestamp: String(message.created_at || thread.created_at || ""),
      read: false,
      conversationId: threadId,
      unreadMessages: unread,
      lastVisitorMessageId: messageId,
      ...(visitorName ? { person: visitorName } : {}),
    });
  }

  return result;
}

/* ------------------------------------------------------------------ */
/*  One poll for the bell and the Inbox count                          */
/* ------------------------------------------------------------------ */

/**
 * What the top bar reads every 30 s: the newest rows of five collections and
 * the unread chats (the bell), and the inbox counts (the Inbox badge). They
 * used to be two pollers and six REST requests, each a full WordPress boot;
 * now one poller asks GET /notifications/summary for all of them at once
 * (the plugin reads them from the API one after another, server side) and
 * hands each hook its part.
 */
export type BellSection = "escalations" | "appointments" | "submissions" | "feedback" | "leads" | "unread" | "counts";
const BELL_SECTIONS: readonly BellSection[] = ["escalations", "appointments", "submissions", "feedback", "leads", "unread", "counts"];
const ROW_SECTIONS = new Set<BellSection>(["escalations", "appointments", "submissions", "feedback", "leads"]);
/**
 * Each section's own route, as the summary reads it: what an older plugin
 * without /notifications/summary is asked instead (and what tests answer).
 */
export const BELL_SECTION_PATHS: Record<BellSection, string> = {
  escalations: "/tools/escalations?limit=50",
  appointments: "/tools/appointments?limit=20",
  submissions: "/contact-submissions?limit=20",
  feedback: "/feedback?limit=20",
  leads: "/tools/leads?limit=20",
  unread: `/chat-threads?limit=${UNREAD_PAGE}&unread_only=true&offset=0`,
  counts: "/chat-threads/counts",
};
export const BELL_SUMMARY_PATH = "/notifications/summary";

/**
 * One round's answers, by section. `unread` resolves to { items, truncated }
 * (every unread page read), `counts` to the number of chats waiting for a
 * person; the collections to the API's answer as is.
 */
export type BellRound = Partial<Record<BellSection, PromiseSettledResult<unknown>>>;

interface BellListener {
  sections: readonly BellSection[];
  onStart?: () => void;
  onRound: (round: BellRound) => void;
}

const bellListeners = new Set<BellListener>();
let bellPoller: Poller | null = null;
/** The summary route answered "no such route" (an older plugin): each section's own route from then on. */
let summaryMissing = false;
/** /chat-threads/counts is missing (an older API): the count comes from the first page of the list. */
let countsMissing = false;

/** Tests only: forget what earlier rounds learnt about missing routes. */
export function resetBellRoutes() {
  summaryMissing = false;
  countsMissing = false;
}

const settle = <T,>(promise: Promise<T>): Promise<PromiseSettledResult<T>> => promise.then(
  (value) => ({ status: "fulfilled", value }) as const,
  (reason: unknown) => ({ status: "rejected", reason }) as const,
);

/** How old Oggi's copy of a collection may be for the bell to read it instead of asking. */
const SHARED_MAX_AGE_MS = 5000;

/** The unread pages after the first, up to UNREAD_MAX_PAGES; `truncated` says there are more. */
async function allUnread(first: unknown, init: RequestInit) {
  const page = first as { items?: unknown; total?: unknown } | null;
  const items: Record<string, unknown>[] = Array.isArray(page?.items) ? [...page.items as Record<string, unknown>[]] : [];
  let total = Number(page?.total) || items.length;
  let last = items.length;
  for (let pages = 1; pages < UNREAD_MAX_PAGES && last > 0 && items.length < total && !init.signal?.aborted; pages += 1) {
    const res = await apiFetch<{ items: Record<string, unknown>[]; total: number }>(
      `/chat-threads?limit=${UNREAD_PAGE}&unread_only=true&offset=${items.length}`, init,
    );
    last = res.items.length;
    items.push(...res.items);
    total = Number(res.total) || items.length;
  }
  return { items, truncated: items.length < total };
}

/** Chats waiting for a person, counted on the list's first 200 (an API without the counts route). */
async function waitingFromList(init: RequestInit): Promise<number> {
  const res = await apiFetch<unknown>("/chat-threads?limit=200", init);
  return collectionItems(res).filter(
    (thread) => thread.thread_type !== "support" && (thread.status === "handoff" || thread.status === "escalated")
  ).length;
}

/** One round: Oggi's own requests where they are fresh, the summary for the rest. */
export async function readBellRound(wanted: readonly BellSection[], init: RequestInit): Promise<BellRound> {
  const round: BellRound = {};
  // Oggi and Statistiche fetch these collections themselves (more rows, same
  // newest ones): in flight or a few seconds old, their answer serves.
  const shared = await Promise.all(wanted.map(async (section) => {
    if (!ROW_SECTIONS.has(section)) return null;
    const pending = peekGet<unknown>(DASHBOARD_ROWS[section as keyof typeof DASHBOARD_ROWS], SHARED_MAX_AGE_MS);
    return pending ? [section, await settle(pending)] as const : null;
  }));
  for (const entry of shared) {
    // Oggi's request failing is no reason to lose this collection: the bell asks itself.
    if (entry && entry[1].status === "fulfilled") round[entry[0]] = entry[1];
  }
  const ask = wanted.filter((section) => !round[section] && !(section === "counts" && countsMissing));

  if (ask.length && !summaryMissing) {
    try {
      const res = await apiFetch<{ sections?: Record<string, { ok?: boolean; data?: unknown; status?: unknown; error?: unknown }> }>(
        `${BELL_SUMMARY_PATH}?sections=${ask.join(",")}`, init,
      );
      for (const section of ask) {
        const entry = res?.sections?.[section];
        round[section] = entry?.ok
          ? { status: "fulfilled", value: entry.data }
          : { status: "rejected", reason: new ApiRequestError(String(entry?.error || "Upstream request failed."), Number(entry?.status) || 502) };
      }
    } catch (error) {
      if (init.signal?.aborted) throw error;
      if (isMissingRoute(error, BELL_SUMMARY_PATH)) summaryMissing = true;
      else for (const section of ask) round[section] = { status: "rejected", reason: error };
    }
  }
  if (summaryMissing) {
    const own = ask.filter((section) => !round[section]);
    const answers = await Promise.all(own.map((section) => settle(apiFetch<unknown>(BELL_SECTION_PATHS[section], init))));
    own.forEach((section, i) => { round[section] = answers[i]; });
  }

  const unread = round.unread;
  if (unread?.status === "fulfilled") round.unread = await settle(allUnread(unread.value, init));

  if (wanted.includes("counts")) {
    const counts = round.counts;
    if (counts?.status === "fulfilled") {
      const waiting = Number((counts.value as { waiting?: unknown } | null)?.waiting);
      if (Number.isFinite(waiting) && waiting >= 0) round.counts = { status: "fulfilled", value: waiting };
      else countsMissing = true; // Some other answer: not this route.
    } else if (counts?.status === "rejected" && isMissingRoute(counts.reason, "/chat-threads/counts")) {
      countsMissing = true;
    }
    if (countsMissing && (!counts || counts.status === "fulfilled" || isMissingRoute(counts.reason, "/chat-threads/counts"))) {
      round.counts = await settle(waitingFromList(init));
    }
  }
  return round;
}

async function runBellRound({ init }: PollContext) {
  // The first run starts in the bell's mount effect, which React runs before
  // the page's effects (and the Inbox badge's) of the same commit: one
  // microtask lets the page send its requests first and every reader join.
  await Promise.resolve();
  const listeners = [...bellListeners];
  const wanted = BELL_SECTIONS.filter((section) => listeners.some((listener) => listener.sections.includes(section)));
  if (!wanted.length) return;
  for (const listener of listeners) listener.onStart?.();
  const round = await readBellRound(wanted, init);
  if (init.signal?.aborted) return;
  for (const listener of listeners) if (bellListeners.has(listener)) listener.onRound(round);

  // What reached the screen stays; a rate limit or a total failure is
  // still the poller's to back off from.
  const failures = wanted.flatMap((section) => round[section]?.status === "rejected" ? [(round[section] as PromiseRejectedResult).reason] : []);
  const limited = failures.find((reason) => reason instanceof RateLimitError);
  if (limited) throw limited;
  if (failures.length && failures.length === wanted.length) throw failures[0];
}

/** Join the top bar's poll (started by the first reader, stopped with the last). */
function joinBellPoll(listener: BellListener): () => void {
  bellListeners.add(listener);
  if (!bellPoller) {
    bellPoller = createPoller(runBellRound, { intervalMs: POLL_MS, path: BELL_SUMMARY_PATH });
    bellPoller.start();
  } else {
    // A reader joining a running poll gets its part soon, not in 30 s.
    bellPoller.refresh();
  }
  return () => {
    bellListeners.delete(listener);
    if (bellListeners.size || !bellPoller) return;
    bellPoller.stop();
    bellPoller = null;
  };
}

/** Read now (after the round in flight, if any). */
function refreshBellPoll(): Promise<void> {
  return bellPoller?.runNow() ?? Promise.resolve();
}

/**
 * The top bar's reads, by section, every 30 s while mounted and `enabled`.
 * `onRound` is read fresh on every round.
 */
export function useBellPoll(
  sections: readonly BellSection[],
  onRound: (round: BellRound) => void,
  { enabled = true, onStart }: { enabled?: boolean; onStart?: () => void } = {},
) {
  const onRoundRef = useRef(onRound);
  onRoundRef.current = onRound;
  const onStartRef = useRef(onStart);
  onStartRef.current = onStart;
  const key = sections.join(",");
  useEffect(() => {
    if (!enabled) return;
    return joinBellPoll({
      sections: key.split(",") as BellSection[],
      onStart: () => onStartRef.current?.(),
      onRound: (round) => onRoundRef.current(round),
    });
  }, [enabled, key]);
  return refreshBellPoll;
}

/** A section this round did not read. */
const NOT_READ: PromiseSettledResult<unknown> = { status: "rejected", reason: null };

const BELL_OWN_SECTIONS: readonly BellSection[] = ["escalations", "appointments", "submissions", "feedback", "leads", "unread"];

export function useNotifications() {
  const preferences = useNotificationPreferences();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [truncated, setTruncated] = useState(false);
  // Until the first round ends, an empty list says nothing yet.
  const [loading, setLoading] = useState(true);
  // The last round read none of the sections: an empty list is not "nothing new".
  const [failed, setFailed] = useState(false);
  const readIdsRef = useRef(getReadIds());
  const dismissedIdsRef = useRef(loadIds(dismissedStorageKey()));
  const loadVersion = useRef(0);

  // A round that started before a chat was read here must not undo that read.
  const roundVersion = useRef(0);
  const startRound = useCallback(() => {
    roundVersion.current = ++loadVersion.current;
  }, []);
  // Each round of the top bar's poll (useBellPoll): its failures drive the backoff there.
  const applyRound = useCallback((round: BellRound) => {
    const version = roundVersion.current;
    const chatThreadsRes = (round.unread ?? NOT_READ) as PromiseSettledResult<{ items: Record<string, unknown>[]; truncated: boolean }>;
    const escalations = round.escalations ?? NOT_READ;
    const appointments = round.appointments ?? NOT_READ;
    const submissionsRes = round.submissions ?? NOT_READ;
    const feedbackRes = round.feedback ?? NOT_READ;
    const leadsRes = round.leads ?? NOT_READ;

    const readIds = readIdsRef.current;
    const notifications: NotificationItem[] = [];

    if (chatThreadsRes.status === "fulfilled") {
      notifications.push(...buildChatNotifications(chatThreadsRes.value));
    }

    // Escalations → notifications
    if (escalations.status === "fulfilled") {
      // The 50 newest, whichever request answered (Oggi's has 200). One that
      // was taken over or resolved has nothing left to say, whatever its age.
      for (const e of collectionItems(escalations.value).slice(0, 50)) {
        if (!OPEN_ESCALATION_STATUSES.has(String(e.status || "pending"))) continue;
        const id = `esc-${e.id}`;
        notifications.push({
          id,
          type: "escalation",
          title: "notifications.escalation",
          description: String(e.issue || ""),
          timestamp: String(e.created_at || ""),
          read: readIds.has(id),
          conversationId: e.conversation_id as number | undefined,
          meta: e,
        });
      }
    }

    // Recent appointments → notifications (last 24h, status=scheduled)
    if (appointments.status === "fulfilled") {
      const raw = appointments.value;
      const list = Array.isArray(raw) ? raw : (raw as Record<string, unknown>)?.items || [];
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      for (const a of list as Record<string, unknown>[]) {
        const created = String(a.created_at || "");
        if (created < cutoff) continue;
        const id = `appt-${a.id}`;
        notifications.push({
          id,
          type: "appointment",
          title: "notifications.appointment",
          description: appointmentNotificationText(appointmentFromRow(a)),
          timestamp: created,
          read: readIds.has(id),
        });
      }
    }

    // Contact submissions → notifications (last 24h)
    if (submissionsRes.status === "fulfilled") {
      const raw = submissionsRes.value;
      const list = Array.isArray(raw) ? raw : (raw as Record<string, unknown>)?.items || [];
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      for (const s of list as Record<string, unknown>[]) {
        const created = String(s.created_at || "");
        if (created < cutoff) continue;
        const id = `sub-${s.id}`;
        notifications.push({
          id,
          type: "submission",
          title: "notifications.submission",
          description: submissionNotificationText(s),
          timestamp: created,
          read: readIds.has(id),
          meta: s,
        });
      }
    }

    // Feedback → notifications (last 24h)
    if (feedbackRes.status === "fulfilled") {
      const raw = feedbackRes.value;
      const list = Array.isArray(raw) ? raw : (raw as Record<string, unknown>)?.items || [];
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      for (const f of list as Record<string, unknown>[]) {
        const created = String(f.created_at || "");
        if (created < cutoff) continue;
        const id = `fb-${f.id}`;
        notifications.push({
          id,
          type: "feedback",
          title: "notifications.feedback",
          description: `${"★".repeat(Number(f.rating) || 0)} ${String(f.comment || "").slice(0, 60)}`,
          timestamp: created,
          read: readIds.has(id),
          meta: f,
        });
      }
    }

    // Leads → notifications (last 24h)
    if (leadsRes.status === "fulfilled") {
      const raw = leadsRes.value;
      const list = Array.isArray(raw) ? raw : (raw as Record<string, unknown>)?.items || [];
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      for (const l of list as Record<string, unknown>[]) {
        const created = String(l.created_at || "");
        if (created < cutoff) continue;
        const id = `lead-${l.id}`;
        notifications.push({
          id,
          type: "lead",
          title: "notifications.lead",
          description: String(l.email || ""),
          timestamp: created,
          read: readIds.has(id),
          meta: l,
        });
      }
    }

    // Sort by timestamp descending
    const kept = notifications.filter((item) => !dismissedIdsRef.current.has(item.id));
    kept.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    if (version === loadVersion.current) {
      setItems((prev) => chatThreadsRes.status === "fulfilled" ? kept : [
        ...kept, ...prev.filter((item) => item.type === "chat" || item.type === "message"),
      ]);
      if (chatThreadsRes.status === "fulfilled") setTruncated(chatThreadsRes.value.truncated);
      setFailed(BELL_OWN_SECTIONS.every((section) => round[section]?.status !== "fulfilled"));
      setLoading(false);
    }
  }, []);

  // One trigger path: the shared poll, plus one debounced refresh when the
  // tab comes back (no separate focus listener: returning to the tab fired
  // both and loaded every endpoint twice).
  const reload = useBellPoll(BELL_OWN_SECTIONS, applyRound, { onStart: startRound });

  useEffect(() => {
    const changed = (event: Event) => {
      const { threadId, state } = (event as CustomEvent<{ threadId: number; state: InboxStateUpdate }>).detail;
      ++loadVersion.current;
      setItems((prev) => prev.map((item) => {
        if (item.conversationId !== threadId || !item.lastVisitorMessageId) return item;
        const incoming = state.last_visitor_message;
        // A visitor can post between GET and acknowledgement. Keep that new
        // message unread instead of clearing the bell for the old snapshot.
        if ((state.unread_count ?? 0) > 0 && incoming && incoming.id > state.last_read_message_id) {
          return { ...item, id: `thread-${threadId}-${incoming.id}`, type: "message", read: false,
            lastVisitorMessageId: incoming.id, unreadMessages: state.unread_count,
            description: (item.person ? `${item.person} - ${incoming.content.slice(0, 120)}` : incoming.content.slice(0, 120)).trim(),
            timestamp: incoming.created_at };
        }
        return { ...item, read: item.lastVisitorMessageId <= state.last_read_message_id,
          unreadMessages: state.unread_count ?? item.unreadMessages };
      }));
    };
    window.addEventListener(CHAT_INBOX_CHANGED, changed);
    return () => window.removeEventListener(CHAT_INBOX_CHANGED, changed);
  }, []);

  const visibleItems = useMemo(() => items.filter((item) => preferences[item.type]), [items, preferences]);
  const unreadCount = visibleItems.filter((n) => !n.read).length;

  /** Read state of chats lives on the server; the rest only in this browser. */
  const markLocal = useCallback((ids: string[]) => {
    if (!ids.length) return;
    for (const id of ids) readIdsRef.current.add(id);
    if (readIdsRef.current.size > READ_IDS_MAX) readIdsRef.current = new Set(newestReadIds(readIdsRef.current));
    saveReadIds(readIdsRef.current);
    const marked = new Set(ids);
    setItems((prev) => prev.map((n) => (marked.has(n.id) ? { ...n, read: true } : n)));
  }, []);

  const markAsRead = useCallback(async (id: string) => {
    const item = items.find((item) => item.id === id);
    if (item?.conversationId && item.lastVisitorMessageId) {
      try {
        // The bell updates from the CHAT_INBOX_CHANGED this publishes.
        await markThreadRead(item.conversationId, item.lastVisitorMessageId);
      } catch (err) {
        toast.error(errorText(err, createT(getStoredLang())("notifications.markReadFailed")));
      }
      return;
    }
    markLocal([id]);
  }, [items, markLocal]);

  // One request for every chat (POST /chat-threads/read). On an older backend
  // without it: one chat at a time, so "mark all" is a steady trickle of
  // small writes rather than a burst, and a rate limit stops it.
  const markAllAsRead = useCallback(async () => {
    const unread = visibleItems.filter((item) => !item.read);
    const chats = unread.filter((item) => item.conversationId && item.lastVisitorMessageId);
    markLocal(unread.filter((item) => !chats.includes(item)).map((item) => item.id));
    if (!chats.length) return;
    try {
      const moved = await markThreadsRead(chats.map((item) => ({ threadId: item.conversationId!, messageId: item.lastVisitorMessageId! })));
      if (moved) {
        // Moved cursors arrive as CHAT_INBOX_CHANGED; a chat the server left
        // out was already read there.
        const already = new Set(chats.map((item) => item.conversationId!).filter((id) => !moved.includes(id)));
        if (already.size) setItems((prev) => prev.map((n) => (n.conversationId && already.has(n.conversationId) && n.lastVisitorMessageId ? { ...n, read: true } : n)));
        return;
      }
    } catch (err) {
      // The server's own text can be a validation array or English.
      toast.error(err instanceof RateLimitError ? err.message : createT(getStoredLang())("notifications.markAllReadFailed"));
      return;
    }
    for (const item of chats) {
      try {
        await markThreadRead(item.conversationId!, item.lastVisitorMessageId!);
      } catch (err) {
        toast.error(errorText(err, createT(getStoredLang())("notifications.markReadFailed")));
        if (err instanceof RateLimitError) break;
      }
    }
  }, [visibleItems, markLocal]);

  const clearAll = useCallback(async () => {
    // Chats leave by being read on the server; the other rows are remembered
    // here, or the next poll would list them again.
    const dismissed = new Set(dismissedIdsRef.current);
    for (const item of visibleItems) if (!item.lastVisitorMessageId) dismissed.add(item.id);
    dismissedIdsRef.current = new Set(newestReadIds(dismissed));
    storeIds(dismissedStorageKey(), dismissedIdsRef.current);
    await markAllAsRead();
    setItems((prev) => prev.filter((item) => !item.read));
  }, [visibleItems, markAllAsRead]);

  // `truncated`: more unread chats than were read (UNREAD_MAX_PAGES), so the count is a floor.
  return { items: visibleItems, unreadCount, truncated, loading, failed, markAsRead, markAllAsRead, clearAll, reload };
}
