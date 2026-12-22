/**
 * What the team typed in a chat and did not send, kept while the dashboard is
 * open: Le persone draws one chat at a time, so a reply or a note half written
 * went away with its chat. In this tab's memory only, never stored.
 */
import type { ReplyVia } from "./case-model";

export interface ComposerDraft {
  reply: string;
  note: string;
  mode: "reply" | "note";
  /** The channel the person chose for this chat's replies; null follows the API. */
  via: ReplyVia | null;
}

export class ComposerMemory {
  private drafts = new Map<number, ComposerDraft>();
  /** "Rispondi come": the admin's pick holds across chats until they change it. */
  replyAs: string | null = null;

  draft(threadId: number | undefined): ComposerDraft | undefined {
    return threadId === undefined ? undefined : this.drafts.get(threadId);
  }

  keep(threadId: number, draft: ComposerDraft): void {
    if (draft.reply.trim() || draft.note.trim() || draft.via) this.drafts.set(threadId, draft);
    else this.drafts.delete(threadId);
  }

  /** A reply that did not leave while its chat was no longer on screen: there when the chat is opened again. */
  putBack(threadId: number, reply: string): void {
    const draft = this.drafts.get(threadId);
    if (!draft?.reply.trim()) this.keep(threadId, { note: "", mode: "reply", via: null, ...draft, reply });
  }

  forget(threadId: number): void {
    this.drafts.delete(threadId);
  }

  clear(): void {
    this.drafts.clear();
    this.replyAs = null;
  }
}

/** Messaggi's own. */
export const composerMemory = new ComposerMemory();
