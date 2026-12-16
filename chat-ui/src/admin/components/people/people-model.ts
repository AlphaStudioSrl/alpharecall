/**
 * Le persone (Messaggi): what the screen says about a person, derived only from
 * what GET /people and GET /people/{id} return (app/people.py). No React here.
 */
import type { TFunction } from "@/admin/lib/i18n";
import { formatShortDate, formatTime, parseApiDate, toZonedDateKey } from "@/admin/lib/datetime";
import { anonymousVisitorLabel, tf } from "@/admin/components/conversations/inbox-format";
import type { ChatThread } from "@/admin/hooks/use-conversations";

export type PeopleView = "attention" | "ai" | "all";
export type PersonGroup = "waiting" | "known" | "anonymous";

export interface PersonSummary {
  /** "v<lowest visitor id of the person>", or "t<thread id>" for a chat whose visitor row is gone. */
  person_id: string;
  visitor_ids: number[];
  name: string | null;
  email: string | null;
  /** The visitor row holding `email`: a correction of the address is written there only. */
  email_visitor_id?: number | null;
  /** Typed in the chat, never proven: shown as a claim. */
  unverified_email: string | null;
  group: PersonGroup;
  waiting: boolean;
  waiting_since: string | null;
  unread: number;
  open_thread_id: number;
  thread_ids: number[];
  last_activity: string | null;
  thread_count: number;
  first_seen: string | null;
  tags: { id: number; name: string }[];
  spam_label: "spam" | "pitch" | null;
  banned: boolean;
  /** Any of their visitor rows accepted e-mail notices. */
  notification_consent?: boolean;
  match: { kind: string; text: string; start: number; length: number; role?: string; message_id?: number } | null;
}

export interface PeopleCounts { attention: number; ai: number; all: number }

export interface PeopleListResponse { total: number; counts: PeopleCounts; items: PersonSummary[] }

export type TimelineEntry =
  | { kind: "case"; at: string; thread_id: number; data: { id?: number; reference?: string; state?: string; assignee_name?: string | null } }
  | { kind: "csat"; at: string; thread_id: number; data: { score?: number; comment?: string | null; answered_at?: string } }
  | { kind: "request"; at: string; thread_id: number; data: { id?: number; type?: string; subject?: string | null; status?: string } }
  | { kind: "order"; at: string; thread_id: number; data: { order_ref?: string; request_kind?: string | null } };

export interface PersonDetail {
  person: PersonSummary;
  phone: string | null;
  notification_consent: boolean | null;
  wp_user_id: number | null;
  /** Every conversation, newest first, as list rows (no transcript). */
  threads: ChatThread[];
  timeline: TimelineEntry[];
}

export type TimelineItem = { kind: "thread"; at: string; thread: ChatThread } | TimelineEntry;

const GROUP_ORDER: PersonGroup[] = ["waiting", "known", "anonymous"];

/** The list's three groups in their order, each in the server's order; empty ones dropped. */
export function groupPeople(items: PersonSummary[]): { key: PersonGroup; items: PersonSummary[] }[] {
  return GROUP_ORDER
    .map((key) => ({ key, items: items.filter((p) => p.group === key) }))
    .filter((group) => group.items.length > 0);
}

function elapsedSince(value: string | null, now: Date, t: TFunction): string | null {
  const date = parseApiDate(value);
  if (!date) return null;
  const minutes = Math.max(1, Math.floor((now.getTime() - date.getTime()) / 60_000));
  if (minutes < 60) return tf(t, "peoplePage.elapsed.minutes", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tf(t, "peoplePage.elapsed.hours", { n: hours });
  return tf(t, "peoplePage.elapsed.days", { n: Math.floor(hours / 24) });
}

/** "…oggi alle 10:05", "…ieri alle 18:30", "…il 2 nov": the key prefix picks the sentence. */
function whenLine(value: string | null, now: Date, t: TFunction, prefix: string): string {
  const date = parseApiDate(value);
  if (!date) return "";
  const key = toZonedDateKey(date);
  if (key === toZonedDateKey(now)) return tf(t, `${prefix}.lastToday`, { time: formatTime(date) });
  if (key === toZonedDateKey(new Date(now.getTime() - 86_400_000))) return tf(t, `${prefix}.lastYesterday`, { time: formatTime(date) });
  return tf(t, `${prefix}.lastOn`, { date: formatShortDate(date) });
}

/** The one line under a person's name in the list. */
/** The name a person goes by: their name, a proven address, else "Visitatore 14" (or the chat's, with no visitor row). */
export function personLabel(p: Pick<PersonSummary, "name" | "email" | "visitor_ids" | "open_thread_id">, t: TFunction): string {
  return p.name?.trim() || p.email || (p.visitor_ids.length ? anonymousVisitorLabel(p.visitor_ids[0], t) : tf(t, "peoplePage.list.chatVisitor", { id: p.open_thread_id }));
}

export function personStateLine(p: PersonSummary, now: Date, t: TFunction): string {
  if (p.waiting) {
    // No wait: a person of the team answered the chat handed to it (app/people.py `answered`).
    const since = elapsedSince(p.waiting_since, now, t);
    return since ? tf(t, "peoplePage.state.waitingFor", { elapsed: since }) : t("inboxPage.status.team");
  }
  return whenLine(p.last_activity, now, t, "peoplePage.state");
}

/** "Ha scritto 3 volte, dal 2 nov. Ultimo messaggio oggi alle 10:05. Avvisi e-mail accettati. Ha un account sul sito." */
export function personFacts(detail: PersonDetail, now: Date, t: TFunction): string {
  const { person } = detail;
  const first = parseApiDate(person.first_seen);
  const once = person.thread_count <= 1;
  let wrote = once ? t("peoplePage.facts.wroteOnce") : tf(t, "peoplePage.facts.wroteMany", { n: person.thread_count });
  if (first) wrote += `, ${tf(t, once ? "peoplePage.facts.on" : "peoplePage.facts.since", { date: formatShortDate(first) })}`;
  const parts = [wrote, whenLine(person.last_activity, now, t, "peoplePage.facts")];
  if (detail.notification_consent !== null) parts.push(t(detail.notification_consent ? "peoplePage.facts.consentYes" : "peoplePage.facts.consentNo"));
  if (detail.wp_user_id) parts.push(t("peoplePage.facts.account"));
  return parts.filter(Boolean).map((part) => `${part}.`).join(" ");
}

const stamp = (value: string | null | undefined) => parseApiDate(value)?.getTime() ?? 0;

/** Conversations and the person's other entries in one line, newest first. */
export function timeline(detail: PersonDetail): TimelineItem[] {
  const threads: TimelineItem[] = detail.threads.map((thread) => ({
    kind: "thread", at: String(thread.last_message_at || thread.created_at || ""), thread,
  }));
  return [...threads, ...detail.timeline].sort((a, b) => stamp(b.at) - stamp(a.at));
}
