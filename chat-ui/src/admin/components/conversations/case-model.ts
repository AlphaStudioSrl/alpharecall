/**
 * The support case of a conversation, as Messaggi reads it
 * (GET /cases/by-conversation/{thread}: app/case_service.py case_detail without
 * message text). Pure helpers: where notes and e-mail states sit in the
 * transcript, and where a reply written now goes.
 */
import { parseApiDate } from "@/admin/lib/datetime";

import type { CaseTeam } from "@/admin/components/team/team-model";

export type CaseState = "new" | "open" | "waiting_customer" | "resolved";
export type ReplyVia = "chat" | "email";

/** One e-mail of the case's ledger. */
export interface CaseEmail {
  id: number;
  kind: "receipt" | "public_reply" | "customer_reply" | "system";
  direction: "outbound" | "inbound" | "none";
  status: "none" | "pending" | "sent" | "failed" | "received" | "bounced";
  address?: string | null;
  error?: string | null;
  sent_at?: string | null;
  /** A customer's reply that came from another address than the case's. */
  other_address?: boolean;
}

export interface CaseTimelineItem {
  type: "message" | "note" | "event";
  id: number;
  created_at: string;
  /** Notes only: always true. A note is never a reply. */
  internal?: boolean;
  content?: string;
  author?: string | null;
  event?: string;
  email?: CaseEmail | null;
}

export interface SupportCase {
  id: number;
  reference: string;
  state: CaseState;
  assignee: { wp_user_id: number; name: string | null } | null;
  visitor_email: string | null;
  email_status: "missing" | "ok" | "bounced";
  /** Where a reply written now goes when the operator does not choose. */
  reply_channel?: ReplyVia;
  timeline?: CaseTimelineItem[];
  /** Business: the case's topic, its targets and why the routing left it without an owner. */
  team?: CaseTeam | null;
}

export interface CaseNote { id: number; content: string; author: string | null; created_at: string }
/** Something drawn between two messages: an internal note, or the receipt the case sent. */
export type CaseExtra = { kind: "note"; note: CaseNote } | { kind: "receipt"; email: CaseEmail; created_at: string };

export interface CaseView {
  /** Before the first message on screen. */
  leading: CaseExtra[];
  /** After the message with this id. */
  after: Map<number, CaseExtra[]>;
  /** The e-mail a message went out as, or came in as. */
  mail: Map<number, CaseEmail>;
  /** An e-mail is still on its way: worth asking again shortly. */
  sending: boolean;
}

const time = (value: string | null | undefined) => parseApiDate(value)?.getTime() ?? 0;

/**
 * Place the case's notes and receipt among `messages` (oldest first): each
 * goes after the last message written before it. Replies still on their way
 * (negative ids) stay last.
 */
export function caseView(
  data: Pick<SupportCase, "timeline"> | null | undefined,
  messages: { id: number; created_at: string; pending?: boolean }[],
): CaseView {
  const view: CaseView = { leading: [], after: new Map(), mail: new Map(), sending: false };
  const settled = messages.filter((message) => !message.pending && message.id > 0);
  for (const item of data?.timeline ?? []) {
    if (item.type === "message") {
      if (item.email) view.mail.set(item.id, item.email);
      if (item.email?.direction === "outbound" && item.email.status === "pending") view.sending = true;
      continue;
    }
    let extra: CaseExtra | null = null;
    if (item.type === "note") {
      extra = { kind: "note", note: { id: item.id, content: item.content ?? "", author: item.author ?? null, created_at: item.created_at } };
    } else if (item.event === "receipt" && item.email) {
      extra = { kind: "receipt", email: item.email, created_at: item.created_at };
      if (item.email.status === "pending") view.sending = true;
    }
    if (!extra) continue;
    const at = time(item.created_at);
    let anchor: number | null = null;
    for (const message of settled) {
      if (time(message.created_at) <= at) anchor = message.id;
      else break;
    }
    if (anchor === null) view.leading.push(extra);
    else view.after.set(anchor, [...(view.after.get(anchor) ?? []), extra]);
  }
  return view;
}

export interface ReplyTarget {
  via: ReplyVia;
  /** The address an e-mail reply goes to. */
  address: string | null;
  /** E-mail is possible: the case has a working address. */
  canEmail: boolean;
  /** The operator changed it from what the API proposed. */
  chosen: boolean;
  /** The case's address, when mail to it came back: the composer says that, not that there is none. */
  bouncedAddress?: string;
}

/** A conversation with no case: where the API would send a reply, and the address e-mail could use. */
export interface ReplyPreview { reply_channel?: ReplyVia; reply_address?: string | null }

/**
 * Where the reply in the composer goes. Without a working address it is the
 * chat, whatever was chosen: nobody is told an e-mail left when none can.
 */
export function replyTarget(
  data: SupportCase | null | undefined, choice: ReplyVia | null, preview: ReplyPreview | null = null,
): ReplyTarget | null {
  if (!data) {
    // No case (no handoff yet): only a visitor who asked for notices can get the reply by e-mail.
    if (!preview?.reply_address) return null;
    const auto: ReplyVia = preview.reply_channel === "email" ? "email" : "chat";
    return { via: choice ?? auto, address: preview.reply_address, canEmail: true, chosen: choice !== null && choice !== auto };
  }
  const canEmail = data.email_status === "ok" && !!data.visitor_email;
  if (!canEmail) {
    const bounced = data.email_status === "bounced" && data.visitor_email ? { bouncedAddress: data.visitor_email } : {};
    return { via: "chat", address: null, canEmail, chosen: false, ...bounced };
  }
  const auto: ReplyVia = data.reply_channel === "email" ? "email" : "chat";
  const via = choice ?? auto;
  return { via, address: data.visitor_email, canEmail, chosen: choice !== null && choice !== auto };
}
