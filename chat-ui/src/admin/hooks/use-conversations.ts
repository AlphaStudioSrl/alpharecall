import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { toast } from "sonner";
import { apiFetch, errorText } from "@/admin/lib/api";
import { staleGet } from "@/admin/lib/get-memory";
import { RateLimitError } from "@/admin/lib/rate-limit";
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { CHAT_INBOX_CHANGED, markThreadRead, markThreadsRead, updateInboxState, type InboxStateUpdate } from "@/admin/lib/chat-inbox";
import { postBulk, type BulkResult } from "@/admin/components/shared/bulk-select";
import { reuseUnchanged } from "@/admin/lib/stable";
import { usePoll } from "@/admin/lib/poll";
import type { ChatAttachment } from "@/lib/chat-attachments";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

export interface ThreadVisitor {
  id: number;
  email: string;
  /** An address typed on a session without a proven one. */
  unverified_email?: string | null;
  display_name?: string;
  avatar_url?: string;
  wp_user_id?: number;
  is_banned?: boolean;
}

export interface ChatThread {
  id: number;
  tenant_id: number;
  visitor_id?: string;
  visitor_name?: string;
  visitor_email?: string;
  visitor?: ThreadVisitor;
  title?: string;
  status: "active" | "resolved" | "pending" | "open" | "closed" | "escalated" | "handoff";
  last_message?: string | Record<string, unknown>;
  last_message_at?: string;
  message_count?: number;
  unread_count?: number;
  is_favorite?: boolean;
  last_read_message_id?: number;
  /** The newest visitor message (inbox state): what "waiting for N min" is measured from. */
  last_visitor_message?: { id: number; role: string; content: string; created_at: string } | null;
  thread_type?: "visitor" | "support";
  created_at: string;
  updated_at?: string;
  /** The visitor closed this waiting chat, or started a new one. Only on chats waiting for a person. */
  visitor_left?: { at: string; reason: "left" | "new_chat"; email?: string | null } | null;
  /** The conversation's tags (inbox tools, every paid plan). */
  tags?: { id: number; name: string }[];
  /** Why the search found this row: a message's words, the case reference or a tag. Only on search answers. */
  match?: { kind: "message" | "reference" | "tag"; text: string; start: number; length: number; role?: string } | null;
  /** Set aside by the spam shield or the team ("Spam" / "Proposte"), and the shield's reasons. */
  spam_label?: "spam" | "pitch" | null;
  spam_signals?: string[];
}

/** Safely extract text from last_message which may be a string or message object */
export function getLastMessageText(msg: unknown): string {
  if (!msg) return "";
  if (typeof msg === "string") return msg;
  if (typeof msg === "object" && msg !== null) {
    const obj = msg as Record<string, unknown>;
    if (typeof obj.content === "string") return obj.content;
    if (typeof obj.text === "string") return obj.text;
  }
  return "";
}

export interface ChatMessage {
  id: number;
  thread_id: number;
  role: "user" | "assistant" | "admin" | "human" | "tool" | "system";
  content: string;
  created_at: string;
  profile_id?: number;
  profile_name?: string;
  profile_avatar?: string;
  attachments?: ChatAttachment[];
  /** Tool the assistant ran for this turn and its visitor-safe result. */
  tool?: string | null;
  tool_output?: Record<string, unknown> | null;
  /** Knowledge answers: what the answer was built from ({ title, url? }). */
  sources?: Array<{ title?: string; url?: string }> | null;
  /** The visitor's thumbs on an assistant answer. */
  rating?: "up" | "down" | null;
  /** An answer the visitor stopped (Stop / Ricomincia): only what they saw. */
  stopped?: boolean;
  /**
   * A reply of this operator on its way to the server: shown at once with a
   * temporary negative id, replaced by the server's message when it lands.
   */
  pending?: boolean;
}

/**
 * "attention" (Da gestire): the assistant handed the chat to the team
 * (handoff/escalated), the same rule as the Inbox count in the top bar.
 * "ai" (Gestite, the id is kept for old links): everything else, the chats
 * the assistant handles on its own and the closed ones, whoever closed them,
 * so Da gestire + Gestite = Tutte. "unread" and "favorites" are filtered by
 * the API.
 */
export type ConversationFilter = "attention" | "ai" | "all" | "unread" | "favorites" | "resolved" | "spam" | "pitch";

/** The spam shield's filters: answered by the API, the only place set-aside conversations show. */
export const SPAM_FILTERS: ReadonlySet<ConversationFilter> = new Set(["spam", "pitch"]);

/** "I miei" / "Non assegnati": by who owns the conversation's support case (Business plan), answered by the API. */
export type CaseOwnerFilter = "me" | "none";

export type ThreadUpdate = { title?: string; status?: string; action?: "takeover" | "resume_ai" };

/** Which control an update came from, so that one shows the pending state. */
export function threadUpdateKey(updates: ThreadUpdate): string {
  if (updates.action) return `action:${updates.action}`;
  if (updates.status !== undefined) return `status:${updates.status}`;
  return "title";
}

/**
 * Fold a PATCH response (the thread detail) into the thread on screen instead
 * of replacing it: the transcript is not list state, list-only fields
 * (message_count, last_message) are not in it, and a response without the
 * visitor must not turn the chat into "Visitatore <thread id>".
 */
export function mergeThreadUpdate(current: ChatThread, updated: Partial<ChatThread> & { messages?: unknown } | null | undefined): ChatThread {
  if (!updated || typeof updated !== "object") return current;
  const { messages: _transcript, visitor, ...fields } = updated;
  const merged: ChatThread = { ...current, ...fields, id: current.id };
  if (visitor) merged.visitor = visitor;
  return merged;
}

/** What the conversation list's bar does to many chats at once. */
export type BulkThreadAction = "close" | "reopen" | "read" | "delete";

const NEEDS_PERSON = new Set<ChatThread["status"]>(["handoff", "escalated"]);
const AI_OWNED = new Set<ChatThread["status"]>(["open", "active", "pending"]);
const CLOSED = new Set<ChatThread["status"]>(["resolved", "closed"]);

export const needsPerson = (thread: ChatThread) => NEEDS_PERSON.has(thread.status);
export const isAiOwned = (thread: ChatThread) => AI_OWNED.has(thread.status);
export const isClosed = (thread: ChatThread) => CLOSED.has(thread.status);
/** The "Gestite" tab: nobody on the team has to do anything (the assistant owns it, or it is closed). */
export const isHandled = (thread: ChatThread) => AI_OWNED.has(thread.status) || CLOSED.has(thread.status);

const PAGE = 200;
/** Search results come in smaller pages: they are read on every pause in typing. */
export const SEARCH_PAGE = 50;
/** The pause in typing after which the search goes to the server. */
export const SEARCH_DEBOUNCE_MS = 300;

/** The API statuses behind each tab, so a search stays inside the tab it was typed in. */
export const FILTER_STATUSES: Partial<Record<ConversationFilter, string>> = {
  attention: "handoff,escalated",
  ai: "open,closed",
  resolved: "closed",
};

export function serverQuery(filter: ConversationFilter, offset = 0) {
  return `/chat-threads?limit=${PAGE}${offset ? `&offset=${offset}` : ""}${filter === "favorites" ? "&favorites_only=true" : ""}${filter === "unread" ? "&unread_only=true" : ""}${SPAM_FILTERS.has(filter) ? `&spam=${filter}` : ""}`;
}

/**
 * The server-side search (app/chat_threads.py): visitor label and number, name,
 * contacts, title, operator name and every message. `operatorId` (a support
 * profile, "Altri filtri" > Operatore) keeps the chats that team member replied
 * in, with or without a term (card gbztrbczsxzr).
 */
export function searchQuery(filter: ConversationFilter, term: string, visitorId: number | null, offset = 0, operatorId: number | null = null, caseOwner: CaseOwnerFilter | null = null, tagId: number | null = null): string {
  const params = new URLSearchParams({ limit: String(SEARCH_PAGE) });
  if (term) params.set("search", term);
  if (offset) params.set("offset", String(offset));
  const statuses = FILTER_STATUSES[filter];
  if (statuses) params.set("status", statuses);
  if (filter === "favorites") params.set("favorites_only", "true");
  if (filter === "unread") params.set("unread_only", "true");
  if (SPAM_FILTERS.has(filter)) params.set("spam", filter);
  if (visitorId !== null) params.set("visitor_id", String(visitorId));
  if (operatorId !== null) params.set("operator_id", String(operatorId));
  if (caseOwner) params.set("case_owner", caseOwner);
  if (tagId !== null) params.set("tag_id", String(tagId));
  return `/chat-threads?${params}`;
}

/** What the box searches for: trimmed, inner runs of spaces as one; "" (no search) for spaces alone. */
export const searchTerm = (value: string) => value.trim().replace(/\s+/g, " ");

/** Tab counts from the server's matches per status. */
export function countsByStatus(byStatus: Record<string, number>): { attention: number; ai: number; all: number } {
  const n = (status: string) => Number(byStatus[status]) || 0;
  return {
    attention: n("handoff") + n("escalated"),
    ai: n("open") + n("closed"),
    all: Object.values(byStatus).reduce((sum, value) => sum + (Number(value) || 0), 0),
  };
}

export type SearchStatus = "idle" | "pending" | "done" | "error";

interface SearchResult {
  key: string;
  items: ChatThread[];
  total: number;
  byStatus: Record<string, number> | null;
}

/**
 * Normalize a collection response that may be wrapped in various shapes:
 * array, { items }, { threads }, { conversations }, { data }, { data.items }, etc.
 */
function normalizeCollection<T>(response: unknown): T[] {
  const r = response as Record<string, unknown> | undefined;
  const candidates = [
    response,
    r?.items,
    r?.threads,
    r?.conversations,
    r?.data,
    (r?.data as Record<string, unknown> | undefined)?.items,
    (r?.data as Record<string, unknown> | undefined)?.threads,
    (r?.data as Record<string, unknown> | undefined)?.conversations,
  ];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate as T[];
    }
  }
  return [];
}

/* ------------------------------------------------------------------ */
/*  Hook                                                               */
/* ------------------------------------------------------------------ */

export interface UseConversationsOptions {
  initialFilter?: ConversationFilter;
  /** Only this visitor's chats (Contatti "Vedi le conversazioni"). */
  visitorId?: number | null;
  /** Only the chats this team member (support profile id) replied in: filtered by the API. */
  operatorId?: number | null;
  /** Only the chats whose open case is the acting user's ("me") or nobody's ("none"): filtered by the API. */
  caseOwner?: CaseOwnerFilter | null;
  /** Only the chats that carry this tag: filtered by the API. */
  tagId?: number | null;
  /**
   * Le persone: the hook drives the chats it is told to open (transcript, poll, replies, status)
   * and never asks for the chat list, which the people list already polls.
   */
  listless?: boolean;
}

/**
 * How long after a row was hovered or focused its transcript may be read from
 * the short GET cache (or the prefetch still in flight) instead of asked for
 * again. The 10 s poll brings anything newer.
 */
export const PREFETCH_FRESH_MS = 10000;

/** Parse a thread detail's transcript (the shape /chat-threads/{id} answers with). */
function transcriptOf(detail: unknown): ChatMessage[] {
  const source = (detail as { messages?: unknown } | null)?.messages ?? detail;
  return normalizeCollection<ChatMessage>(source).map((m, i) => ({
    ...m,
    id: m.id || i,
    content: typeof m.content === "string" ? m.content : String(m.content ?? ""),
    role: m.role || "user",
    created_at: m.created_at || "",
  }));
}

/** `transcript`, with the replies to that thread still on their way (in `prev`) kept at the end. */
function withPending(prev: ChatMessage[], transcript: ChatMessage[], threadId: number): ChatMessage[] {
  const pending = prev.filter((message) => message.pending && message.thread_id === threadId);
  return pending.length ? [...transcript, ...pending] : transcript;
}

/** The transcripts of the last few threads opened, newest last. */
class RecentTranscripts {
  private entries = new Map<number, ChatMessage[]>();
  constructor(private readonly size = 8) {}
  get(threadId: number): ChatMessage[] | undefined {
    return this.entries.get(threadId);
  }
  remember(threadId: number, messages: ChatMessage[]): void {
    this.entries.delete(threadId);
    this.entries.set(threadId, messages);
    while (this.entries.size > this.size) this.entries.delete(this.entries.keys().next().value as number);
  }
  forget(threadId: number): void {
    this.entries.delete(threadId);
  }
}

export function useConversations(isViewing = true, options: UseConversationsOptions = {}) {
  const { t } = useApp();
  const { visitorId = null, operatorId = null, caseOwner = null, tagId = null, listless = false } = options;
  // The first page of up to five minutes ago, if there is one (a return to
  // Messaggi, or the warm-up of lib/page-prefetch): on screen at once while
  // the first load asks again, instead of the list's skeleton.
  const [seed] = useState(() => {
    const kept = staleGet<unknown>(serverQuery(options.initialFilter ?? "all"));
    if (kept === null) return null;
    const raw = normalizeCollection<ChatThread>(kept);
    const count = Number((kept as { total?: unknown } | null)?.total);
    return {
      ids: raw.map((thread) => thread.id),
      threads: raw.filter((thread) => thread.thread_type !== "support"),
      total: Number.isFinite(count) ? count : null,
    };
  });
  const [threads, setThreads] = useState<ChatThread[]>(seed?.threads ?? []);
  const threadsRef = useRef<ChatThread[]>([]);
  threadsRef.current = threads;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Whose transcript `messages` is. While another thread's loads, the last
  // one stays on screen (dimmed) instead of a blank pane and a spinner.
  const [messagesFor, setMessagesFor] = useState<number | null>(null);
  const messagesForRef = useRef<number | null>(null);
  const showingTranscriptOf = useCallback((threadId: number | null) => {
    messagesForRef.current = threadId;
    setMessagesFor(threadId);
  }, []);
  /** When each row's transcript was last prefetched (hover, focus). */
  const prefetchedAt = useRef(new Map<number, number>());
  const pendingSeq = useRef(0);
  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(null);
  const [filter, setFilterState] = useState<ConversationFilter>(options.initialFilter ?? "all");
  const [total, setTotal] = useState<number | null>(seed?.total ?? null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Threads that came from "load more": a poll of the first page keeps them.
  const olderIds = useRef(new Set<number>());
  // Ids of the server's first page. With olderIds this is what the API has
  // paged out so far: the next offset, which a deep-linked thread pulled in
  // on its own must not shift.
  const firstPageIds = useRef(new Set<number>(seed?.ids));
  const quietFirst = useRef(seed !== null);
  // The last transcripts opened, shown at once when one is reopened.
  const transcripts = useRef(new RecentTranscripts());
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The list's own failure, shown above the list (the thread pane is hidden on phones).
  const [listError, setListError] = useState<string | null>(null);

  const selectedIdRef = useRef<number | null>(null);
  const listVersion = useRef(0);
  const messageVersion = useRef(0);
  const readingRef = useRef(new Set<string>());
  /** Reads that failed, keyed by thread, visitor message and newest message: not retried by every poll. */
  const failedReadsRef = useRef(new Set<string>());
  const favoritePending = useRef(new Set<number>());
  const inboxRevision = useRef(0);
  const latestInboxState = useRef(new Map<number, InboxStateUpdate>());
  /** Status/title changes in flight, by thread: one at a time, shown on the control that sent it. */
  const [updating, setUpdating] = useState<Record<number, string>>({});
  const updatePending = useRef(new Set<number>());
  // A list or transcript read that started before a change settled carries
  // the old status: it must not put it back on that thread.
  const threadRevision = useRef(0);
  const settledRevision = useRef(new Map<number, number>());
  const changedSince = (threadId: number, revision: number) => (settledRevision.current.get(threadId) ?? 0) > revision;

  /* ---------- load threads list ---------- */

  /** Resolves with the error when the list could not be read (the poll backs off on it). */
  const loadThreads = useCallback(async (quiet = false): Promise<unknown> => {
    if (listless) return undefined;
    const version = ++listVersion.current;
    const revision = threadRevision.current;
    // The remembered list is on screen: its first refresh is a quiet one.
    if (quietFirst.current) quiet = true;
    quietFirst.current = false;
    if (!quiet) setLoading(true);

    try {
      const res = await apiFetch<unknown>(serverQuery(filter), { cache: "reload" });
      const raw = normalizeCollection<ChatThread>(res);
      const data = raw.filter((thread) => thread.thread_type !== "support");
      if (version !== listVersion.current) return;
      firstPageIds.current = new Set(raw.map((thread) => thread.id));
      setListError(null);
      const count = Number((res as { total?: unknown } | null)?.total);
      setTotal(Number.isFinite(count) ? count : null);
      setThreads((prev) => {
        const kept = prev.filter((thread) => !data.some((d) => d.id === thread.id)
          && (thread.id === selectedIdRef.current || olderIds.current.has(thread.id)));
        const fresh = data.map((thread) => changedSince(thread.id, revision)
          ? prev.find((p) => p.id === thread.id) ?? thread : thread);
        // A quiet poll mostly brings back the same list: keep the same
        // objects (and the same array) so rows and effects do not re-run.
        return reuseUnchanged(prev, kept.length ? [...fresh, ...kept] : fresh, (thread) => thread.id);
      });
    } catch (err) {
      if (version !== listVersion.current) return err;
      setListError(errorText(err, t("inboxPage.errors.list")));
      return err;
    } finally {
      if (version === listVersion.current) setLoading(false);
    }
  }, [filter, t, listless]);

  const pagedCount = () => new Set([...firstPageIds.current, ...olderIds.current]).size;

  /** Next page of the list (the API pages by offset; the list keeps what it has). */
  /**
   * Resolves false when the page could not be read or was empty (callers
   * paging on their own stop there). A page dropped because a newer list read
   * landed meanwhile resolves true: nothing failed, the same offset can be
   * asked again.
   */
  const loadMore = useCallback(async (): Promise<boolean> => {
    const version = listVersion.current;
    setLoadingMore(true);
    try {
      const res = await apiFetch<unknown>(serverQuery(filter, pagedCount()), { cache: "reload" });
      if (version !== listVersion.current) return true;
      const raw = normalizeCollection<ChatThread>(res);
      const count = Number((res as { total?: unknown } | null)?.total);
      if (Number.isFinite(count)) setTotal(count);
      raw.forEach((thread) => olderIds.current.add(thread.id));
      const data = raw.filter((thread) => thread.thread_type !== "support");
      setThreads((prev) => [...prev, ...data.filter((thread) => !prev.some((p) => p.id === thread.id))]);
      return raw.length > 0;
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.errors.more")));
      return false;
    } finally {
      setLoadingMore(false);
    }
  }, [filter, t]);

  const setFilter = useCallback((next: ConversationFilter) => {
    olderIds.current.clear();
    setFilterState(next);
  }, []);

  /* ---------- server-side search ---------- */

  // The box only searches the loaded pages no more: the API looks through
  // every chat of the site (visitor label and number, name, e-mail, phone,
  // thread id, title, every message), inside the tab and the person filter.
  const term = searchTerm(search);
  // The operator filter has no field in the loaded threads: the API answers it, like a search.
  const searchKey = term || operatorId !== null || caseOwner || tagId !== null ? JSON.stringify([term, filter, visitorId, operatorId, caseOwner, tagId]) : "";
  const [found, setFound] = useState<SearchResult | null>(null);
  const foundRef = useRef<SearchResult | null>(null);
  foundRef.current = found;
  const [searchStatus, setSearchStatus] = useState<SearchStatus>("idle");
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchRun = useRef<{ key: string; controller: AbortController | null }>({ key: "", controller: null });
  // A bulk action over "all N" changed rows the search answered: bumping this asks again.
  const [searchNonce, setSearchNonce] = useState(0);

  useEffect(() => {
    searchRun.current.controller?.abort();
    searchRun.current = { key: searchKey, controller: null };
    if (!searchKey) {
      setFound(null);
      setSearchStatus("idle");
      setSearchError(null);
      return;
    }
    setSearchStatus("pending");
    const run = searchRun.current;
    const timer = window.setTimeout(() => {
      const controller = new AbortController();
      run.controller = controller;
      apiFetch<unknown>(searchQuery(filter, term, visitorId, 0, operatorId, caseOwner, tagId), { cache: "reload", signal: controller.signal })
        .then((res) => {
          if (searchRun.current !== run) return;
          const count = Number((res as { total?: unknown } | null)?.total);
          const byStatus = (res as { by_status?: unknown } | null)?.by_status;
          const items = normalizeCollection<ChatThread>(res).filter((thread) => thread.thread_type !== "support");
          setFound({
            key: run.key,
            items,
            total: Number.isFinite(count) ? count : items.length,
            byStatus: byStatus && typeof byStatus === "object" ? byStatus as Record<string, number> : null,
          });
          setSearchError(null);
          setSearchStatus("done");
        })
        .catch((err) => {
          // A newer search (or clearing the box) aborted this one: nothing to say.
          if (searchRun.current !== run || controller.signal.aborted) return;
          setSearchError(errorText(err, t("inboxPage.errors.search")));
          setSearchStatus("error");
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      run.controller?.abort();
    };
    // `searchKey` carries term, filter, visitorId, operatorId, caseOwner and tagId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchKey, searchNonce]);

  /** The next page of search results. */
  const loadMoreResults = useCallback(async (): Promise<boolean> => {
    const run = searchRun.current;
    if (!found || found.key !== run.key) return false;
    setLoadingMore(true);
    try {
      const res = await apiFetch<unknown>(searchQuery(filter, term, visitorId, found.items.length, operatorId, caseOwner, tagId), { cache: "reload" });
      if (searchRun.current !== run) return true;
      const raw = normalizeCollection<ChatThread>(res).filter((thread) => thread.thread_type !== "support");
      const count = Number((res as { total?: unknown } | null)?.total);
      setFound((prev) => prev && prev.key === run.key ? {
        ...prev,
        items: [...prev.items, ...raw.filter((thread) => !prev.items.some((p) => p.id === thread.id))],
        total: Number.isFinite(count) ? count : prev.total,
      } : prev);
      return raw.length > 0;
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.errors.more")));
      return false;
    } finally {
      setLoadingMore(false);
    }
  }, [found, filter, term, visitorId, operatorId, caseOwner, tagId, t]);

  /* ---------- load messages for a thread ---------- */

  const loadMessages = useCallback(async (threadId: number, quiet = false) => {
    const version = ++messageVersion.current;
    const revision = inboxRevision.current;
    const statusRevision = threadRevision.current;
    // Hovered or focused a moment ago: the prefetch's answer (in the GET
    // cache, or still in flight) is fresh enough; the poll brings anything newer.
    const prefetched = !quiet && Date.now() - (prefetchedAt.current.get(threadId) ?? -Infinity) < PREFETCH_FRESH_MS;
    if (!quiet) {
      // A thread opened a moment ago shows its last transcript at once while
      // the fresh one loads behind it. Otherwise the transcript on screen
      // stays (dimmed by the pane) until this one arrives: no blank pane.
      // ... or one read in the last five minutes (the page was left and
      // opened again: this hook's own copies went with it).
      const kept = transcripts.current.get(threadId) ? null : staleGet<unknown>(`/chat-threads/${encodeURIComponent(threadId)}`);
      const recent = transcripts.current.get(threadId) ?? (kept ? transcriptOf(kept) : undefined);
      if (recent) {
        setMessages((prev) => withPending(prev, recent, threadId));
        showingTranscriptOf(threadId);
        setLoadingMessages(false);
      } else {
        setLoadingMessages(true);
      }
    }

    try {
      // /chat-threads/{id} returns the thread detail with .messages. There is
      // no legacy /conversations/{id} route: the old fallback only produced a
      // second 404 and an admin-ajax retry on every failure.
      const detail = await apiFetch<ChatThread & { messages: ChatMessage[] }>(
        `/chat-threads/${encodeURIComponent(threadId)}`, prefetched ? {} : { cache: "reload" }
      );
      if (selectedIdRef.current !== threadId || version !== messageVersion.current) return;
      const msgs = transcriptOf(detail);
      // The poll's transcript is mostly the one on screen: same objects,
      // same array, so the bubbles, the scroll and mark-read effects rest.
      // Replies of this thread still on their way stay at the end.
      setMessages((prev) => reuseUnchanged(prev, withPending(prev, msgs, threadId), (message) => message.id));
      showingTranscriptOf(threadId);
      transcripts.current.remember(threadId, msgs);
      const currentDetail = revision === inboxRevision.current ? detail : { ...detail, ...latestInboxState.current.get(threadId) };
      setThreads((prev) => {
        if (!prev.some((thread) => thread.id === threadId)) return [currentDetail, ...prev];
        if (changedSince(threadId, statusRevision)) return prev;
        return reuseUnchanged(
          prev,
          prev.map((thread) => thread.id === threadId ? mergeThreadUpdate(thread, currentDetail) : thread),
          (thread) => thread.id
        );
      });
    } catch (err) {
      if (selectedIdRef.current !== threadId || version !== messageVersion.current) return;
      // A rate-limited background refresh keeps the open chat: the next poll
      // (after the cool-down) brings it up to date.
      if (quiet && err instanceof RateLimitError) throw err;
      setError(errorText(err, t("inboxPage.errors.messages")));
      // A thread the API cannot return (deleted, or a stale link carrying the
      // wrong id) must not pass for "nothing selected".
      toast.error(t("conversations.loadFailed") || "Impossibile caricare questa conversazione.");
      setSelectedThreadId(null);
      selectedIdRef.current = null;
      setMessages([]);
      showingTranscriptOf(null);
    } finally {
      if (version === messageVersion.current) setLoadingMessages(false);
    }
  }, [t, showingTranscriptOf]);

  /**
   * Read a thread's transcript ahead (the pointer rests on its row, or the row
   * has focus), so opening it shows the transcript at once. Through the short
   * GET cache: the click that follows reads the same answer instead of asking
   * again. One prefetch at a time, none for the open thread or one already
   * held.
   */
  const prefetchInFlight = useRef(false);
  const prefetchThread = useCallback((threadId: number) => {
    if (prefetchInFlight.current || threadId === selectedIdRef.current || transcripts.current.get(threadId)) return;
    if (Date.now() - (prefetchedAt.current.get(threadId) ?? -Infinity) < PREFETCH_FRESH_MS) return;
    prefetchInFlight.current = true;
    prefetchedAt.current.set(threadId, Date.now());
    apiFetch<unknown>(`/chat-threads/${encodeURIComponent(threadId)}`)
      .then((detail) => {
        // Opened meanwhile: loadMessages has (or will have) the fresh one.
        if (selectedIdRef.current !== threadId && !transcripts.current.get(threadId)) {
          transcripts.current.remember(threadId, transcriptOf(detail));
        }
      })
      // A prefetch is a guess: a failure is the click's to report, if it comes.
      .catch(() => { prefetchedAt.current.delete(threadId); })
      .finally(() => { prefetchInFlight.current = false; });
  }, []);

  /* ---------- select a thread ---------- */

  const selectThread = useCallback(
    (threadId: number | null) => {
      setSelectedThreadId(threadId);
      selectedIdRef.current = threadId;
      setError(null); // an error belongs to the thread it happened on
      if (threadId !== null) {
        void loadMessages(threadId);
      } else {
        setMessages([]);
        showingTranscriptOf(null);
      }
    },
    [loadMessages, showingTranscriptOf]
  );

  useEffect(() => {
    const changed = (event: Event) => {
      const { threadId, state } = (event as CustomEvent<{ threadId: number; state: InboxStateUpdate }>).detail;
      ++listVersion.current; // An older poll must not restore the old badge/star.
      setLoading(false);
      ++inboxRevision.current;
      latestInboxState.current.set(threadId, state);
      setThreads((prev) => prev.map((thread) => thread.id === threadId ? { ...thread, ...state } : thread));
    };
    window.addEventListener(CHAT_INBOX_CHANGED, changed);
    return () => window.removeEventListener(CHAT_INBOX_CHANGED, changed);
  }, []);

  const readCursor = threads.find((thread) => thread.id === selectedThreadId)?.last_read_message_id ?? 0;
  useEffect(() => {
    if (!isViewing || selectedThreadId === null || loadingMessages || document.visibilityState !== "visible") return;
    const lastVisitorId = Math.max(0, ...messages.filter((message) => message.role === "user").map((message) => message.id));
    const key = `${selectedThreadId}:${lastVisitorId}`;
    // A failed read waits for the transcript to change (a new message), not
    // for the next poll, which hands back a new but identical messages array.
    const attempt = `${key}:${Math.max(0, ...messages.map((message) => message.id))}`;
    if (lastVisitorId <= readCursor || readingRef.current.has(key) || failedReadsRef.current.has(attempt)) return;
    readingRef.current.add(key);
    void markThreadRead(selectedThreadId, lastVisitorId).catch((err) => {
      // A rate limit is retried by the poll after the cool-down it waits out.
      if (!(err instanceof RateLimitError)) failedReadsRef.current.add(attempt);
      // Marking read happens by itself on open: the owner did not ask for it
      // and can do nothing about it, so a failure is logged, never shown.
      console.warn("AlphaRecall: could not mark the chat as read", err);
    }).finally(() => readingRef.current.delete(key));
  }, [isViewing, selectedThreadId, messages, loadingMessages, readCursor]);

  const toggleFavorite = useCallback(async (threadId: number, favorite: boolean) => {
    if (favoritePending.current.has(threadId)) return;
    favoritePending.current.add(threadId);
    try {
      await updateInboxState(threadId, "favorite", "PUT", { is_favorite: favorite });
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.errors.favorite")));
    } finally {
      favoritePending.current.delete(threadId);
    }
  }, [t]);

  /** "Segna come spam" / "Segna come proposta" / "Non è spam" (null): the row moves to its filter at once. */
  const labelSpam = useCallback(async (threadId: number, label: "spam" | "pitch" | null) => {
    try {
      const res = await apiFetch<{ id: number; spam_label: "spam" | "pitch" | null }>(`/chat-threads/${threadId}/spam`, {
        method: "POST",
        body: JSON.stringify({ label }),
      });
      const next = res?.spam_label ?? label;
      setThreads((prev) => prev.map((th) => (th.id === threadId ? { ...th, spam_label: next, spam_signals: next ? th.spam_signals : [] } : th)));
      toast.success(t(next === null ? "inboxPage.spam.toast.cleared" : next === "pitch" ? "inboxPage.spam.toast.pitch" : "inboxPage.spam.toast.spam"));
    } catch (err) {
      toast.error(errorText(err, t("inboxPage.spam.toast.error")));
    }
  }, [t]);

  /* ---------- send reply ---------- */

  const sendReply = useCallback(
    async (
      content: string,
      profileInfo?: { profile_id?: number; profile_name?: string; profile_avatar?: string },
      attachmentIds: string[] = [],
      /** The files themselves, for the reply shown while it is on its way. */
      attachmentFiles: ChatAttachment[] = [],
      /** Where the reply goes when the conversation has a support case and the operator chose: else the API decides. */
      via?: "chat" | "email",
    ) => {
      const threadId = selectedThreadId;
      if (!threadId || !content.trim()) return;

      // The reply shows at once, as this operator will see it, with a
      // temporary negative id; the server's message replaces it.
      const tempId = -(++pendingSeq.current);
      const pendingReply: ChatMessage = {
        id: tempId,
        thread_id: threadId,
        role: "admin",
        content: content.trim(),
        created_at: new Date().toISOString(),
        pending: true,
        ...(profileInfo?.profile_id ? { profile_id: profileInfo.profile_id } : {}),
        ...(profileInfo?.profile_name ? { profile_name: profileInfo.profile_name } : {}),
        ...(profileInfo?.profile_avatar ? { profile_avatar: profileInfo.profile_avatar } : {}),
        ...(attachmentFiles.length ? { attachments: attachmentFiles } : {}),
      };
      const dropPending = () => setMessages((prev) => prev.some((message) => message.id === tempId)
        ? prev.filter((message) => message.id !== tempId) : prev);

      setSending(true);
      setError(null);
      setMessages((prev) => [...prev, pendingReply]);
      try {
        const body: Record<string, unknown> = { content: content.trim(), format: "markdown" };
        if (attachmentIds.length) body.attachment_ids = attachmentIds;
        if (profileInfo?.profile_id) body.profile_id = profileInfo.profile_id;
        if (profileInfo?.profile_name) body.profile_name = profileInfo.profile_name;
        if (profileInfo?.profile_avatar) body.profile_avatar = profileInfo.profile_avatar;
        if (via) body.via = via;

        const res = await apiFetch<ChatMessage>(
          `/chat-threads/${encodeURIComponent(threadId)}/messages`,
          {
            method: "POST",
            body: JSON.stringify(body),
          }
        );

        if (res && res.id && selectedIdRef.current === threadId) {
          if (messagesForRef.current === threadId) {
            // The transcript on screen is this thread's: the server's message
            // takes the pending one's place, and a transcript poll started
            // before this reply (without it) is fenced off.
            ++messageVersion.current;
            setLoadingMessages(false);
            setMessages((prev) => {
              const rest = prev.filter((message) => message.id !== tempId);
              return rest.some((message) => message.id === res.id) ? rest : [...rest, res];
            });
          } else {
            // Sent before the transcript arrived: read it again, reply included.
            dropPending();
            void loadMessages(threadId, true).catch(() => {});
          }
        } else {
          dropPending();
          if (selectedIdRef.current === threadId) await loadMessages(threadId, true);
        }

        // Refresh threads so preview updates. No toast either way: the reply
        // shows in the transcript, a failure in the alert above the composer,
        // and on phones a toast would sit on the send button. Quietly: a
        // background refresh must not mark the list as loading.
        void loadThreads(true);
        // The saved message, for what is kept next to it (the copilot's original of a translated reply).
        return res && res.id ? res : undefined;
      } catch (err) {
        dropPending();
        setError(errorText(err, t("inboxPage.errors.reply")));
        throw err; // The composer puts the draft back only when the send rejects.
      } finally {
        setSending(false);
      }
    },
    [selectedThreadId, loadMessages, loadThreads, t]
  );

  /* ---------- update thread (title, status) ---------- */

  const updateThread = useCallback(
    async (threadId: number, updates: ThreadUpdate): Promise<boolean> => {
      // A second click while the first PATCH is in flight sent it twice.
      // false tells the caller nothing was saved (ignored or failed).
      if (updatePending.current.has(threadId)) return false;
      updatePending.current.add(threadId);
      setUpdating((prev) => ({ ...prev, [threadId]: threadUpdateKey(updates) }));
      const revision = inboxRevision.current;
      try {
        const updated = await apiFetch<ChatThread>(`/chat-threads/${encodeURIComponent(threadId)}`, {
          method: "PATCH",
          body: JSON.stringify(updates),
        });
        // A read/favorite write that landed meanwhile is newer than this response's inbox state.
        const inbox = revision === inboxRevision.current ? null : latestInboxState.current.get(threadId);
        setThreads((prev) => prev.map((thread) => thread.id === threadId
          ? mergeThreadUpdate(thread, inbox ? { ...updated, ...inbox } : updated)
          : thread));
        // Reopening hands the chat to the team, never back to the assistant
        // (app/main.py update_chat_thread): say so, the header alone read like
        // the state before closing had been lost.
        toast.success(t(updates.status === "open" ? "toast.conversationReopened" : "toast.conversationUpdated"));
        return true;
      } catch (err) {
        // A toast, not also the banner: the banner stayed after the toast had gone.
        toast.error(errorText(err, t("inboxPage.errors.update")));
        return false;
      } finally {
        settledRevision.current.set(threadId, ++threadRevision.current);
        updatePending.current.delete(threadId);
        setUpdating((prev) => {
          const next = { ...prev };
          delete next[threadId];
          return next;
        });
      }
    },
    [t]
  );

  /* ---------- delete thread ---------- */

  const deleteThread = useCallback(
    async (threadId: number) => {
      try {
        await apiFetch(`/chat-threads/${encodeURIComponent(threadId)}`, {
          method: "DELETE",
        });
        setThreads((prev) => prev.filter((t) => t.id !== threadId));
        // A search answer holds its own copy of the row (as the bulk delete drops it there).
        setFound((prev) => {
          const gone = prev?.items.find((th) => th.id === threadId);
          if (!prev || !gone) return prev;
          // The tabs' counts during a search are the answer's own.
          const byStatus = prev.byStatus && gone.status in prev.byStatus
            ? { ...prev.byStatus, [gone.status]: Math.max(0, (Number(prev.byStatus[gone.status]) || 0) - 1) }
            : prev.byStatus;
          return { ...prev, items: prev.items.filter((th) => th.id !== threadId), total: Math.max(0, prev.total - 1), byStatus };
        });
        transcripts.current.forget(threadId);
        // The server's pages close up over the deleted row.
        firstPageIds.current.delete(threadId);
        olderIds.current.delete(threadId);
        if (selectedThreadId === threadId) {
          setSelectedThreadId(null);
          selectedIdRef.current = null;
          ++messageVersion.current;
          setMessages([]);
          showingTranscriptOf(null);
        }
        toast.success(t("toast.conversationDeleted"));
      } catch (err) {
        toast.error(errorText(err, t("inboxPage.errors.delete")));
      }
    },
    [selectedThreadId, t, showingTranscriptOf]
  );

  /* ---------- bulk actions (feat-029) ---------- */

  /**
   * Resolve, reopen, mark read or delete many chats in one request per batch
   * (POST /chat-threads/bulk), or every chat matching `filter` (the tab, the
   * search and the person filters as the list sends them). `ids` are the
   * loaded rows it covers: they change at once and go back if the server
   * did not change them. Read on picked rows uses the bell's route with each
   * chat's own cursor, so a message that arrived after the list was drawn
   * stays unread.
   */
  const bulkThreads = useCallback(
    async (action: BulkThreadAction, ids: number[], filter?: Record<string, unknown>): Promise<BulkResult> => {
      const touched = new Set(ids);
      // Search answers can hold chats the loaded pages do not: both are covered.
      const before = new Map([...(foundRef.current?.items ?? []), ...threadsRef.current]
        .filter((th) => touched.has(th.id)).map((th) => [th.id, th]));
      const foundBefore = foundRef.current;
      const patch = (th: ChatThread): ChatThread | null => {
        if (action === "delete") return null;
        if (action === "close") return { ...th, status: "closed" };
        // Reopening hands the chat to the team (app/main.py update_chat_thread).
        if (action === "reopen") return { ...th, status: "handoff" };
        return { ...th, unread_count: 0 };
      };
      const apply = (list: ChatThread[], only: Set<number>) => list.flatMap((th) => {
        if (!only.has(th.id)) return [th];
        const next = patch(th);
        return next ? [next] : [];
      });
      const loadedBefore = new Set(threadsRef.current.map((th) => th.id));
      const restore = (failed: Set<number>) => {
        if (!failed.size) return;
        setThreads((prev) => {
          const present = new Set(prev.map((th) => th.id));
          const back = prev.map((th) => (failed.has(th.id) && before.has(th.id) ? before.get(th.id)! : th));
          // Deleted rows come back (the next read of the list orders them).
          const missing = [...failed].filter((id) => !present.has(id) && loadedBefore.has(id)).map((id) => before.get(id)!);
          return missing.length ? [...back, ...missing] : back;
        });
        // The search answer as it was, for the rows that did not change.
        if (foundBefore) {
          setFound((prev) => (prev && prev.key === foundBefore.key ? {
            ...prev,
            items: foundBefore.items.flatMap((th) => {
              if (failed.has(th.id)) return [th];
              const now = prev.items.find((p) => p.id === th.id);
              return now ? [now] : [];
            }),
            total: prev.total + foundBefore.items.filter((th) => failed.has(th.id) && !prev.items.some((p) => p.id === th.id)).length,
          } : prev));
        }
      };
      for (const id of ids) settledRevision.current.set(id, ++threadRevision.current);
      setThreads((prev) => apply(prev, touched));
      setFound((prev) => {
        if (!prev) return prev;
        const items = apply(prev.items, touched);
        return { ...prev, items, total: Math.max(0, prev.total - (prev.items.length - items.length)) };
      });
      if (action === "delete") {
        if (selectedIdRef.current !== null && touched.has(selectedIdRef.current)) {
          setSelectedThreadId(null);
          selectedIdRef.current = null;
          ++messageVersion.current;
          setMessages([]);
          showingTranscriptOf(null);
        }
      }
      let result: BulkResult;
      try {
        if (action === "read" && !filter) {
          const items = [...before.values()].map((th) => ({ threadId: th.id, messageId: Number(th.last_visitor_message?.id) || 0 }));
          const moved = await markThreadsRead(items);
          if (moved === null) throw new Error("bulk read unavailable");
          result = { done: ids.length, failed: [] };
        } else {
          result = await postBulk("/chat-threads/bulk", { action }, filter ? { filter, verb: action === "delete" ? "delete" : "update" } : { field: "ids", rows: ids });
        }
      } catch (error) {
        restore(touched);
        throw error;
      }
      restore(new Set(result.failed.map((f) => Number(f.id))));
      if (action === "delete") {
        for (const id of ids) {
          if (result.failed.some((f) => Number(f.id) === id)) continue;
          transcripts.current.forget(id);
          firstPageIds.current.delete(id);
          olderIds.current.delete(id);
        }
      }
      // "All N" reached rows that are not loaded: read the list (and the search) again.
      if (filter) {
        setFound(null);
        setSearchNonce((n) => n + 1);
        void loadThreads(true);
      }
      return result;
    },
    [loadThreads, showingTranscriptOf]
  );

  /* ---------- generate title via LLM ---------- */

  const generateTitle = useCallback(
    async (threadId: number) => {
      try {
        const res = await apiFetch<{ title?: string }>(
          `/chat-threads/${encodeURIComponent(threadId)}/generate-title`,
          { method: "POST" }
        );
        const title = res?.title;
        if (title) {
          setThreads((prev) =>
            prev.map((t) => (t.id === threadId ? { ...t, title } : t))
          );
          toast.success(t("toast.titleGenerated"));
        }
      } catch (err) {
        toast.error(errorText(err, t("inboxPage.errors.title")));
      }
    },
    [t]
  );

  /* ---------- filtered + searched threads ---------- */

  const inTab = useCallback((th: ChatThread) => {
    // A set-aside conversation is only in its own filter; marked or cleared, it moves at once.
    if (SPAM_FILTERS.has(filter) ? th.spam_label !== filter : !!th.spam_label) return false;
    if (filter === "favorites" && !th.is_favorite) return false;
    if (filter === "unread" && !(th.unread_count ?? 0) && th.id !== selectedThreadId) return false;
    if (filter === "resolved" && !isClosed(th)) return false;
    if (filter === "attention" && !needsPerson(th)) return false;
    if (filter === "ai" && !isHandled(th)) return false;
    if (visitorId !== null && th.visitor?.id !== visitorId) return false;
    return true;
  }, [filter, visitorId, selectedThreadId]);

  // While the server search runs (and if it fails), the loaded threads that
  // match show at once; the server's answer then replaces them.
  const filteredThreads = useMemo(() => threads.filter((th) => {
    if (!inTab(th)) return false;
    // Spaces alone are not a search ("   " used to empty every tab).
    const q = term.toLowerCase();
    if (q) {
      const visitor = th.visitor?.id ?? th.visitor_id;
      const haystack = [
        th.visitor_name,
        th.visitor_email,
        th.visitor?.display_name,
        th.visitor?.email,
        visitor ? `${interpolate(t("inboxPage.visitor"), { id: String(visitor) })} ${visitor}` : null,
        th.title,
        getLastMessageText(th.last_message),
        getLastMessageText(th.last_visitor_message),
        String(th.id),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  }), [threads, inTab, term, t]);

  const currentResult = searchKey && found?.key === searchKey ? found : null;
  // The server's matches, each with the newest state the inbox holds for it
  // (a takeover, a read, a star), and dropped once it leaves the tab.
  const searchedThreads = useMemo(() => {
    if (!currentResult) return null;
    const latest = new Map(threads.map((th) => [th.id, th]));
    // Why the row matched (and its tags) is the search answer's: the loaded copy does not carry it.
    return currentResult.items.map((th) => {
      const held = latest.get(th.id);
      return held ? { ...held, match: th.match ?? null, tags: held.tags ?? th.tags } : th;
    }).filter(inTab);
  }, [currentResult, threads, inTab]);

  /** Tab counts over everything loaded (not meaningful while the API filters the list). */
  const counts = useMemo(() => {
    const scoped = visitorId === null ? threads : threads.filter((th) => th.visitor?.id === visitorId);
    return {
      attention: scoped.filter(needsPerson).length,
      ai: scoped.filter(isHandled).length,
      all: visitorId === null && total !== null ? Math.max(total, scoped.length) : scoped.length,
    };
  }, [threads, total, visitorId]);
  const serverFiltered = filter === "favorites" || filter === "unread" || SPAM_FILTERS.has(filter);
  const listHasMore = total !== null && pagedCount() < total;
  const hasMore = searchKey ? !!currentResult && currentResult.items.length < currentResult.total : listHasMore;
  // While searching, the tabs count the matches (the last answer's, until the next one lands).
  const searchCounts = searchKey && found?.byStatus ? countsByStatus(found.byStatus) : null;
  // Until the API answers an operator filter, none of the loaded chats is known to match.
  const waitingForOperator = (operatorId !== null || caseOwner !== null || tagId !== null) && !currentResult;

  /* ---------- auto-load on mount ---------- */

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  // The reopened copy follows what the open thread shows (a reply just sent).
  // Only the server's messages: a pending reply is not part of it yet.
  useEffect(() => {
    const id = selectedIdRef.current;
    if (id === null || loadingMessages || messagesFor !== id) return;
    transcripts.current.remember(id, messages.some((message) => message.pending)
      ? messages.filter((message) => !message.pending) : messages);
  }, [messages, loadingMessages, messagesFor]);

  // Live refresh of the list and the open transcript: paused in a hidden tab,
  // one debounced refresh on return, backing off on errors and 429s.
  usePoll(async () => {
    const listFailed = await loadThreads(true);
    if (isViewing && selectedIdRef.current !== null) await loadMessages(selectedIdRef.current, true);
    if (listFailed) throw listFailed;
  }, { intervalMs: 10000, immediate: false, path: "/chat-threads" });

  useEffect(() => () => {
    ++messageVersion.current;
    ++listVersion.current;
  }, []);

  return {
    threads: searchedThreads ?? (waitingForOperator ? [] : filteredThreads),
    allThreads: threads,
    // No counts before the first page lands: "Aperte 0" would read as an answer.
    counts: serverFiltered ? null
      : searchKey ? searchCounts
        : ((loading || listError) && threads.length === 0) ? null : counts,
    total,
    hasMore,
    loadMore: searchKey ? loadMoreResults : loadMore,
    /** The inbox's own pages, whatever the search box holds (the visitor filter pages these). */
    listHasMore,
    loadMoreList: loadMore,
    loadingMore,
    /** The server search: "pending" while it runs, "done" with `searchTotal` matches in this tab. */
    searchStatus,
    searchTotal: currentResult?.total ?? null,
    searchError,
    messages,
    /** Whose transcript `messages` is: another thread's while the selected one loads. */
    messagesThreadId: messagesFor,
    selectedThreadId,
    // A search result that is not among the loaded pages is shown from the
    // result until its transcript (which carries the thread) arrives.
    selectedThread: threads.find((t) => t.id === selectedThreadId)
      ?? found?.items.find((t) => t.id === selectedThreadId) ?? null,
    /** The pending update of each thread (see threadUpdateKey); absent when none is in flight. */
    updating,
    filter,
    setFilter,
    search,
    setSearch,
    loading,
    loadingMessages,
    sending,
    error,
    listError,
    selectThread,
    sendReply,
    updateThread,
    deleteThread,
    bulkThreads,
    generateTitle,
    toggleFavorite,
    labelSpam,
    prefetchThread,
    refresh: loadThreads,
  };
}
