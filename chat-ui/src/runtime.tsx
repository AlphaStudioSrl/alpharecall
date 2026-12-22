"use client";

import { takeClientSignals } from "./lib/client-signals";
import { getChatStrings } from "@/strings";
import * as React from "react";
import {
  GenerationStage,
  TamboStubProvider,
  TamboThreadInputProvider,
  type TamboThread,
  type TamboThreadMessage,
} from "@tambo-ai/react";
import type TamboAI from "@tambo-ai/typescript-sdk";
import { fetchWithProofOfWork } from "@/lib/pow-fetch";
import { NO_REPLY_ERROR, STREAM_CUT_ERROR } from "@/lib/reply-errors";
import { cancelTurn, newTurnId } from "@/lib/turn-cancel";
import { awaitsPerson, sendVisitorPresence } from "@/lib/visitor-presence";
import { createAttachmentClient, type AttachmentClient, type ChatAttachment } from "@/lib/chat-attachments";
import { parsePowChallenge, powHeader, solveProofOfWork, type PowChallenge } from "@/lib/proof-of-work";
import { operatorOf } from "@/lib/operator-name";
import { pageLanguagePath, restEndpoint } from "@/lib/rest-url";
import { folderKey, touchWidgetActivity } from "@/lib/storage-expiry";
import { isVisitorUnknown, VISITOR_UNKNOWN } from "@/lib/visitor-unknown";

export type RuntimeConfig = {
  restBase: string;
  streamUrl: string;
  nonce?: string;
  chatSig?: string;
  chatTs?: string;
  conversationId?: number | null;
  setConversationId: (id: number | null) => void;
  setFollowups: (items: string[]) => void;
  visitorToken?: string | null;
  deviceId?: string | null;
  onFeedback?: (event: "send" | "reply") => void;
  beforeSend?: (text: string) => Promise<SendPermission> | SendPermission;
  /**
   * The chat session (lib/chat-session): awaited before a request when the
   * render has none yet, and asked again with `force` after a 403.
   */
  getSession?: (options?: { force?: boolean }) => Promise<{ chatSig: string; chatTs: string; nonce: string }>;
  /**
   * The server says this browser's visitor no longer exists (visitor_unknown:
   * deleted by the site owner or an erasure request). Forget the stored token
   * and get a new visitor: anonymous, or the visitor-info form when the site
   * asks for it. Called at most once per send; a ban never gets here.
   */
  recoverVisitor?: () => Promise<SendPermission>;
  /** The same news outside a send (transcript read, polling): forget the token only. */
  onVisitorUnknown?: () => void;
};

export type SendPermission = {
  allowed: boolean;
  visitorToken?: string | null;
  chatSig?: string;
  chatTs?: string;
  /** The session's wp_rest nonce: "" for a guest, who sends no X-WP-Nonce. */
  nonce?: string;
  /** Not allowed because the session or the registration failed; absent when the visitor closed the consent form. */
  error?: string;
};

/** A message that never left the browser: the thread says so and Riprova sends it again. */
export type FailedSend = { text: string; attachments?: ChatAttachment[]; error: string };

type ContentPart = TamboAI.Beta.Threads.ChatCompletionContentPart;
type MessageRowsResponse = { messages?: any[]; status?: string; ai_enabled?: boolean } | any[];

type InflightRequest = {
  assistantMessageId: string;
  aiExpected: boolean;
  stoppedByHandoff?: boolean;
  controller: AbortController;
  toolMessageId: string | null;
  /** Sent with the question; Stop names it in /chat/cancel (lib/turn-cancel). */
  turnId: string;
  /** Characters of the answer on screen now: a stopped turn keeps only those. */
  shownChars: () => number;
};

export type RuntimeMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: string;
  renderedComponent?: React.ReactNode;
  metadata?: Record<string, unknown>;
  toolName?: string | null;
  toolResult?: any;
  /** The visitor stopped this answer: what was drawn stays, marked "Interrotta". */
  cancelled?: boolean;
};

type ChatRuntimeContextValue = {
  messages: RuntimeMessage[];
  isRunning: boolean;
  statusMessage: string;
  /** The tool the running step is using ("" while the model only thinks): the live line draws its icon. */
  statusTool: string;
  humanHandling: boolean;
  /**
   * The thread's raw status from the backend: "open" (the AI answers),
   * "escalated" (the AI handed it to the team, nobody has replied yet),
   * "handoff" (the team owns it: an operator replied or took over, but also a
   * visitor writing into a closed thread), "closed"; null before the server says.
   */
  chatStatus: string | null;
  /** A person from the team has actually written in this thread. */
  humanJoined: boolean;
  setConversationStatus: (conversationId: number, status: string, handoffContact?: string | null) => void;
  handoffContact: string | null;
  awaitingPerson: boolean;
  error: string | null;
  failedSend?: FailedSend | null;
  sendMessage: (text: string, attachments?: ChatAttachment[]) => Promise<boolean>;
  attachmentClient: AttachmentClient;
  conversationKey: string;
  cancel: () => void;
  clearConversation: () => void;
  appendHumanMessage: (text: string, source?: { id?: number; created_at?: string; conversationId: number; attachments?: ChatAttachment[]; profile_name?: string }) => void;
  /** The server no longer has this thread (404): stop naming it in new turns. */
  forgetConversation: (conversationId: number) => void;
  /** The server no longer has this browser's visitor (visitor_unknown): forget it and its threads. */
  forgetVisitor: () => void;
};

const ChatRuntimeContext = React.createContext<ChatRuntimeContextValue | null>(null);

const LOCAL_PROJECT_ID = "alpharecall-local";
const streamDisabledKey = () => folderKey("alpharecall_stream_disabled");
const DEFAULT_TOOL_NAME = "tool";
/** Statuses the stream proxy uses to refuse one request (body too long, bad
 * attachment, malformed visitor token), with a visitor-facing SSE error frame. */
const STREAM_REFUSAL_STATUSES = new Set([400, 413, 422]);

/** The config with what a send permission carries (visitor token, session) applied. */
const withPermission = (cfg: RuntimeConfig, permission: SendPermission): RuntimeConfig => ({
  ...cfg,
  ...(permission.visitorToken ? { visitorToken: permission.visitorToken } : {}),
  ...(permission.chatSig ? { chatSig: permission.chatSig } : {}),
  ...(permission.chatTs ? { chatTs: permission.chatTs } : {}),
  ...(typeof permission.nonce === "string" ? { nonce: permission.nonce } : {}),
});

/** The `error` of the first `data: {...}` frame of a refused stream, or "". */
export const streamErrorText = (body: string): string => {
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith("data:")) continue;
    try {
      const parsed = JSON.parse(line.slice(5).trim());
      if (parsed && typeof parsed.error === "string" && parsed.error.trim()) return parsed.error.trim();
    } catch {
      // not a JSON frame
    }
  }
  return "";
};

/**
 * The status line the API wrote for this step (app/status_lines.py: the topic searched, the pages read, the day
 * checked), when there is one: plain text, one line, capped. Older APIs send none and the widget's own string stands.
 */
/** The conversation states in which a person, not the assistant, answers. */
const HUMAN_STATUSES = ["handoff", "escalated", "closed"];

export const streamStatusLabel = (raw: unknown): string => {
  if (typeof raw !== "string") return "";
  const line = raw.replace(/\s+/g, " ").trim();
  if (!line) return "";
  return line.length > 140 ? `${line.slice(0, 139).trimEnd()}…` : line;
};

const toolStatusMessage = (toolNames: string[]) => {
  const statuses = getChatStrings().toolStatuses || {};
  if (toolNames.length > 1) {
    return statuses.default || getChatStrings().thinking;
  }
  return statuses[toolNames[0]] || statuses.default || getChatStrings().thinking;
};

const nowISO = () => new Date().toISOString();

/** The next frame, or about one where there are no frames (tests, a worker). */
const requestFrame = (callback: () => void): number =>
  typeof window !== "undefined" && typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame(() => callback())
    : (setTimeout(callback, 16) as unknown as number);
const cancelFrame = (id: number) => {
  if (typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(id);
  else clearTimeout(id);
};

const randomId = (prefix: string) => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 11)}`;
};

const normalizeConversationId = (value: unknown): number | null => {
  if (value == null) return null;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : null;
};

const threadIdForConversation = (conversationId: number) => `conversation:${conversationId}`;

const textPart = (text: string): ContentPart[] => [{ type: "text", text }];

const safeStringify = (value: unknown) => {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const toolPayloadToContent = (payload: unknown): ContentPart[] => {
  if (payload == null) return [];
  if (typeof payload === "string") {
    return payload ? textPart(payload) : [];
  }
  return textPart(safeStringify(payload));
};

const extractText = (message?: TamboThreadMessage) => {
  if (!message || !Array.isArray(message.content)) return "";
  return message.content
    .filter((item) => item?.type === "text" && typeof item.text === "string")
    .map((item) => item.text || "")
    .join("");
};

const buildHistory = (messages: readonly TamboThreadMessage[]) => {
  return messages
    .filter((msg) => (msg.role === "user" || msg.role === "assistant") && !isSyntheticWelcome(msg))
    .map((msg) => ({ role: msg.role, content: extractText(msg) }))
    .filter((item) => item.content && item.content.trim())
    .slice(-12);
};

/** The tool behind the newest assistant message, if any. */
const lastAssistantTool = (messages?: Array<{ role?: string; toolCallRequest?: { toolName?: string } }>) => {
  for (let i = (messages?.length ?? 0) - 1; i >= 0; i -= 1) {
    if (messages![i].role === "assistant") return messages![i].toolCallRequest?.toolName;
  }
  return undefined;
};

const createThread = (threadId: string, conversationId: number | null): TamboThread => {
  const timestamp = nowISO();
  return {
    id: threadId,
    createdAt: timestamp,
    updatedAt: timestamp,
    projectId: LOCAL_PROJECT_ID,
    metadata: conversationId ? { conversation_id: conversationId } : {},
    generationStage: GenerationStage.IDLE,
    statusMessage: "",
    // Every thread opens with the tenant-configured welcome message so the
    // chat is never empty (see getWelcomeText / buildHistory exclusion).
    messages: [createWelcomeMessage(threadId)],
  };
};

const isRunningStage = (stage?: TamboThread["generationStage"] | GenerationStage) => {
  return (
    stage === GenerationStage.CHOOSING_COMPONENT ||
    stage === GenerationStage.FETCHING_CONTEXT ||
    stage === GenerationStage.HYDRATING_COMPONENT ||
    stage === GenerationStage.STREAMING_RESPONSE
  );
};

type MessageInit = {
  id?: string;
  threadId: string;
  role: TamboThreadMessage["role"];
  content: ContentPart[];
  createdAt?: string;
  metadata?: Record<string, unknown>;
  toolCallRequest?: TamboAI.ToolCallRequest;
  component?: TamboThreadMessage["component"];
  error?: string;
  parentMessageId?: string;
  isCancelled?: boolean;
};

const createMessage = ({
  id,
  threadId,
  role,
  content,
  createdAt,
  metadata,
  toolCallRequest,
  component,
  error,
  parentMessageId,
  isCancelled,
}: MessageInit): TamboThreadMessage => {
  return {
    id: id || randomId(role),
    threadId,
    role,
    content,
    componentState: {},
    createdAt: createdAt || nowISO(),
    ...(metadata ? { metadata } : {}),
    ...(toolCallRequest ? { toolCallRequest } : {}),
    ...(component ? { component } : {}),
    ...(error ? { error } : {}),
    ...(parentMessageId ? { parentMessageId } : {}),
    ...(isCancelled ? { isCancelled } : {}),
  };
};

/** Marks the synthetic tenant greeting seeded into every thread. */
const SYNTHETIC_WELCOME_KEY = "syntheticWelcome";

const isSyntheticWelcome = (message: TamboThreadMessage): boolean =>
  Boolean((message.metadata as Record<string, unknown> | undefined)?.[SYNTHETIC_WELCOME_KEY]);

/**
 * Tenant-configured initial chatbot message (chat_config.welcomeMessage),
 * falling back to the localized default greeting when unset.
 */
const getWelcomeText = (): string => {
  const cfg =
    (typeof window !== "undefined" && (window as any).AlphaRecallChat?.config) || {};
  const configured = typeof cfg.welcomeMessage === "string" ? cfg.welcomeMessage.trim() : "";
  if (configured) return configured;
  const strings = getChatStrings();
  return `${strings.greeting} ${strings.welcomeSubtitle}`.trim();
};

const createWelcomeMessage = (threadId: string): TamboThreadMessage =>
  createMessage({
    id: `welcome-${threadId}`,
    threadId,
    role: "assistant",
    content: textPart(getWelcomeText()),
    metadata: { [SYNTHETIC_WELCOME_KEY]: true },
  });

const toToolCallRequest = (toolName: string): TamboAI.ToolCallRequest => ({
  toolName,
  parameters: [],
});

const withAssistantToolCall = (
  message: TamboThreadMessage,
  toolName: string,
  phase: "loading" | "complete"
): TamboThreadMessage => {
  const toolCallRequest = toToolCallRequest(toolName || DEFAULT_TOOL_NAME);
  const prevComponent = message.component;
  return {
    ...message,
    toolCallRequest,
    component: {
      componentName: prevComponent?.componentName ?? null,
      componentState: prevComponent?.componentState ?? null,
      message: prevComponent?.message ?? "",
      props: prevComponent?.props ?? {},
      toolCallRequest,
      ...(phase === "loading"
        ? { statusMessage: prevComponent?.statusMessage ?? toolStatusMessage([toolName]) }
        : {
            completionStatusMessage:
              prevComponent?.completionStatusMessage ?? getChatStrings().doneThinking,
          }),
    },
  };
};

const parseRows = (data: MessageRowsResponse): any[] => {
  if (Array.isArray(data)) return data;
  if (Array.isArray((data as any)?.messages)) return (data as any).messages;
  return [];
};

const mapStoredRowToMessages = (row: any, threadId: string): TamboThreadMessage[] => {
  const createdAt = row?.created_at ? new Date(row.created_at).toISOString() : nowISO();
  const role: TamboThreadMessage["role"] = row?.role === "user" ? "user" : "assistant";

  const assistantMessage = createMessage({
    id: row?.id ? `${row.role === "human" ? "human" : "stored"}-${row.id}` : undefined,
    threadId,
    role,
    content: row?.content ? textPart(String(row.content)) : [],
    createdAt,
    metadata: {
      ...(row?.role === "human" ? { human: true, ...operatorOf(row) } : {}),
      attachments: row?.attachments || [],
      ...(Array.isArray(row?.sources) && row.sources.length ? { sources: row.sources } : {}),
      // The server id and the visitor's saved thumb drive the answer rating.
      // "rating" stays absent when the backend has no rating route.
      ...(row?.role === "assistant" && row?.id != null ? { message_id: row.id } : {}),
      ...(row?.role === "assistant" && row && "rating" in row ? { rating: row.rating ?? null } : {}),
    },
    // An answer the visitor stopped keeps its "Interrotta" mark after a reload.
    isCancelled: role === "assistant" && row?.stopped === true,
  });

  const hasTool = !!(row?.tool || row?.tool_output || row?.components);
  if (!hasTool || role !== "assistant") {
    return [assistantMessage];
  }

  const toolName = String(row?.tool || DEFAULT_TOOL_NAME);
  const assistantWithTool = withAssistantToolCall(assistantMessage, toolName, "complete");
  const toolPayload = {
    tool_output: row?.tool_output ?? null,
    components: row?.components ?? null,
  };
  const toolMessage = createMessage({
    id: row?.id ? `stored-tool-${row.id}` : undefined,
    threadId,
    role: "tool",
    content: toolPayloadToContent(toolPayload),
    createdAt,
  });

  return [assistantWithTool, toolMessage];
};

/** Waits before the history of a restored chat is asked for again: a lost connection, a 429, a 5xx. */
const HISTORY_RETRY_MS = [2000, 8000];

/**
 * The server's rows, then what the visitor wrote here while they were loading. The server may already
 * hold that question too (and its answer, known by its id): it is shown once, as it is on screen.
 */
const mergeHistory = (stored: TamboThreadMessage[], current: readonly TamboThreadMessage[]): TamboThreadMessage[] => {
  const storedIds = new Set(stored.map((message) => message.id));
  const local = current.filter((message) => !isSyntheticWelcome(message) && !storedIds.has(message.id));
  const firstSent = extractText(local.find((message) => message.role === "user")).trim();
  if (!firstSent) return [...stored, ...local];
  let from = -1;
  for (let i = stored.length - 1; i >= 0 && from < 0; i -= 1) {
    if (stored[i].role === "user" && extractText(stored[i]).trim() === firstSent) from = i;
  }
  if (from < 0) return [...stored, ...local];
  const metaOf = (message: TamboThreadMessage) => (message.metadata || {}) as Record<string, unknown>;
  const answered = new Set(local.map((message) => metaOf(message).message_id).filter((id) => id != null).map(String));
  const tail = stored.slice(from + 1);
  // An answer that is not on screen: the same question, asked in an earlier turn.
  const sameTurn = tail.every((message) =>
    message.role !== "assistant" || metaOf(message).human === true || answered.has(String(metaOf(message).message_id)));
  if (!sameTurn) return [...stored, ...local];
  return [...stored.slice(0, from), ...local, ...tail.filter((message) => metaOf(message).human === true)];
};

const isAbortError = (error: unknown) => {
  if (!error || typeof error !== "object") return false;
  const err = error as { name?: string };
  return err.name === "AbortError";
};

export const consumeSSE = async (
  stream: ReadableStream<Uint8Array>,
  onData: (data: string) => boolean | void
) => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBuffer = () => {
    if (!buffer) return false;
    buffer = buffer.replace(/\r/g, "");
    const events = buffer.split("\n\n");
    buffer = events.pop() || "";

    for (const eventText of events) {
      const lines = eventText.split("\n");
      const dataLines: string[] = [];
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        let value = line.slice(5);
        if (value.startsWith(" ")) value = value.slice(1);
        dataLines.push(value);
      }
      if (dataLines.length === 0) continue;
      const shouldStop = onData(dataLines.join("\n"));
      if (shouldStop) return true;
    }

    return false;
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (processBuffer()) return;
    }

    buffer += decoder.decode();
    processBuffer();
  } finally {
    // A takeover/status frame (or DONE/PoW retry) can finish before the proxy
    // closes the body. Release the transport as well as the visible AI turn.
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

const filterStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter((item) => item.trim().length > 0);
};

const parseToolResultUncached = (content: TamboThreadMessage["content"]) => {
  if (!Array.isArray(content) || content.length === 0) return null;

  const text = content
    .filter((item) => item?.type === "text" && typeof item.text === "string")
    .map((item) => item.text || "")
    .join("");
  const hasNonText = content.some((item) => item?.type !== "text");

  if (!hasNonText) {
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }

  if (text) {
    try {
      return JSON.parse(text);
    } catch {
      // ignore parse failure and fall through to raw content
    }
  }

  return content;
};

// Parsed tool results by the content array they came from. The runtime builds a new RuntimeMessage
// for the assistant turn on every streamed token; reading the same tool message again must hand
// back the same object, so cards memoized on toolResult (maps, tables, charts) are not rebuilt.
const toolResultCache = new WeakMap<object, unknown>();

/** The tool message's result (JSON when its text parses): the same object for the same content. */
export const parseToolResultFromContent = (content: TamboThreadMessage["content"]) => {
  if (!Array.isArray(content)) return parseToolResultUncached(content);
  if (toolResultCache.has(content)) return toolResultCache.get(content);
  const parsed = parseToolResultUncached(content);
  toolResultCache.set(content, parsed);
  return parsed;
};

export const useChatRuntime = () => {
  const context = React.useContext(ChatRuntimeContext);
  if (!context) {
    throw new Error("useChatRuntime must be used within a ChatRuntimeProvider");
  }
  return context;
};

export function ChatRuntimeProvider({ children, config }: { children: React.ReactNode; config: RuntimeConfig }) {
  const configRef = React.useRef(config);
  configRef.current = config;

  const initialConversationId = normalizeConversationId(config.conversationId);
  const initialThreadIdRef = React.useRef<string>(
    initialConversationId ? threadIdForConversation(initialConversationId) : randomId("thread")
  );

  const [threadMap, setThreadMapState] = React.useState<Record<string, TamboThread>>(() => {
    const threadId = initialThreadIdRef.current;
    return {
      [threadId]: createThread(threadId, initialConversationId),
    };
  });
  const threadMapRef = React.useRef(threadMap);

  const setThreadMap = React.useCallback(
    (
      updater:
        | Record<string, TamboThread>
        | ((prev: Record<string, TamboThread>) => Record<string, TamboThread>)
    ) => {
      setThreadMapState((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater;
        threadMapRef.current = next;
        return next;
      });
    },
    []
  );

  const [currentThreadId, setCurrentThreadIdState] = React.useState<string>(initialThreadIdRef.current);
  const currentThreadIdRef = React.useRef(currentThreadId);

  const setCurrentThreadId = React.useCallback((threadId: string) => {
    currentThreadIdRef.current = threadId;
    setCurrentThreadIdState(threadId);
  }, []);

  const conversationByThreadRef = React.useRef<Record<string, number | null>>({
    [initialThreadIdRef.current]: initialConversationId,
  });
  const inflightRef = React.useRef<Record<string, InflightRequest>>({});

  const loadedConversationIdsRef = React.useRef<Set<number>>(new Set());

  const authHeaders = React.useCallback((cfg: RuntimeConfig) => {
    return {
      // A guest sends no X-WP-Nonce at all: WordPress answers any nonce that is not valid,
      // an empty one included, with a 403.
      ...(cfg.nonce ? { "X-WP-Nonce": cfg.nonce } : {}),
      ...(cfg.chatSig ? { "X-AlphaRecall-Signature": cfg.chatSig } : {}),
      ...(cfg.chatTs ? { "X-AlphaRecall-Timestamp": cfg.chatTs } : {}),
      ...(cfg.visitorToken ? { "X-Visitor-Token": cfg.visitorToken } : {}),
      ...(cfg.deviceId ? { "X-AlphaRecall-Device-Id": cfg.deviceId } : {}),
    };
  }, []);

  /**
   * The session on configRef before a request: the render's copy is "" until
   * POST /chat-session answers, and stale after a renewal it has not seen yet.
   * `force` asks for a new one (after a 403). False when none can be had.
   */
  const withSession = React.useCallback(async (force = false): Promise<boolean> => {
    const getSession = configRef.current.getSession;
    if (!getSession) return !force;
    try {
      const session = await getSession(force ? { force: true } : undefined);
      configRef.current = { ...configRef.current, chatSig: session.chatSig, chatTs: session.chatTs, nonce: session.nonce };
      return true;
    } catch {
      return false;
    }
  }, []);

  const updateThread = React.useCallback(
    (threadId: string, updater: (thread: TamboThread) => TamboThread) => {
      setThreadMap((prev) => {
        const base =
          prev[threadId] || createThread(threadId, conversationByThreadRef.current[threadId] ?? null);
        const updated = updater(base);
        const nextThread: TamboThread = {
          ...updated,
          updatedAt: nowISO(),
        };
        return {
          ...prev,
          [threadId]: nextThread,
        };
      });
    },
    [setThreadMap]
  );

  const setThreadStage = React.useCallback(
    (threadId: string, generationStage: GenerationStage, statusMessage = "", statusTool = "") => {
      updateThread(threadId, (thread) => ({
        ...thread,
        generationStage,
        statusMessage,
        statusTool,
      }));
    },
    [updateThread]
  );

  const appendMessage = React.useCallback(
    (threadId: string, message: TamboThreadMessage) => {
      updateThread(threadId, (thread) => ({
        ...thread,
        messages: [...thread.messages, message],
      }));
    },
    [updateThread]
  );

  const upsertMessageById = React.useCallback(
    (
      threadId: string,
      messageId: string,
      factory: (existing?: TamboThreadMessage) => TamboThreadMessage
    ) => {
      updateThread(threadId, (thread) => {
        const index = thread.messages.findIndex((item) => item.id === messageId);
        if (index === -1) {
          return {
            ...thread,
            messages: [...thread.messages, factory(undefined)],
          };
        }
        const nextMessages = thread.messages.slice();
        nextMessages[index] = factory(nextMessages[index]);
        return {
          ...thread,
          messages: nextMessages,
        };
      });
    },
    [updateThread]
  );

  const findThreadByConversationId = React.useCallback((conversationId: number) => {
    const entries = Object.entries(conversationByThreadRef.current);
    const match = entries.find(([, id]) => id === conversationId);
    return match?.[0] || null;
  }, []);

  // The embedded widget also has an app-level human-message poller. Both
  // polling paths consume the same server-owned state, including empty polls.
  const setConversationStatus = React.useCallback((conversationId: number, status: string, handoffContact?: string | null) => {
    if (!["open", "handoff", "escalated", "closed"].includes(status)) return;
    const threadId = findThreadByConversationId(conversationId);
    if (!threadId) return;
    const inflight = inflightRef.current[threadId];
    const stop = status !== "open" && inflight?.aiExpected;
    if (stop) {
      inflight.stoppedByHandoff = true;
      inflight.controller.abort();
      if (threadId === currentThreadIdRef.current) configRef.current.setFollowups([]);
    }
    updateThread(threadId, (thread) => ({
      ...thread, metadata: { ...thread.metadata, chat_status: status, ...(handoffContact !== undefined ? { handoff_contact: handoffContact } : {}) },
      ...(stop ? {
        generationStage: GenerationStage.IDLE, statusMessage: "",
        messages: thread.messages.filter(message => message.id !== inflight.assistantMessageId && message.id !== inflight.toolMessageId),
      } : {}),
    }));
  }, [findThreadByConversationId, updateThread]);

  const ensureThread = React.useCallback(
    (threadId: string, conversationId: number | null) => {
      if (!threadMapRef.current[threadId]) {
        setThreadMap((prev) => ({
          ...prev,
          [threadId]: createThread(threadId, conversationId),
        }));
      }
      if (!(threadId in conversationByThreadRef.current)) {
        conversationByThreadRef.current[threadId] = conversationId;
      }
    },
    [setThreadMap]
  );

  const setConversationForThread = React.useCallback(
    (threadId: string, conversationId: number) => {
      conversationByThreadRef.current[threadId] = conversationId;
      // The active thread already owns the optimistic user/assistant messages.
      // Mark this conversation as hydrated before publishing its ID to config;
      // otherwise the config effect reloads partial server history mid-stream,
      // removes the empty assistant placeholder, and briefly hides the shimmer.
      loadedConversationIdsRef.current.add(conversationId);
      configRef.current.setConversationId(conversationId);
      updateThread(threadId, (thread) => ({
        ...thread,
        metadata: {
          ...(thread.metadata || {}),
          conversation_id: conversationId,
        },
      }));
    },
    [updateThread]
  );

  /** A thread the server no longer has (deleted by retention): the next
   * question starts a new one instead of naming the dead id. */
  const forgetConversation = React.useCallback(
    (conversationId: number) => {
      loadedConversationIdsRef.current.delete(conversationId);
      for (const [threadId, id] of Object.entries(conversationByThreadRef.current)) {
        if (id !== conversationId) continue;
        conversationByThreadRef.current[threadId] = null;
        updateThread(threadId, (thread) => ({
          ...thread,
          metadata: { ...(thread.metadata || {}), conversation_id: null },
        }));
      }
      if (normalizeConversationId(configRef.current.conversationId) === conversationId) {
        configRef.current.setConversationId(null);
      }
    },
    [updateThread]
  );

  /** Every thread this browser knows: they all belonged to a visitor the server no longer has. */
  const forgetAllConversations = React.useCallback(() => {
    const ids = new Set<number>(Object.values(conversationByThreadRef.current).filter((id): id is number => !!id));
    const current = normalizeConversationId(configRef.current.conversationId);
    if (current) ids.add(current);
    ids.forEach((id) => forgetConversation(id));
  }, [forgetConversation]);

  /** visitor_unknown outside a send: the token and its threads go; the next send starts a new visitor. */
  const forgetVisitor = React.useCallback(() => {
    forgetAllConversations();
    configRef.current = { ...configRef.current, visitorToken: null };
    configRef.current.onVisitorUnknown?.();
  }, [forgetAllConversations]);

  const attachmentClient = React.useMemo(() => createAttachmentClient(async (suffix, init) => {
    if (init.method === "POST") {
      const permission = configRef.current.beforeSend ? await configRef.current.beforeSend("") : { allowed: true };
      if (!permission.allowed || init.signal?.aborted) throw new Error("Upload cancelled");
      configRef.current = withPermission(configRef.current, permission);
    } else {
      await withSession();
    }
    if (!configRef.current.visitorToken) throw new Error("Visitor identification required");
    const send = () => fetchWithProofOfWork(restEndpoint(configRef.current.restBase, `/chat-attachments${suffix}`), {
      ...init, headers: authHeaders(configRef.current), credentials: "same-origin",
    });
    const response = await send();
    if (!(await isVisitorUnknown(response))) return response;
    // This browser's visitor was deleted. An upload is the start of a send: a
    // new visitor, the same file once more. A read or removal of a file the
    // deleted visitor sent only forgets it.
    const recover = configRef.current.recoverVisitor;
    if (init.method !== "POST" || !recover) {
      forgetVisitor();
      return response;
    }
    forgetAllConversations();
    configRef.current = { ...configRef.current, visitorToken: null };
    const permission = await recover().catch((): SendPermission => ({ allowed: false }));
    if (!permission.allowed || !permission.visitorToken || init.signal?.aborted) return response;
    configRef.current = withPermission(configRef.current, permission);
    return send();
  }), [authHeaders, forgetAllConversations, forgetVisitor, withSession]);

  const loadConversationHistory = React.useCallback(
    async (threadId: string, conversationId: number) => {
      // Cleared ("Ricomincia") or forgotten while it loaded: writing would bring the old thread back.
      const gone = () => conversationByThreadRef.current[threadId] !== conversationId;
      const read = () => fetch(
        restEndpoint(configRef.current.restBase, `/chat-threads/${conversationId}/messages`),
        { headers: authHeaders(configRef.current) }
      );
      for (let attempt = 0; ; attempt += 1) {
        try {
          // A conversation restored at load is read before the session has arrived.
          const hasSession = await withSession();
          if (gone()) return;
          let response = await read();
          if (await isVisitorUnknown(response)) {
            // The visitor was deleted, not the session lost: no renewal can help.
            forgetVisitor();
            return;
          }
          if (response.status === 403 && await withSession(true)) response = await read();
          if (response.status === 404) {
            forgetConversation(conversationId);
            return;
          }
          if (response.ok) {
            const data = (await response.json()) as MessageRowsResponse;
            if (gone()) return;
            const rows = parseRows(data);
            const status = !Array.isArray(data) ? data.status : undefined;
            const mapped = rows.flatMap((row) => mapStoredRowToMessages(row, threadId));

            updateThread(threadId, (thread) => {
              // Nothing stops the visitor from writing while this loads: their message, and the
              // state of the turn answering it, stay.
              const written = thread.messages.some((message) => message.role === "user");
              return {
                ...thread,
                // Keep the synthetic greeting as bubble #1 when restoring history.
                messages: [createWelcomeMessage(threadId), ...mergeHistory(mapped, thread.messages)],
                ...(written ? {} : { generationStage: GenerationStage.IDLE, statusMessage: "" }),
                metadata: { ...thread.metadata, chat_status: status },
              };
            });
            return;
          }
          // Any other refusal says the same the next time.
          if (hasSession && response.status < 500 && response.status !== 429) break;
        } catch {
          // The connection, or a body that is not JSON: asked again below.
        }
        if (attempt >= HISTORY_RETRY_MS.length) break;
        await new Promise((resolve) => setTimeout(resolve, HISTORY_RETRY_MS[attempt]));
        if (gone()) return;
      }
      loadedConversationIdsRef.current.delete(conversationId);
    },
    [authHeaders, forgetConversation, forgetVisitor, updateThread, withSession]
  );

  const switchCurrentThread = React.useCallback(
    (threadId: string, fetchThread = true) => {
      const knownConversationId = conversationByThreadRef.current[threadId] ?? null;
      ensureThread(threadId, knownConversationId);
      setCurrentThreadId(threadId);
      configRef.current.setFollowups([]);

      if (knownConversationId) {
        configRef.current.setConversationId(knownConversationId);
        if (fetchThread && !loadedConversationIdsRef.current.has(knownConversationId)) {
          loadedConversationIdsRef.current.add(knownConversationId);
          void loadConversationHistory(threadId, knownConversationId);
        }
      } else {
        configRef.current.setConversationId(null);
      }
    },
    [ensureThread, loadConversationHistory, setCurrentThreadId]
  );

  const startNewThread = React.useCallback(() => {
    const threadId = randomId("thread");
    conversationByThreadRef.current[threadId] = null;
    setThreadMap((prev) => ({
      ...prev,
      [threadId]: createThread(threadId, null),
    }));
    setCurrentThreadId(threadId);
    configRef.current.setConversationId(null);
    configRef.current.setFollowups([]);
  }, [setThreadMap, setCurrentThreadId]);

  const updateThreadName = React.useCallback(
    (name: string, threadId?: string) => {
      const targetThreadId = threadId || currentThreadIdRef.current;
      if (!targetThreadId) return;
      updateThread(targetThreadId, (thread) => ({
        ...thread,
        name,
      }));
    },
    [updateThread]
  );

  const generateThreadName = React.useCallback(
    async (threadId?: string) => {
      const targetThreadId = threadId || currentThreadIdRef.current;
      if (!targetThreadId) {
        throw new Error("No active thread");
      }
      const targetThread =
        threadMapRef.current[targetThreadId] ||
        createThread(targetThreadId, conversationByThreadRef.current[targetThreadId] ?? null);

      const firstUserMessage = targetThread.messages.find((msg) => msg.role === "user");
      const fallback = `Thread ${targetThreadId.slice(-8)}`;
      const generated = extractText(firstUserMessage).trim().slice(0, 48) || fallback;

      updateThreadName(generated, targetThreadId);

      const updatedThread = threadMapRef.current[targetThreadId] || targetThread;
      return {
        id: updatedThread.id,
        createdAt: updatedThread.createdAt,
        updatedAt: updatedThread.updatedAt,
        projectId: updatedThread.projectId,
        metadata: updatedThread.metadata,
        generationStage: updatedThread.generationStage,
        name: updatedThread.name,
        statusMessage: updatedThread.statusMessage,
      } as TamboAI.Beta.Thread;
    },
    [updateThreadName]
  );

  const addThreadMessage = React.useCallback(
    async (message: TamboThreadMessage) => {
      const targetThreadId = message.threadId || currentThreadIdRef.current;
      if (!targetThreadId) return [];

      ensureThread(targetThreadId, conversationByThreadRef.current[targetThreadId] ?? null);

      const normalized: TamboThreadMessage = {
        ...message,
        id: message.id || randomId(message.role),
        threadId: targetThreadId,
        createdAt: message.createdAt || nowISO(),
        componentState: message.componentState || {},
      };

      appendMessage(targetThreadId, normalized);
      return threadMapRef.current[targetThreadId]?.messages ?? [];
    },
    [appendMessage, ensureThread]
  );

  const updateThreadMessage = React.useCallback(
    async (id: string, messagePatch: Partial<TamboThreadMessage> & { threadId: string }) => {
      const targetThreadId = messagePatch.threadId || currentThreadIdRef.current;
      if (!targetThreadId) return;

      upsertMessageById(targetThreadId, id, (existing) => ({
        ...(existing ||
          createMessage({
            id,
            threadId: targetThreadId,
            role: messagePatch.role || "assistant",
            content: messagePatch.content || [],
            createdAt: messagePatch.createdAt || nowISO(),
          })),
        ...messagePatch,
        id,
        threadId: targetThreadId,
        componentState: {
          ...(existing?.componentState || {}),
          ...(messagePatch.componentState || {}),
        },
      }));
    },
    [upsertMessageById]
  );

  const cancel = React.useCallback(async (threadId?: string) => {
    const targetThreadId = threadId || currentThreadIdRef.current;
    if (!targetThreadId) return;

    const inflight = inflightRef.current[targetThreadId];
    if (inflight) {
      inflight.controller.abort();
      // The proxy would let the API finish, save and count the answer.
      void cancelTurn({
        restBase: configRef.current.restBase,
        headers: authHeaders(configRef.current),
        turnId: inflight.turnId,
        shownChars: inflight.shownChars(),
      });
      upsertMessageById(targetThreadId, inflight.assistantMessageId, (existing) => ({
        ...(existing ||
          createMessage({
            id: inflight.assistantMessageId,
            threadId: targetThreadId,
            role: "assistant",
            content: [],
          })),
        isCancelled: true,
      }));
    }

    setThreadStage(targetThreadId, GenerationStage.CANCELLED, "Cancelled");
  }, [authHeaders, setThreadStage, upsertMessageById]);

  const sendThreadMessage = React.useCallback(
    async (
      message: string,
      options?: {
        threadId?: string;
        streamResponse?: boolean;
        contextKey?: string;
        forceToolChoice?: string;
        additionalContext?: Record<string, any>;
        content?: ContentPart[];
        attachments?: ChatAttachment[];
      }
    ) => {
      const targetThreadId = options?.threadId || currentThreadIdRef.current;
      if (!targetThreadId) {
        throw new Error("No active thread");
      }

      if (targetThreadId !== currentThreadIdRef.current) {
        setCurrentThreadId(targetThreadId);
      }

      const knownConversationId =
        conversationByThreadRef.current[targetThreadId] ||
        normalizeConversationId(configRef.current.conversationId);
      ensureThread(targetThreadId, knownConversationId);
      const existingMessages = threadMapRef.current[targetThreadId]?.messages || [];

      const userMessage = createMessage({
        threadId: targetThreadId,
        role: "user",
        metadata: { attachments: options?.attachments || [] },
        content:
          Array.isArray(options?.content) && options?.content.length > 0
            ? options.content
            : textPart(message),
      });
      appendMessage(targetThreadId, userMessage);

      const assistantMessageId = randomId("assistant");
      appendMessage(
        targetThreadId,
        createMessage({
          id: assistantMessageId,
          threadId: targetThreadId,
          role: "assistant",
          content: [],
        })
      );

      setThreadStage(targetThreadId, GenerationStage.STREAMING_RESPONSE, getChatStrings().thinking);
      configRef.current.setFollowups([]);

      const history = buildHistory([...existingMessages, userMessage]);
      const payload: any = {
        workflow: "chat",
        input: { text: message },
        history,
        attachment_ids: (options?.attachments || []).map(file => file.id),
      };
      if (knownConversationId) {
        payload.conversation_id = knownConversationId;
      }
      if (configRef.current.visitorToken) {
        payload.visitor_token = configRef.current.visitorToken;
      }
      const turnId = newTurnId();
      payload.turn_id = turnId;
      // Counts only (keys, paste, pointer, time on page): the spam shield's browser signal.
      payload.client_signals = takeClientSignals();

      const controller = new AbortController();
      const inflight: InflightRequest = {
        assistantMessageId,
        aiExpected: !HUMAN_STATUSES.includes(String(threadMapRef.current[targetThreadId]?.metadata?.chat_status || "")),
        controller,
        toolMessageId: null,
        turnId,
        shownChars: () => replyText.length,
      };
      inflightRef.current[targetThreadId] = inflight;

      configRef.current.onFeedback?.("send");
      let replyText = "";
      let replyFailed = false;
      let hasToolReply = false;
      // Streamed text goes to the thread at most once per frame: each update re-renders the
      // thread, and tokens can arrive many times a frame. Anything else that sets the text
      // (an error, the end of the stream) replaces what is waiting and applies at once.
      let pendingText: string | null = null;
      let pendingFrame: number | null = null;
      const cancelPendingText = () => {
        if (pendingFrame !== null) cancelFrame(pendingFrame);
        pendingFrame = null;
        pendingText = null;
      };
      const flushAssistantText = () => {
        if (pendingFrame !== null) cancelFrame(pendingFrame);
        pendingFrame = null;
        const text = pendingText;
        pendingText = null;
        // A stopped turn keeps only what was on screen when it stopped (shownChars).
        if (text === null || controller.signal.aborted) return;
        setAssistantText(text);
      };
      const streamAssistantText = (text: string) => {
        pendingText = text;
        if (pendingFrame === null) pendingFrame = requestFrame(flushAssistantText);
      };
      const setAssistantText = (text: string) => {
        cancelPendingText();
        if (inflight.stoppedByHandoff) return;
        replyText = text;
        upsertMessageById(targetThreadId, assistantMessageId, (existing) => {
          const base =
            existing ||
            createMessage({
              id: assistantMessageId,
              threadId: targetThreadId,
              role: "assistant",
              content: [],
            });
          return {
            ...base,
            content: text ? textPart(text) : [],
          };
        });
      };

      // Optional "sources" frames (human-readable names of what the answer
      // used) render as chips under the answer; no frame, no chips.
      const setAssistantSources = (items: unknown) => {
        if (!Array.isArray(items) || items.length === 0 || inflight.stoppedByHandoff) return;
        upsertMessageById(targetThreadId, assistantMessageId, (existing) => {
          const base =
            existing ||
            createMessage({
              id: assistantMessageId,
              threadId: targetThreadId,
              role: "assistant",
              content: [],
            });
          return { ...base, metadata: { ...(base.metadata || {}), sources: items } };
        });
      };

      const setAssistantMessageId = (messageId: unknown) => {
        if ((typeof messageId !== "number" && typeof messageId !== "string") || messageId === "" || inflight.stoppedByHandoff) return;
        upsertMessageById(targetThreadId, assistantMessageId, (existing) => {
          const base =
            existing ||
            createMessage({
              id: assistantMessageId,
              threadId: targetThreadId,
              role: "assistant",
              content: [],
            });
          return { ...base, metadata: { ...(base.metadata || {}), message_id: messageId } };
        });
      };

      const setAssistantToolCall = (toolName: string, phase: "loading" | "complete") => {
        upsertMessageById(targetThreadId, assistantMessageId, (existing) => {
          const base =
            existing ||
            createMessage({
              id: assistantMessageId,
              threadId: targetThreadId,
              role: "assistant",
              content: [],
            });
          return withAssistantToolCall(base, toolName, phase);
        });
        // A new hand-off starts its card over; the server clears its side in the same turn.
        if (toolName === "escalate" && phase === "complete") {
          updateThread(targetThreadId, (thread) => ({ ...thread, metadata: { ...thread.metadata, handoff_contact: null } }));
        }
      };

      const upsertToolMessage = (payloadValue: unknown) => {
        hasToolReply = true;
        // Only this turn's own message: a thread cleared, or answered by another turn meanwhile, keeps its cards.
        if (inflightRef.current[targetThreadId] !== inflight) return;
        if (!inflight.toolMessageId) {
          inflight.toolMessageId = randomId("tool");
        }
        const toolMessageId = inflight.toolMessageId;

        upsertMessageById(targetThreadId, toolMessageId, (existing) => {
          const base =
            existing ||
            createMessage({
              id: toolMessageId,
              threadId: targetThreadId,
              role: "tool",
              content: [],
            });
          return {
            ...base,
            role: "tool",
            content: toolPayloadToContent(payloadValue),
          };
        });
      };

      const finalizeAndReadAssistant = (stage: GenerationStage) => {
        if (stage === GenerationStage.IDLE && !controller.signal.aborted && !replyFailed && (replyText.trim() || hasToolReply)) {
          configRef.current.onFeedback?.("reply");
        }
        if (inflightRef.current[targetThreadId] === inflight) setThreadStage(targetThreadId, stage, "");
        const finalMessage = threadMapRef.current[targetThreadId]?.messages.find(
          (msg) => msg.id === assistantMessageId
        );
        return (
          finalMessage ||
          createMessage({
            id: assistantMessageId,
            threadId: targetThreadId,
            role: "assistant",
            content: [],
          })
        );
      };

      try {
        const streamDisabled =
          typeof window !== "undefined" && window.sessionStorage
            ? window.sessionStorage.getItem(streamDisabledKey()) === "1"
            : false;

        let streamHandled = false;
        let fullText = "";
        let toolName: string | null = null;
        let toolPayload: unknown = null;
        // A frame only the inference API sends (conversation_id, thinking,
        // [DONE]...): the question reached the backend and is stored there.
        let streamReachedBackend = false;
        // The stream ended the turn on purpose (team took the chat over).
        let streamSettled = false;
        // The backend's [DONE]: every stream it sends ends with it (or with an
        // error frame or a chat_status). A body that stops before it was cut.
        let streamDone = false;

        const canStream =
          !streamDisabled &&
          Boolean(configRef.current.streamUrl) &&
          typeof window !== "undefined" &&
          typeof window.ReadableStream !== "undefined";

        // One new session per send after a 403 (stream or /chat): a page cached before
        // 0.2.7, a cookie the browser dropped, a signature that expired while the tab slept.
        let sessionRenewed = false;
        const renewSessionAfter403 = async (status: number): Promise<boolean> => {
          if (status !== 403 || sessionRenewed || controller.signal.aborted) return false;
          sessionRenewed = true;
          return withSession(true);
        };
        // visitor_unknown: this browser's visitor was deleted on the server. Its
        // threads go, a new visitor is made (or the visitor-info form asks), and
        // the same question is sent again, once per send.
        let visitorRecovered = false;
        const visitorUnknown: { text: string | null } = { text: null };
        const recoverVisitor = async (): Promise<boolean> => {
          const recover = configRef.current.recoverVisitor;
          if (visitorRecovered || !recover || controller.signal.aborted) return false;
          visitorRecovered = true;
          forgetAllConversations();
          configRef.current = { ...configRef.current, visitorToken: null };
          let permission: SendPermission;
          try {
            permission = await recover();
          } catch {
            return false;
          }
          if (!permission.allowed || !permission.visitorToken || controller.signal.aborted) return false;
          configRef.current = withPermission(configRef.current, permission);
          payload.visitor_token = permission.visitorToken;
          delete payload.conversation_id;
          return true;
        };
        if (!configRef.current.chatSig) await withSession();

        if (canStream) {
          try {
            let solvedPowHeader = "";
            for (let attempt = 0; attempt < 2; attempt += 1) {
              let capturedChallenge: PowChallenge | null = null;
              const streamRes = await fetch(configRef.current.streamUrl, {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Accept: "text/event-stream",
                  ...authHeaders(configRef.current),
                  ...(solvedPowHeader ? { "X-AlphaRecall-PoW": solvedPowHeader } : {}),
                },
                body: JSON.stringify(payload),
                signal: controller.signal,
              });

              if (await renewSessionAfter403(streamRes.status)) {
                // The same attempt again, with the new session.
                attempt -= 1;
                continue;
              }

              if (streamRes.ok && streamRes.body) {
                streamHandled = true;
                streamReachedBackend = false;
                streamDone = false;
                await consumeSSE(streamRes.body, (rawData) => {
                  if (controller.signal.aborted) return true;
                  if (!rawData) return false;
                  if (rawData === "[DONE]") {
                    streamReachedBackend = true;
                    streamDone = true;
                    return true;
                  }

                  try {
                    const parsed = JSON.parse(rawData);
                    if (parsed && typeof parsed === "object" && parsed.code !== "pow_required") {
                      streamReachedBackend = true;
                    }

                    if (parsed?.event === "conversation_id") {
                      const nextConversationId = normalizeConversationId(parsed?.conversation_id);
                      if (nextConversationId) {
                        setConversationForThread(targetThreadId, nextConversationId);
                      }
                      return false;
                    }

                    if (parsed?.event === "chat_status") {
                      streamSettled = true;
                      cancelPendingText();
                      fullText = "";
                      replyText = "";
                      hasToolReply = false;
                      configRef.current.setFollowups([]);
                      updateThread(targetThreadId, (thread) => ({
                        ...thread,
                        metadata: { ...thread.metadata, chat_status: parsed.status },
                        messages: thread.messages.filter((item) => item.id !== assistantMessageId && item.id !== inflight.toolMessageId),
                      }));
                      return true;
                    }

                    if (parsed?.event === "followups") {
                      configRef.current.setFollowups(filterStringArray(parsed?.items));
                      return false;
                    }

                    if (parsed?.event === "sources") {
                      setAssistantSources(parsed?.items);
                      return false;
                    }

                    if (parsed?.event === "message") {
                      setAssistantMessageId(parsed?.message_id);
                      return false;
                    }

                    if (parsed?.event === "tool_start") {
                      toolName = String(parsed?.tool || toolName || DEFAULT_TOOL_NAME);
                      const toolNames = Array.isArray(parsed?.tools)
                        ? parsed.tools.map(String).filter(Boolean)
                        : [toolName];
                      setThreadStage(
                        targetThreadId,
                        GenerationStage.STREAMING_RESPONSE,
                        streamStatusLabel(parsed?.label) || toolStatusMessage(toolNames),
                        toolName
                      );
                      setAssistantToolCall(toolName, "loading");
                      return false;
                    }

                    if (parsed?.event === "thinking") {
                      // A labelled line may name the icon it keeps (the search, the kind of request, the tool
                      // that just ran); without a label it is the plain thinking line, with the brain.
                      const thinkingLabel = streamStatusLabel(parsed?.label);
                      setThreadStage(
                        targetThreadId,
                        GenerationStage.STREAMING_RESPONSE,
                        thinkingLabel || getChatStrings().thinking,
                        thinkingLabel && typeof parsed?.tool === "string" ? parsed.tool : ""
                      );
                      return false;
                    }

                    if (parsed?.event === "components") {
                      toolName = String(parsed?.tool || toolName || DEFAULT_TOOL_NAME);
                      // Accumulate components across multiple tool rounds
                      const prevComponents = Array.isArray((toolPayload as Record<string, unknown>)?.components)
                        ? (toolPayload as Record<string, unknown>).components as unknown[]
                        : [];
                      const newComponents = Array.isArray(parsed?.components) ? parsed.components : [];
                      toolPayload = {
                        tool_output: parsed?.tool_output ?? (toolPayload as Record<string, unknown>)?.tool_output ?? null,
                        components: [...prevComponents, ...newComponents],
                      };
                      setAssistantToolCall(toolName, "complete");
                      upsertToolMessage(toolPayload);
                      return false;
                    }

                    if (parsed?.event === "tool_output") {
                      toolName = String(parsed?.tool || toolName || DEFAULT_TOOL_NAME);
                      toolPayload = {
                        tool_output: parsed?.tool_output ?? (toolPayload as Record<string, unknown>)?.tool_output ?? null,
                        components: (toolPayload as Record<string, unknown>)?.components ?? null,
                      };
                      setAssistantToolCall(toolName, "complete");
                      upsertToolMessage(toolPayload);
                      return false;
                    }

                    if (parsed?.code === "pow_required") {
                      const challenge = parsePowChallenge(parsed);
                      if (challenge) {
                        capturedChallenge = challenge;
                        return true;
                      }
                    }

                    if (parsed?.code === VISITOR_UNKNOWN && !visitorRecovered) {
                      // Shown only if no new visitor can be had (below).
                      visitorUnknown.text = typeof parsed.error === "string" ? parsed.error : "";
                      return true;
                    }

                    if (typeof parsed?.error === "string") {
                      replyFailed = true;
                      // The PHP proxy sends a `code` with a message already
                      // written for the visitor (plan gate, rate limit, outage):
                      // show it plain. Uncoded errors keep the "Errore:" prefix.
                      const errMsg = typeof parsed?.code === "string"
                        ? parsed.error
                        : `${getChatStrings().errorPrefix} ${parsed.error}`;
                      fullText += errMsg;
                      setAssistantText(fullText);
                      return false;
                    }

                    if (typeof parsed?.delta === "string") {
                      fullText += parsed.delta;
                      const trimmed = fullText.trimStart();
                      // Suppress tool call JSON: if text starts with { buffer it
                      // until we know it's not a tool call (>400 chars without "tool")
                      if (trimmed.startsWith("{")) {
                        if (trimmed.includes('"tool"')) {
                          return false; // Confirmed tool call, never show
                        }
                        if (trimmed.length < 400) {
                          return false; // Still buffering, might be tool JSON
                        }
                      }
                      // Suppress embedded tool JSON mid-text
                      const toolJsonIdx = fullText.indexOf('{"tool"');
                      if (toolJsonIdx >= 0) {
                        const cleanText = fullText.substring(0, toolJsonIdx).trim();
                        if (cleanText) streamAssistantText(cleanText);
                        return false;
                      }
                      streamAssistantText(fullText);
                      return false;
                    }
                  } catch {
                    // Ignore non-JSON SSE data (keepalives, malformed events)
                    if (import.meta.env.DEV) console.warn("SSE parse error:", rawData);
                  }

                  return false;
                });
                // The stream is over: what is still waiting for a frame applies now.
                flushAssistantText();

                if (visitorUnknown.text !== null) {
                  const refusal = visitorUnknown.text;
                  visitorUnknown.text = null;
                  if (await recoverVisitor()) {
                    // The same attempt again, as the new visitor.
                    streamHandled = false;
                    attempt -= 1;
                    continue;
                  }
                  replyFailed = true;
                  setAssistantText(refusal);
                  break;
                }

                if (capturedChallenge) {
                  if (attempt === 0) {
                    setThreadStage(
                      targetThreadId,
                      GenerationStage.STREAMING_RESPONSE,
                      getChatStrings().securityCheck
                    );
                    try {
                      const nonce = await solveProofOfWork(capturedChallenge, { signal: controller.signal });
                      solvedPowHeader = powHeader(capturedChallenge, nonce);
                      streamHandled = false;
                      continue;
                    } catch (error) {
                      // A visitor who stops the turn while the proof is being
                      // computed gets the normal abort path, not a failure text.
                      if (isAbortError(error)) {
                        throw error;
                      }
                      replyFailed = true;
                  setAssistantText(getChatStrings().securityCheckFailed);
                      streamHandled = true;
                      break;
                    }
                  }
                  replyFailed = true;
                  setAssistantText(getChatStrings().securityCheckFailed);
                  streamHandled = true;
                  break;
                }

                if (fullText) setAssistantText(fullText);
              } else {
                // The proxy refused this one request (too long, a bad
                // attachment, an expired session) with an SSE error frame:
                // show its message. /chat would refuse the same payload and
                // the stream still works for the next turn.
                const refusal = STREAM_REFUSAL_STATUSES.has(streamRes.status)
                  ? streamErrorText(await streamRes.text().catch(() => ""))
                  : "";
                if (refusal) {
                  replyFailed = true;
                  streamHandled = true;
                  setAssistantText(refusal);
                } else if (
                  // A 4xx means this site cannot stream (a missing route, a WAF
                  // rule): /chat from now on. A 5xx, 408 or 429 is a deploy, a
                  // PHP-FPM restart or a busy moment: this turn goes through
                  // /chat, the next one tries the stream again.
                  streamRes.status >= 400 &&
                  streamRes.status < 500 &&
                  streamRes.status !== 408 &&
                  streamRes.status !== 429 &&
                  typeof window !== "undefined" &&
                  window.sessionStorage
                ) {
                  window.sessionStorage.setItem(streamDisabledKey(), "1");
                }
              }
              break;
            }
          } catch (error) {
            if (isAbortError(error)) {
              throw error;
            }
            // A body that broke mid-answer: what streamed is the reply so far
            // (the checks below tell a cut answer from no answer by it).
            flushAssistantText();
            // Continue to non-stream fallback
          }

          // A 200 that carried no answer: an empty body, or WordPress's own
          // "0" / "-1" (the AJAX action is missing or a security or cache
          // plugin filtered it), or a stream cut before any token or final
          // event. Nothing on screen would tell the visitor the question went
          // unanswered.
          if (
            streamHandled &&
            !streamSettled &&
            !replyFailed &&
            !hasToolReply &&
            !replyText.trim() &&
            !controller.signal.aborted &&
            !inflight.stoppedByHandoff
          ) {
            // The backend has the question stored once it sent a frame; asking
            // /chat again would store it twice, so the visitor gets Riprova.
            if (streamReachedBackend) throw new Error(NO_REPLY_ERROR);
            // Nothing from the backend at all: the proxy never relayed the
            // stream. Use /chat, as for a 5xx, and skip the stream this session.
            streamHandled = false;
            if (typeof window !== "undefined" && window.sessionStorage) {
              window.sessionStorage.setItem(streamDisabledKey(), "1");
            }
          } else if (
            streamHandled &&
            streamReachedBackend &&
            !streamDone &&
            !streamSettled &&
            !replyFailed &&
            !controller.signal.aborted &&
            !inflight.stoppedByHandoff
          ) {
            // The answer had started and the body stopped before [DONE]: the
            // phone lost signal, a proxy or CDN reset the connection, PHP hit
            // its time limit. The half sentence stays with the failed-reply
            // alert and Riprova (a price or opening hours cut mid-sentence must
            // not read as the answer); no resend, the backend has the question.
            throw new Error(STREAM_CUT_ERROR);
          }
        }

        if (!streamHandled) {
          if (inflight.stoppedByHandoff) return finalizeAndReadAssistant(GenerationStage.IDLE);
          const sendFallback = () => fetchWithProofOfWork(restEndpoint(configRef.current.restBase, pageLanguagePath("/chat", configRef.current.streamUrl)), {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...authHeaders(configRef.current),
            },
            body: JSON.stringify(payload),
            signal: controller.signal,
          }, {
            onChallenge: () => setThreadStage(
              targetThreadId,
              GenerationStage.STREAMING_RESPONSE,
              getChatStrings().securityCheck
            ),
          });
          let fallbackRes = await sendFallback();
          if (await isVisitorUnknown(fallbackRes)) {
            // The visitor was deleted, not the session lost: a new visitor, once.
            if (await recoverVisitor()) fallbackRes = await sendFallback();
          } else if (await renewSessionAfter403(fallbackRes.status)) {
            fallbackRes = await sendFallback();
          }

          if (!fallbackRes.ok) {
            if (fallbackRes.status === 428) {
              throw new Error(getChatStrings().securityCheckFailed);
            }
            // Sending too fast is a short wait, not a lost connection. A 429
            // for the plan's message quota reads as a failed reply.
            if (fallbackRes.status === 429) {
              const limit = await fallbackRes.json().catch(() => null);
              throw new Error(limit?.code === "quota_exceeded" ? "Chat reply failed (429)" : getChatStrings().rateLimitError);
            }
            // A 5xx (often an HTML page from a proxy in front of the site)
            // reached the server but got no answer: say so, not "connection lost".
            // A slow answer cut by the proxy (504) or a CDN (Cloudflare 524)
            // is the same failed reply, with Riprova.
            throw new Error(`${fallbackRes.status >= 500 ? "Chat reply failed" : "Chat request failed"} (${fallbackRes.status})`);
          }

          // A 200 that is not JSON (a cache or security page) is a missing
          // answer too, never a raw "Unexpected token <" for the visitor.
          const data = await fallbackRes.json().catch(() => {
            throw new Error("Chat reply failed (invalid response)");
          });
          if (inflight.stoppedByHandoff) return finalizeAndReadAssistant(GenerationStage.IDLE);
          const nextConversationId = normalizeConversationId(data?.conversation_id);
          if (nextConversationId) {
            setConversationForThread(targetThreadId, nextConversationId);
          }

          if (data?.handoff || data?.cancelled) {
            updateThread(targetThreadId, (thread) => ({
              ...thread, metadata: { ...thread.metadata, chat_status: data.status },
              messages: thread.messages.filter((item) => item.id !== assistantMessageId),
            }));
            return finalizeAndReadAssistant(GenerationStage.IDLE);
          }

          if (Array.isArray(data?.followups)) {
            configRef.current.setFollowups(filterStringArray(data.followups));
          }

          const messageText = String(data?.output || data?.message || "");
          const fallbackToolName = data?.tool ? String(data.tool) : null;
          // A 200 with no text, no tool and no hand-off (an empty body, "0")
          // is an unanswered question, not an empty bubble.
          if (!messageText.trim() && !fallbackToolName) throw new Error(NO_REPLY_ERROR);
          setAssistantText(messageText);
          setAssistantSources(data?.sources);
          setAssistantMessageId(data?.message_id);

          if (fallbackToolName) {
            const fallbackToolPayload = {
              tool_output: data?.tool_output ?? null,
              components: data?.components ?? null,
            };
            setAssistantToolCall(fallbackToolName, "complete");
            upsertToolMessage(fallbackToolPayload);
          }
        }

        return finalizeAndReadAssistant(GenerationStage.IDLE);
      } catch (error) {
        // A stop keeps only the text already on screen; a failure shows what arrived before it.
        if (controller.signal.aborted) cancelPendingText();
        else flushAssistantText();
        if (inflight.stoppedByHandoff) return finalizeAndReadAssistant(GenerationStage.IDLE);
        if (isAbortError(error) || controller.signal.aborted) {
          // "Ricomincia" dropped this turn with its thread (inflightRef was
          // emptied): a write here would rebuild the old thread in threadMap,
          // holding an empty stopped answer. Stop keeps its inflight until finally.
          if (inflightRef.current[targetThreadId] !== inflight) return finalizeAndReadAssistant(GenerationStage.CANCELLED);
          upsertMessageById(targetThreadId, assistantMessageId, (existing) => ({
            ...(existing ||
              createMessage({
                id: assistantMessageId,
                threadId: targetThreadId,
                role: "assistant",
                content: [],
              })),
            isCancelled: true,
          }));
          return finalizeAndReadAssistant(GenerationStage.CANCELLED);
        }

        const errorMessage = error instanceof Error ? error.message : "Request failed";
        upsertMessageById(targetThreadId, assistantMessageId, (existing) => ({
          ...(existing ||
            createMessage({
              id: assistantMessageId,
              threadId: targetThreadId,
              role: "assistant",
              content: [],
            })),
          error: errorMessage,
        }));
        setThreadStage(targetThreadId, GenerationStage.ERROR, errorMessage);
        throw error;
      } finally {
        if (inflightRef.current[targetThreadId] === inflight) delete inflightRef.current[targetThreadId];
      }
    },
    [
      appendMessage,
      authHeaders,
      ensureThread,
      forgetAllConversations,
      setConversationForThread,
      setCurrentThreadId,
      setThreadStage,
      upsertMessageById,
      withSession,
    ]
  );

  React.useEffect(() => {
    const externalConversationId = normalizeConversationId(config.conversationId);
    if (!externalConversationId || !config.visitorToken) return;

    let targetThreadId = findThreadByConversationId(externalConversationId);
    if (!targetThreadId) {
      targetThreadId = threadIdForConversation(externalConversationId);
      conversationByThreadRef.current[targetThreadId] = externalConversationId;
      ensureThread(targetThreadId, externalConversationId);
    }

    if (targetThreadId !== currentThreadIdRef.current) {
      setCurrentThreadId(targetThreadId);
    }

    if (!loadedConversationIdsRef.current.has(externalConversationId)) {
      loadedConversationIdsRef.current.add(externalConversationId);
      void loadConversationHistory(targetThreadId, externalConversationId);
    }
  }, [
    config.conversationId,
    config.visitorToken,
    ensureThread,
    findThreadByConversationId,
    loadConversationHistory,
    setCurrentThreadId,
  ]);

  const currentThread =
    threadMap[currentThreadId] ||
    createThread(currentThreadId, conversationByThreadRef.current[currentThreadId] ?? null);

  // One RuntimeMessage per stored message (and the tool message its card reads): while one answer
  // streams, the others keep the same object, so the thread can skip re-rendering them.
  const runtimeMessageCache = React.useRef(
    new WeakMap<TamboThreadMessage, { tool: TamboThreadMessage | null; value: RuntimeMessage }>()
  );
  const runtimeMessages = React.useMemo<RuntimeMessage[]>(() => {
    const items: RuntimeMessage[] = [];
    const messages = currentThread.messages || [];
    const cache = runtimeMessageCache.current;
    // The team is handling the conversation: the assistant is paused, so the empty answer a turn
    // reserves for it (the row that would read "Sto pensando...") is not shown while the message travels.
    const assistantPaused = HUMAN_STATUSES.includes(String(currentThread.metadata?.chat_status || ""));

    for (let i = 0; i < messages.length; i += 1) {
      const message = messages[i];
      if (message.role !== "user" && message.role !== "assistant") {
        continue;
      }
      if (
        assistantPaused && message.role === "assistant" && !message.toolCallRequest && !message.renderedComponent
        && !(message.metadata as { human?: boolean } | undefined)?.human && !extractText(message).trim()
      ) {
        continue;
      }

      let toolSource: TamboThreadMessage | null = null;
      if (message.role === "assistant" && message.toolCallRequest) {
        for (let j = i + 1; j < messages.length; j += 1) {
          const next = messages[j];
          if (next.role === "tool") {
            toolSource = next;
            break;
          }
          if (next.role === "assistant" && next.toolCallRequest) {
            break;
          }
        }
      }
      const cached = cache.get(message);
      if (cached && cached.tool === toolSource) {
        items.push(cached.value);
        continue;
      }

      const runtimeMessage: RuntimeMessage = {
        id: message.id,
        role: message.role === "user" ? "user" : "assistant",
        text: extractText(message),
        createdAt: message.createdAt,
        renderedComponent: message.renderedComponent,
        metadata:
          message.metadata && typeof message.metadata === "object"
            ? (message.metadata as Record<string, unknown>)
            : undefined,
        ...((message as { isCancelled?: boolean }).isCancelled ? { cancelled: true } : {}),
      };

      if (message.role === "assistant" && message.toolCallRequest) {
        runtimeMessage.toolName = message.toolCallRequest.toolName || DEFAULT_TOOL_NAME;
        if (toolSource) runtimeMessage.toolResult = parseToolResultFromContent(toolSource.content);
      }

      cache.set(message, { tool: toolSource, value: runtimeMessage });
      items.push(runtimeMessage);
    }

    return items;
  }, [currentThread.messages, currentThread.metadata?.chat_status]);

  const isRunning = React.useMemo(() => {
    const stage = currentThread.generationStage;
    return isRunningStage(stage);
  }, [currentThread.generationStage]);

  const runtimeError = React.useMemo(() => {
    if (currentThread.generationStage === GenerationStage.ERROR && currentThread.statusMessage) {
      return currentThread.statusMessage;
    }
    // Only the newest turn can carry the alert: once a later question was sent
    // (a Riprova or a new message) or a later reply arrived, the failed turn
    // above it is history and must not keep offering Riprova.
    for (let i = currentThread.messages.length - 1; i >= 0; i -= 1) {
      const message = currentThread.messages[i];
      if (message.role === "assistant") return message.error || null;
      if (message.role === "user") return null;
    }
    return null;
  }, [currentThread.generationStage, currentThread.messages, currentThread.statusMessage]);

  const [unsent, setUnsent] = React.useState<(FailedSend & { threadId: string }) | null>(null);
  const failedSend = unsent && unsent.threadId === currentThread.id ? unsent : null;

  const sendMessage = React.useCallback(
    async (text: string, attachments?: ChatAttachment[]) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      // One turn at a time per thread: a second one would take the first one's place in inflightRef,
      // out of reach of Stop, and their cards would mix. A stopped turn no longer counts.
      const answering = () => {
        const turn = inflightRef.current[currentThreadIdRef.current];
        return !!turn && !turn.controller.signal.aborted;
      };
      if (answering()) return false;
      setUnsent(null);
      const permission = configRef.current.beforeSend
        ? await configRef.current.beforeSend(trimmed)
        : { allowed: true };
      if (!permission.allowed && permission.error) {
        setUnsent({ threadId: currentThreadIdRef.current, text: trimmed, attachments, error: permission.error });
      }
      // Asked again: two quick sends can wait for the same permission.
      if (!permission.allowed || answering()) return false;
      // A message moves the server's retention clock: move the browser's with it.
      touchWidgetActivity();
      if (permission.visitorToken || permission.chatSig || permission.chatTs) {
        // Registration and the first send happen within the same awaited user
        // action. Make fresh ownership and anti-abuse capabilities available
        // immediately instead of waiting for the next provider config render.
        configRef.current = withPermission(configRef.current, permission);
      }
      const request = sendThreadMessage(trimmed, {
        threadId: currentThreadIdRef.current,
        streamResponse: true,
        attachments,
      });
      // Acceptance and response completion are separate phases. The composer
      // clears as soon as the request starts while the runtime continues
      // streaming and exposes failures through its existing error state.
      void request.catch(() => undefined);
      return true;
    },
    [sendThreadMessage]
  );

  const cancelCurrent = React.useCallback(() => {
    void cancel(currentThreadIdRef.current);
  }, [cancel]);

  const clearConversation = React.useCallback(() => {
    // This chat may be waiting for a person: tell them nobody is there any more.
    const leaving = conversationByThreadRef.current[currentThreadIdRef.current];
    const left = threadMapRef.current[currentThreadIdRef.current];
    if (leaving && awaitsPerson(left?.metadata?.chat_status, lastAssistantTool(left?.messages))) {
      void sendVisitorPresence({
        restBase: configRef.current.restBase,
        headers: authHeaders(configRef.current),
        conversationId: leaving,
        state: "new_chat",
      });
    }
    Object.values(inflightRef.current).forEach((inflight) => {
      inflight.controller.abort();
      void cancelTurn({
        restBase: configRef.current.restBase,
        headers: authHeaders(configRef.current),
        turnId: inflight.turnId,
        shownChars: inflight.shownChars(),
      });
    });
    inflightRef.current = {};

    const threadId = randomId("thread");
    conversationByThreadRef.current = {
      [threadId]: null,
    };
    loadedConversationIdsRef.current.clear();

    setThreadMap({
      [threadId]: createThread(threadId, null),
    });
    setCurrentThreadId(threadId);
    configRef.current.setConversationId(null);
    configRef.current.setFollowups([]);
  }, [authHeaders, setCurrentThreadId, setThreadMap]);

  const appendHumanMessage = React.useCallback(
    (text: string, source?: { id?: number; created_at?: string; conversationId: number; attachments?: ChatAttachment[]; profile_name?: string }) => {
      const threadId = source ? findThreadByConversationId(source.conversationId) : currentThreadIdRef.current;
      if (!threadId) return;
      const trimmed = text.trim();
      if (!trimmed) return;
      const id = source?.id ? `human-${source.id}` : undefined;
      const incoming = createMessage({
        id, createdAt: source?.created_at, threadId, role: "assistant",
        content: textPart(trimmed), metadata: { human: true, ...operatorOf(source), attachments: source?.attachments || [] },
      });
      updateThread(threadId, (thread) => id && thread.messages.some(message => message.id === id)
        ? thread : { ...thread, messages: [...thread.messages, incoming] });
    },
    [updateThread, findThreadByConversationId]
  );

  const chatRuntimeValue = React.useMemo<ChatRuntimeContextValue>(
    () => ({
      messages: runtimeMessages,
      isRunning,
      statusMessage: HUMAN_STATUSES.includes(String(currentThread.metadata?.chat_status || "")) ? "" : currentThread.statusMessage || getChatStrings().thinking,
      statusTool: isRunning ? String((currentThread as { statusTool?: string }).statusTool || "") : "",
      humanHandling: HUMAN_STATUSES.includes(String(currentThread.metadata?.chat_status || "")),
      chatStatus: currentThread.metadata?.chat_status ? String(currentThread.metadata.chat_status) : null,
      handoffContact: currentThread.metadata?.handoff_contact ? String(currentThread.metadata.handoff_contact) : null,
      awaitingPerson: awaitsPerson(currentThread.metadata?.chat_status, lastAssistantTool(currentThread.messages)),
      humanJoined: runtimeMessages.some((message) => message.metadata?.human === true),
      setConversationStatus,
      error: runtimeError,
      failedSend,
      sendMessage,
      attachmentClient,
      conversationKey: currentThread.id,
      cancel: cancelCurrent,
      clearConversation,
      appendHumanMessage,
      forgetConversation,
      forgetVisitor,
    }),
    [appendHumanMessage, attachmentClient, cancelCurrent, forgetConversation, forgetVisitor, clearConversation, currentThread.id, currentThread.statusMessage, (currentThread as { statusTool?: string }).statusTool, currentThread.metadata?.chat_status, currentThread.metadata?.handoff_contact, currentThread.messages, failedSend, isRunning, runtimeError, runtimeMessages, sendMessage, setConversationStatus]
  );

  const threads = React.useMemo(() => {
    const items = Object.values(threadMap).sort((a, b) => {
      const left = a.updatedAt || a.createdAt;
      const right = b.updatedAt || b.createdAt;
      return left > right ? -1 : left < right ? 1 : 0;
    });
    return {
      items,
      total: items.length,
      count: items.length,
    };
  }, [threadMap]);

  return (
    <ChatRuntimeContext.Provider value={chatRuntimeValue}>
      <TamboStubProvider
        thread={currentThread}
        threads={threads}
        switchCurrentThread={switchCurrentThread}
        startNewThread={startNewThread}
        updateThreadName={updateThreadName}
        generateThreadName={generateThreadName}
        addThreadMessage={addThreadMessage}
        updateThreadMessage={updateThreadMessage}
        sendThreadMessage={sendThreadMessage}
        cancel={cancel}
        streaming
      >
        <TamboThreadInputProvider>{children}</TamboThreadInputProvider>
      </TamboStubProvider>
    </ChatRuntimeContext.Provider>
  );
}
