import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { apiFetch } from "@/admin/lib/api";
import { usePoll } from "@/admin/lib/poll";
import { wpAttachmentClient, type ChatAttachment } from "@/lib/chat-attachments";
import { SUPPORT_TEAM_PLAN_REQUIRED, reportSupportTeamPlanRequired } from "@/admin/lib/support-team";
import { isSupportAction, markSupportReplySeen, type SupportActionId } from "@/admin/lib/support-state";

export interface SupportThread {
  id: number;
  status: string;
  title: string | null;
  last_message_at: string | null;
  created_at: string | null;
}

export interface SupportMessage {
  id: number;
  role: "user" | "assistant" | "human" | "system";
  content: string;
  format: string;
  created_at: string | null;
  attachments?: ChatAttachment[];
  /** A person's reply: who wrote it ("Giulia"), when the team member has a name. */
  name?: string | null;
  /** The action card the assistant proposed with this answer (the server checked it). */
  action?: SupportActionId | null;
}

/** Codes whose detail the API writes for the dashboard user (USER_FACING_403_CODES in the proxy). */
const PLAN_CODES = new Set([SUPPORT_TEAM_PLAN_REQUIRED, "support_profile_limit"]);

/**
 * The proxy's error event for a turn the API refused (class-ar-rest.php
 * support_stream_error): `error`, `status`, and when known `code` and, on a
 * 429, `retry_after` in seconds.
 */
class SupportStreamError extends Error {
  constructor(message: string, readonly status: number, readonly code: string, readonly retryAfter: number | null) {
    super(message);
    this.name = "SupportStreamError";
  }
}

function streamError(parsed: Record<string, unknown>): SupportStreamError {
  const retry = Number(parsed.retry_after);
  return new SupportStreamError(
    String(parsed.error),
    Number(parsed.status) || 0,
    typeof parsed.code === "string" ? parsed.code : "",
    Number.isFinite(retry) && retry > 0 ? Math.ceil(retry) : null,
  );
}

/** `section`: the admin page open now ("assistente/contenuti"), sent with each message. */
export function useSupportChat({ section }: { section?: string } = {}) {
  const sectionRef = useRef(section);
  sectionRef.current = section;
  const attachmentClient = useMemo(() => wpAttachmentClient("support-chat/attachments"), []);
  const cfg = (window as any).AlphaRecallAdmin || {};
  const storageKey = `ar-support-active-thread:${cfg.settings?.tenant_id || cfg.restUrl || ""}:${cfg.currentUser?.id || ""}`;
  const [threads, setThreads] = useState<SupportThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<number | null>(() => {
    try {
      const id = Number(localStorage.getItem(storageKey));
      return Number.isSafeInteger(id) && id > 0 ? id : null;
    } catch { return null; }
  });
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [streamingText, setStreamingText] = useState("");
  const [loading, setLoading] = useState(false);
  const [threadsLoading, setThreadsLoading] = useState(true);
  // "Plan": the plan does not include this, errorDetail carries the API's own
  // (Italian) reason; "Wait": rate limited, retryAfter is the wait in seconds.
  // "Server": the API answered with its own sentence (errorDetail) instead of a reply.
  const [error, setError] = useState<"History" | "Messages" | "Send" | "Close" | "Unavailable" | "Plan" | "Wait" | "Server" | null>(null);
  // The action proposed by the answer that just streamed, until the saved message (which carries it) is read.
  const [proposedAction, setProposedAction] = useState<SupportActionId | null>(null);
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [retryAfter, setRetryAfter] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [threadStatus, setThreadStatus] = useState("open");
  const activeRef = useRef(activeThreadId);
  const epoch = useRef(0);
  const mounted = useRef(true);
  const abortRef = useRef<AbortController | null>(null);
  const messageRequest = useRef(0);
  // The transcript as the server last gave it (no optimistic bubble), and how many times a conversation was opened.
  const savedRef = useRef<SupportMessage[]>([]);
  const visit = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      epoch.current++;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      if (activeThreadId) localStorage.setItem(storageKey, String(activeThreadId));
      else localStorage.removeItem(storageKey);
    } catch { /* Storage may be disabled. */ }
  }, [activeThreadId, storageKey]);

  const fetchThreads = useCallback(async () => {
    setThreadsLoading(true);
    try {
      const res = await apiFetch<{ items: SupportThread[] }>("/support-chat/threads", { cache: "reload" });
      if (mounted.current) {
        setThreads(res.items || []);
        setError(prev => prev === "History" ? null : prev);
      }
    } catch { if (mounted.current) setError(prev => prev || "History"); }
    finally { if (mounted.current) setThreadsLoading(false); }
  }, []);

  const fetchMessages = useCallback(async (threadId: number, initial = false) => {
    const generation = epoch.current;
    const request = ++messageRequest.current;
    const current = () => mounted.current && generation === epoch.current
      && activeRef.current === threadId && request === messageRequest.current && !abortRef.current;
    if (initial) setLoading(true);
    try {
      // Full reconciliation uses only persisted IDs/timestamps. Browser-clock
      // optimistic timestamps must never become an `after` cursor.
      const res = await apiFetch<{ messages: SupportMessage[]; status: string }>(
        `/support-chat/threads/${threadId}/messages`, { cache: "reload" }
      );
      if (current()) {
        savedRef.current = res.messages || [];
        setMessages(savedRef.current);
        setThreadStatus(res.status || "open");
        setStreamingText("");
        setProposedAction(null);
        setError(prev => prev === "Messages" ? null : prev);
        // The API has just recorded this read: the reply is no longer "unseen".
        markSupportReplySeen(threadId);
      }
    } catch (err) {
      if (current() && (err as { status?: number } | null)?.status === 404) {
        // The thread is gone (retention, an old e-mail link): the normal opening, not an error bar.
        epoch.current++;
        activeRef.current = null;
        savedRef.current = [];
        setActiveThreadId(null);
        setMessages([]);
        setThreadStatus("open");
        setStreamingText("");
        setProposedAction(null);
        setLoading(false);
        setError(prev => prev === "Messages" ? null : prev);
        return;
      }
      if (current()) setError(prev => prev || "Messages");
      return err; // The poll backs off on it.
    }
    finally { if (current()) setLoading(false); }
  }, []);

  useEffect(() => { void fetchThreads(); }, [fetchThreads]);

  // Poll AI-owned and closed threads too: staff can take over or reopen them
  // at any time. One poller per open thread: it never overlaps slow requests,
  // pauses in a hidden tab and backs off on errors and 429s.
  const openedRef = useRef(false);
  useEffect(() => { openedRef.current = true; }, [activeThreadId]);
  usePoll(async () => {
    const threadId = activeRef.current;
    if (!threadId || abortRef.current) return;
    const initial = openedRef.current;
    openedRef.current = false;
    const failed = await fetchMessages(threadId, initial);
    if (failed) throw failed;
  }, { enabled: activeThreadId !== null, resetKey: activeThreadId, intervalMs: 5000, path: "/support-chat" });

  const cancelWork = useCallback(() => {
    epoch.current++;
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setLoading(false);
    setStreamingText("");
    setProposedAction(null);
    setError(null);
  }, []);

  const selectThread = useCallback((id: number | null) => {
    const reselecting = id !== null && activeRef.current === id;
    cancelWork();
    visit.current++;
    savedRef.current = [];
    activeRef.current = id;
    setActiveThreadId(id);
    setMessages([]);
    setThreadStatus("open");
    setLoading(id !== null);
    if (reselecting) void fetchMessages(id, true);
  }, [cancelWork, fetchMessages]);

  const startNewThread = useCallback(() => selectThread(null), [selectThread]);

  /** False: the message never reached the conversation (refused, or the network dropped), so the composer takes it back. */
  const sendMessage = useCallback(async (content: string, attachments: ChatAttachment[] = []): Promise<boolean> => {
    const cfg = (window as any).AlphaRecallAdmin || {};
    if (!content.trim() || abortRef.current) return false;
    if (!cfg.supportStreamUrl) { setError("Unavailable"); return false; }
    setError(null);
    const startedVisit = visit.current;
    const known = new Set(savedRef.current.map(message => message.id));
    const optimisticId = -Date.now();
    // The API saves the question before its first event: from then on it is in the conversation.
    let accepted = false;
    let failed = false;
    const generation = ++epoch.current;
    const controller = new AbortController();
    abortRef.current = controller;
    const current = () => mounted.current && epoch.current === generation && !controller.signal.aborted;
    let threadId = activeRef.current;
    setMessages(prev => [...prev, {
      id: optimisticId, role: "user", content: content.trim(), format: "text", created_at: null,
      attachments,
    }]);
    setSending(true);
    setLoading(false);
    setStreamingText("");
    try {
      const res = await fetch(cfg.supportStreamUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-WP-Nonce": cfg.nonce || "" },
        body: JSON.stringify({ input: { query: content.trim() }, conversation_id: threadId, attachment_ids: attachments.map(file => file.id),
          ...(sectionRef.current ? { section: sectionRef.current } : {}) }),
        signal: controller.signal,
      });
      if (!current()) return true;
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let finished = false;
      try {
        while (current() && !finished) {
          const { done, value } = await reader.read();
          if (!current()) break;
          buffer += decoder.decode(value, { stream: !done });
          const lines = buffer.split("\n");
          buffer = done ? "" : lines.pop() || "";
          for (const line of lines) {
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data) continue;
            if (data === "[DONE]") { finished = true; break; }
            let parsed;
            try { parsed = JSON.parse(data); } catch { continue; }
            if (!parsed.error) accepted = true;
            if (parsed.event === "conversation_id" && Number.isSafeInteger(parsed.conversation_id) && parsed.conversation_id > 0) {
              threadId = parsed.conversation_id;
              activeRef.current = threadId;
              setActiveThreadId(threadId);
            } else if (parsed.event === "support_status") {
              setThreadStatus(parsed.status);
              // Takeover cancels this AI turn, including any partial text.
              // Do not wait for the proxy to close its response body.
              setStreamingText("");
              finished = true;
              break;
            } else if (parsed.event === "support_action") {
              if (isSupportAction(parsed.action)) setProposedAction(parsed.action);
            } else if (parsed.delta) {
              accumulated += parsed.delta;
              setStreamingText(accumulated);
            } else if (parsed.error) {
              throw streamError(parsed);
            }
          }
          if (done) break;
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    } catch (err: any) {
      if (current() && err.name !== "AbortError") {
        failed = !accepted;
        if (err instanceof SupportStreamError && PLAN_CODES.has(err.code)) {
          // Same as lib/api: a member refused for the plan gets the plan notice.
          if (err.code === SUPPORT_TEAM_PLAN_REQUIRED) reportSupportTeamPlanRequired();
          setErrorDetail(err.message);
          setError("Plan");
        } else if (err instanceof SupportStreamError && (err.status === 429 || err.code.startsWith("rate_limited"))) {
          setRetryAfter(err.retryAfter);
          setError("Wait");
        } else if (err instanceof SupportStreamError && !err.status && !err.code && err.message.trim()) {
          // No status and no code: the API's own sentence for a turn it could not answer.
          setErrorDetail(err.message.trim());
          setError("Server");
        } else {
          setError("Send");
        }
      }
    } finally {
      if (current()) {
        abortRef.current = null;
        setSending(false);
        // The API commits before DONE. Polling also reconciles interrupted
        // requests, without delayed callbacks that can resurrect old threads.
        if (threadId) await fetchMessages(threadId);
        // A refused message goes back to the composer without waiting for the list.
        if (failed) void fetchThreads();
        else await fetchThreads();
      }
    }
    if (!failed || !mounted.current || visit.current !== startedVisit) return true;
    // The connection can drop after the question was saved: the transcript just read says so.
    if (savedRef.current.some(message => message.role === "user" && !known.has(message.id) && message.content === content.trim())) return true;
    setMessages(prev => prev.filter(message => message.id !== optimisticId));
    return false;
  }, [fetchMessages, fetchThreads]);

  const closeThread = useCallback(async (id: number) => {
    if (activeRef.current === id) cancelWork();
    const generation = epoch.current;
    try {
      await apiFetch(`/support-chat/threads/${id}/close`, { method: "POST" });
      if (mounted.current && generation === epoch.current && activeRef.current === id) {
        setThreadStatus("closed");
        await fetchMessages(id);
      }
      await fetchThreads();
    } catch {
      if (mounted.current && generation === epoch.current && activeRef.current === id) setError("Close");
    }
  }, [cancelWork, fetchMessages, fetchThreads]);

  // Refresh only reads persisted state. Never replay an interrupted POST, which
  // may already have been committed by the server (or queued for a human).
  const refresh = useCallback(async () => {
    setError(null);
    if (activeRef.current && !abortRef.current) await fetchMessages(activeRef.current, true);
    await fetchThreads();
  }, [fetchMessages, fetchThreads]);

  return { threads, activeThreadId, messages, streamingText, proposedAction, loading, sending, threadsLoading, error, errorDetail, retryAfter,
    threadStatus, sendMessage, startNewThread, selectThread, closeThread, fetchThreads, refresh, attachmentClient };
}
