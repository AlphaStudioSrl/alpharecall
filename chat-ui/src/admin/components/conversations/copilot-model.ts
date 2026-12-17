/**
 * The staff copilot of a conversation, as Messaggi reads it
 * (GET /chat-threads/{id}/copilot: app/copilot.py state). Pure helpers: which text a
 * message shows (translated, or the staff's own wording of a reply sent translated)
 * and what the other one is, one tap away.
 */
export interface CopilotSummary {
  text: string;
  /** handoff: written when the assistant handed over; model: asked again; staff: someone's own wording. */
  source: "handoff" | "model" | "staff";
  author_name?: string | null;
  updated_at?: string | null;
}

export interface CopilotState {
  available: boolean;
  staff_language: string;
  plan_required?: { code: string; detail: string } | null;
  cap?: { used: number; limit: number; reached: boolean };
  visitor_language?: string | null;
  visitor_language_name?: string | null;
  /** The visitor writes in another language than the staff read. */
  translate?: boolean;
  summary?: CopilotSummary | null;
  /** Message id -> its text in the staff's language. */
  translations?: Record<string, string>;
  /** Message id of a staff reply sent translated -> what the staff wrote. */
  originals?: Record<string, string>;
  /** Messages still to translate. */
  pending?: number[];
}

export interface Suggestion {
  text: string;
  sources: Array<{ title: string; url: string }>;
  no_answer: boolean;
  /** False when the site's pages said nothing about it and the draft comes from the conversation (an older API sends nothing). */
  from_pages?: boolean;
}

export interface TranslatedReply { text: string; language: string; language_name: string }

/** What is on screen for a message, and what its line underneath says. */
export interface ShownMessage {
  text: string;
  /**
   * translated: a visitor's or assistant's message in the staff's language; original: the same
   * as it was written; yours: the staff's own wording of a reply; sent: that reply as it went out.
   */
  kind: "plain" | "translated" | "original" | "yours" | "sent";
}

interface MessageLike { id: number; role: string; content: unknown }

const isStaff = (role: string) => role === "admin" || role === "human";

/** `flipped` holds the messages whose other text the person asked to see. */
export function shownMessage(message: MessageLike, state: CopilotState | null, flipped: ReadonlySet<number>): ShownMessage {
  const content = typeof message.content === "string" ? message.content : "";
  if (!state?.available || message.id <= 0) return { text: content, kind: "plain" };
  const key = String(message.id);
  if (isStaff(message.role)) {
    const mine = state.originals?.[key];
    if (!mine || mine.trim() === content.trim()) return { text: content, kind: "plain" };
    return flipped.has(message.id) ? { text: content, kind: "sent" } : { text: mine, kind: "yours" };
  }
  if (message.role !== "user" && message.role !== "assistant") return { text: content, kind: "plain" };
  const translated = state.translate ? state.translations?.[key] : undefined;
  // A message already in the staff's language comes back unchanged: nothing to offer.
  if (!translated || translated.trim() === content.trim()) return { text: content, kind: "plain" };
  return flipped.has(message.id) ? { text: content, kind: "original" } : { text: translated, kind: "translated" };
}

/** The messages of the transcript not yet translated: worth one more request. */
export function awaitingTranslation(state: CopilotState | null): boolean {
  return !!state?.available && !!state.translate && !state.cap?.reached && (state.pending?.length ?? 0) > 0;
}

/** A reply written now goes out translated (after the preview) unless the person says otherwise. */
export function replyIsTranslated(state: CopilotState | null): boolean {
  return !!state?.available && !!state.translate && !state.cap?.reached;
}

export function mergeTranslations(state: CopilotState, added: Record<string, string>): CopilotState {
  const done = new Set(Object.keys(added));
  return {
    ...state,
    translations: { ...(state.translations ?? {}), ...added },
    pending: (state.pending ?? []).filter((id) => !done.has(String(id))),
  };
}
