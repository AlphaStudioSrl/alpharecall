import { useState, useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { apiFetch, errorText } from "@/admin/lib/api";
import { staleGet } from "@/admin/lib/get-memory";
import { ApiRequestError, RateLimitError } from "@/admin/lib/rate-limit";
import { useApp } from "@/admin/app-context";
import { CHAT_INBOX_CHANGED, markThreadRead, updateInboxState, type InboxStateUpdate } from "@/admin/lib/chat-inbox";
import { reuseUnchanged, sameData } from "@/admin/lib/stable";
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

const NEEDS_PERSON = new Set<ChatThread["status"]>(["handoff", "escalated"]);
const AI_OWNED = new Set<ChatThread["status"]>(["open", "active", "pending"]);
const CLOSED = new Set<ChatThread["status"]>(["resolved", "closed"]);

export const needsPerson = (thread: ChatThread) => NEEDS_PERSON.has(thread.status);
export const isAiOwned = (thread: ChatThread) => AI_OWNED.has(thread.status);
export const isClosed = (thread: ChatThread) => CLOSED.has(thread.status);

/** What the search box asks for: trimmed, inner runs of spaces as one; "" (no search) for spaces alone. */
export const searchTerm = (value: string) => value.trim().replace(/\s+/g, " ");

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

/**
 * The chat open in Messaggi: its transcript, its poll, and what is done to it (reply, status, title,
 * star, spam label, delete). Which chats there are is the people list's (use-people.ts).
 */
export function useConversations() {
  const { t } = useApp();
  // The open chat as its detail names it, never with its transcript; null until that arrives.
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // Whose transcript `messages` is. While another thread's loads, the last
  // one stays on screen (dimmed) instead of a blank pane and a spinner.
  const [messagesFor, setMessagesFor] = useState<number | null>(null);
  const messagesForRef = useRef<number | null>(null);
  const showingTranscriptOf = useCallback((threadId: number | null) => {
    messagesForRef.current = threadId;
    setMessagesFor(threadId);
  }, []);
  const pendingSeq = useRef(0);
  const [selectedThreadId, setSelectedThreadId] = useState<number | null>(null);
  // The last transcripts opened, shown at once when one is reopened.
  const transcripts = useRef(new RecentTranscripts());
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedIdRef = useRef<number | null>(null);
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
  // A transcript read that started before a change settled carries the old
  // status: it must not put it back on that thread.
  const threadRevision = useRef(0);
  const settledRevision = useRef(new Map<number, number>());
  const changedSince = (threadId: number, revision: number) => (settledRevision.current.get(threadId) ?? 0) > revision;

  /* ---------- load messages for a thread ---------- */

  const loadMessages = useCallback(async (threadId: number, quiet = false) => {
    const version = ++messageVersion.current;
    const revision = inboxRevision.current;
    const statusRevision = threadRevision.current;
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
        `/chat-threads/${encodeURIComponent(threadId)}`, { cache: "reload" }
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
      setThread((prev) => {
        if (changedSince(threadId, statusRevision)) return prev;
        if (prev?.id !== threadId) {
          const { messages: _transcript, ...opened } = currentDetail;
          return opened;
        }
        const merged = mergeThreadUpdate(prev, currentDetail);
        return sameData(prev, merged) ? prev : merged;
      });
    } catch (err) {
      if (selectedIdRef.current !== threadId || version !== messageVersion.current) return;
      // A failed background refresh keeps the open chat and its transcript:
      // the next poll, backed off, brings it up to date. Only a chat the API
      // no longer has (404), or whose transcript never arrived, is closed by it.
      const missing = err instanceof ApiRequestError && err.status === 404;
      if (quiet && (err instanceof RateLimitError || (!missing && messagesForRef.current === threadId))) throw err;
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

  /* ---------- select a thread ---------- */

  const selectThread = useCallback(
    (threadId: number | null) => {
      setSelectedThreadId(threadId);
      selectedIdRef.current = threadId;
      // Only the open chat is kept: a day's worth of chats read would pile up here.
      setThread((prev) => (prev?.id === threadId ? prev : null));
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
      ++inboxRevision.current;
      latestInboxState.current.set(threadId, state);
      setThread((prev) => (prev?.id === threadId ? { ...prev, ...state } : prev));
    };
    window.addEventListener(CHAT_INBOX_CHANGED, changed);
    return () => window.removeEventListener(CHAT_INBOX_CHANGED, changed);
  }, []);

  const selectedThread = thread?.id === selectedThreadId ? thread : null;
  // Null until the chat's detail says how far it was read: a remembered transcript on screen marks nothing.
  const readCursor = selectedThread ? selectedThread.last_read_message_id ?? 0 : null;
  useEffect(() => {
    if (readCursor === null || selectedThreadId === null || loadingMessages || document.visibilityState !== "visible") return;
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
  }, [selectedThreadId, messages, loadingMessages, readCursor]);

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

  /** "Segna come spam" / "Segna come proposta" / "Non è spam" (null): the chat says so at once. */
  const labelSpam = useCallback(async (threadId: number, label: "spam" | "pitch" | null) => {
    try {
      const res = await apiFetch<{ id: number; spam_label: "spam" | "pitch" | null }>(`/chat-threads/${threadId}/spam`, {
        method: "POST",
        body: JSON.stringify({ label }),
      });
      const next = res?.spam_label ?? label;
      setThread((prev) => (prev?.id === threadId ? { ...prev, spam_label: next, spam_signals: next ? prev.spam_signals : [] } : prev));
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
      if (!content.trim()) return;
      // The chat did not load, so there is nothing to reply to: rejecting keeps the draft in the composer.
      if (!threadId) {
        setError(t("inboxPage.errors.messages"));
        throw new Error("No conversation is open.");
      }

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
          // The reply is saved: a failed read here must not look like a failed send (the poll reads it again).
          if (selectedIdRef.current === threadId) await loadMessages(threadId, true).catch(() => {});
        }

        // No toast either way: the reply shows in the transcript, a failure in
        // the alert above the composer, and on phones a toast would sit on the
        // send button.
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
    [selectedThreadId, loadMessages, t]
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
        setThread((prev) => (prev?.id === threadId
          ? mergeThreadUpdate(prev, inbox ? { ...updated, ...inbox } : updated)
          : prev));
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

  /** Resolves false when the chat was not deleted (the toast says so). */
  const deleteThread = useCallback(
    async (threadId: number): Promise<boolean> => {
      try {
        await apiFetch(`/chat-threads/${encodeURIComponent(threadId)}`, {
          method: "DELETE",
        });
        setThread((prev) => (prev?.id === threadId ? null : prev));
        transcripts.current.forget(threadId);
        if (selectedThreadId === threadId) {
          setSelectedThreadId(null);
          selectedIdRef.current = null;
          ++messageVersion.current;
          setMessages([]);
          showingTranscriptOf(null);
        }
        toast.success(t("toast.conversationDeleted"));
        return true;
      } catch (err) {
        toast.error(errorText(err, t("inboxPage.errors.delete")));
        return false;
      }
    },
    [selectedThreadId, t, showingTranscriptOf]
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
          setThread((prev) => (prev?.id === threadId ? { ...prev, title } : prev));
          toast.success(t("toast.titleGenerated"));
        }
      } catch (err) {
        toast.error(errorText(err, t("inboxPage.errors.title")));
      }
    },
    [t]
  );

  // The reopened copy follows what the open thread shows (a reply just sent).
  // Only the server's messages: a pending reply is not part of it yet.
  useEffect(() => {
    const id = selectedIdRef.current;
    if (id === null || loadingMessages || messagesFor !== id) return;
    transcripts.current.remember(id, messages.some((message) => message.pending)
      ? messages.filter((message) => !message.pending) : messages);
  }, [messages, loadingMessages, messagesFor]);

  // Live refresh of the open transcript: paused in a hidden tab, one debounced
  // refresh on return, backing off on errors and 429s.
  usePoll(async () => {
    if (selectedIdRef.current !== null) await loadMessages(selectedIdRef.current, true);
  }, { intervalMs: 10000, immediate: false, path: "/chat-threads" });

  useEffect(() => () => {
    ++messageVersion.current;
  }, []);

  return {
    messages,
    /** Whose transcript `messages` is: another thread's while the selected one loads. */
    messagesThreadId: messagesFor,
    selectedThreadId,
    /** The open chat, once its detail arrived. */
    selectedThread,
    /** The pending update of each thread (see threadUpdateKey); absent when none is in flight. */
    updating,
    loadingMessages,
    sending,
    error,
    selectThread,
    sendReply,
    updateThread,
    deleteThread,
    generateTitle,
    toggleFavorite,
    labelSpam,
  };
}
