/**
 * Inbox tools of every paid plan (0.7.0): the shapes the plugin answers on `/inbox-tools*`
 * (class-ar-rest-inbox-tools.php, app/inbox_tools.py, app/csat.py) and the rules the screen
 * needs: which saved replies a "/" query shows, how a reply's placeholders are filled, what a
 * search hit looks like in a row. No React here.
 */

export interface SavedReply { id: number; name: string; body: string; author?: string | null; updated_at?: string | null }
export interface ConversationTag { id: number; name: string; conversations?: number }
export interface CsatSettings { enabled: boolean; question: string; default_question: string }

export interface InboxToolsState {
  available: boolean;
  plan_required: { code: string; detail: string } | null;
  saved_replies: SavedReply[];
  tags: ConversationTag[];
  csat: CsatSettings;
  placeholders?: string[];
  limits?: Partial<Record<"saved_replies" | "saved_reply_name" | "saved_reply_body" | "tags" | "tag_name" | "tags_per_conversation" | "csat_question", number>>;
  /** Added by the plugin: an administrator changes the lists and the settings. */
  can_manage?: boolean;
  /** Added by the plugin: the name the person signs with ({operatore}). */
  operator?: string;
}

export interface CsatAnswer {
  question: string;
  asked_at: string | null;
  asked_via: "chat" | "email";
  score: number | null;
  comment: string | null;
  answered_at: string | null;
  answered_via: "chat" | "email" | null;
  previous?: CsatAnswer | null;
}

export interface ThreadTools {
  tags: ConversationTag[];
  csat: CsatAnswer | null;
  placeholders: { nome?: string; azienda?: string; riferimento?: string };
}

export interface CsatStats {
  available: boolean;
  enabled: boolean;
  days: number;
  asked: number;
  answered: number;
  average: number | null;
  scores: Record<string, number>;
}

/** Why a search found a row (app/chat_threads.py search_matches). */
export interface SearchMatch { kind: "message" | "reference" | "tag"; text: string; start: number; length: number; role?: string; message_id?: number }

export const PLACEHOLDERS = ["nome", "azienda", "operatore", "riferimento"] as const;
export type Placeholder = (typeof PLACEHOLDERS)[number];

export const LIMITS = { savedReplyName: 80, savedReplyBody: 4000, tagName: 40, tagsPerConversation: 10, csatQuestion: 200 };

/** Lower case without accents, so "orari" finds "Orári" and "perche" finds "perché". */
export function fold(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * The saved-reply search typed in the composer: a reply that is only "/" and a few words
 * ("/orari"). Null when the composer holds anything else: a "/" inside a sentence is a slash.
 */
export function slashQuery(reply: string): string | null {
  const match = /^\/([^\n/]{0,40})$/.exec(reply);
  return match ? match[1].trim() : null;
}

/** Replies whose name holds the query first, then those that only say it in the text. */
export function filterReplies(replies: SavedReply[], query: string): SavedReply[] {
  const q = fold(query.trim());
  if (!q) return replies;
  const byName = replies.filter((reply) => fold(reply.name).includes(q));
  const byBody = replies.filter((reply) => !byName.includes(reply) && fold(reply.body).includes(q));
  return [...byName, ...byBody];
}

export interface FilledReply {
  text: string;
  /** The first placeholder with nothing to put in it, as a selection in `text`; null when all were filled. */
  missing: { start: number; end: number } | null;
}

/**
 * A saved reply with its placeholders filled. One the conversation has no value for stays as
 * written, so the person sees it and types over it (it is selected in the composer).
 */
export function fillPlaceholders(body: string, values: Partial<Record<Placeholder, string | null | undefined>>): FilledReply {
  let missing: FilledReply["missing"] = null;
  let text = "";
  let last = 0;
  const pattern = /\{(nome|azienda|operatore|riferimento)\}/g;
  for (let match = pattern.exec(body); match; match = pattern.exec(body)) {
    text += body.slice(last, match.index);
    const value = (values[match[1] as Placeholder] ?? "").trim();
    if (value) {
      text += value;
    } else {
      if (!missing) missing = { start: text.length, end: text.length + match[0].length };
      text += match[0];
    }
    last = match.index + match[0].length;
  }
  return { text: text + body.slice(last), missing };
}

/** The first name: "Mario Rossi" is greeted as "Mario". A visitor number or an address is no name. */
export function greetingName(name: string | null | undefined): string {
  const clean = (name ?? "").trim();
  if (!clean || clean.includes("@") || /\d/.test(clean)) return "";
  return clean.split(/\s+/)[0];
}

/**
 * The composer after a saved reply is chosen: it takes the place of a "/" query or of an empty
 * box, and goes under what the person had already written.
 */
export function insertReply(current: string, filled: FilledReply): FilledReply {
  const before = slashQuery(current) !== null || !current.trim() ? "" : `${current.replace(/\s+$/, "")}\n\n`;
  return {
    text: before + filled.text,
    missing: filled.missing ? { start: filled.missing.start + before.length, end: filled.missing.end + before.length } : null,
  };
}

/** A search hit cut in three: before, the hit, after. */
export function matchParts(match: Pick<SearchMatch, "text" | "start" | "length">): [string, string, string] {
  const start = Math.max(0, Math.min(match.start, match.text.length));
  const end = Math.max(start, Math.min(start + match.length, match.text.length));
  return [match.text.slice(0, start), match.text.slice(start, end), match.text.slice(end)];
}

/**
 * The same for a list row, which shows one short line: at most `lead` characters stay before
 * the hit (cut at a word), so the hit is on screen and not behind the row's ellipsis.
 */
export function rowMatchParts(match: Pick<SearchMatch, "text" | "start" | "length">, lead = 14): [string, string, string] {
  const [before, hit, after] = matchParts(match);
  if (before.length <= lead) return [before, hit, after];
  const tail = before.slice(-lead);
  const space = tail.indexOf(" ");
  return [`… ${space >= 0 && space < tail.length - 1 ? tail.slice(space + 1) : tail}`, hit, after];
}

/** Tags of the list a conversation does not carry yet, narrowed by what is typed. */
export function tagChoices(all: ConversationTag[], carried: ConversationTag[], typed: string): ConversationTag[] {
  const has = new Set(carried.map((tag) => tag.id));
  const q = fold(typed.trim());
  return all.filter((tag) => !has.has(tag.id) && (!q || fold(tag.name).includes(q)));
}

/** Whether what is typed would be a new tag (no tag of the list has that name, whatever its capitals). */
export function isNewTag(all: ConversationTag[], typed: string): boolean {
  const name = typed.trim().replace(/\s+/g, " ");
  return name !== "" && !all.some((tag) => tag.name.toLowerCase() === name.toLowerCase());
}

/** "4,3" from 4.25: one decimal, the comma of the Italian dashboard or the point of the English one. */
export function averageLabel(average: number | null, lang: string): string {
  if (average === null || !Number.isFinite(average)) return "";
  return (Math.round(average * 10) / 10).toLocaleString(lang === "en" ? "en-GB" : "it-IT", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

/** Share of the asked questions that got an answer, as a whole percentage. */
export function answeredShare(stats: Pick<CsatStats, "asked" | "answered">): number {
  return stats.asked > 0 ? Math.round((stats.answered / stats.asked) * 100) : 0;
}
