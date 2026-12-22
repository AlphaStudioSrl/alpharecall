"use client";

import type { messageVariants } from "@/components/tambo/message";
import { composerPlaceholder, launcherStyleOf } from "@/lib/launcher-style";
import {
  Message,
  MessageContent,
  MessageRenderedComponentArea,
} from "@/components/tambo/message";
import { ThreadContainer } from "@/components/tambo/thread-container";
import {
  buildGenerativeToolComponent,
  extractToolNarrative,
} from "@/components/tambo/tool-generative-renderer";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { useFollowups } from "@/followups";
import { cn } from "@/lib/utils";
import { useChatRuntime, type RuntimeMessage } from "@/runtime";
import { NO_REPLY_ERROR } from "@/lib/reply-errors";
import type { ChatThreadMessage } from "@/lib/chat-thread-types";
import type { VariantProps } from "class-variance-authority";
import { ArrowDown, Check, Copy, RefreshCw, RotateCcw } from "lucide-react";
import {
  AssistantAvatar,
  ChatComposer,
  ChatFollowups,
  ChatIdentity,
  ChatSources,
  ChatSuggestions,
  ChatWelcome,
  ChatWorking,
} from "@/components/chat/presentation";
import { MessageAttachments, useAttachmentDraft } from "@/components/chat/attachments";
import { avatarImageUrl, WidgetThemeContext } from "@/lib/widget-images";
import { attachmentExpiry, type AttachmentClient, type ChatAttachment } from "@/lib/chat-attachments";
import { spokenText } from "@/lib/spoken-text";
import * as React from "react";
import { getChatStrings } from "@/strings";
import { widgetCopy } from "@/lib/widget-copy";
import { caseLinkNotice, clearCaseLinkNotice, subscribeCaseLinkNotice } from "@/lib/case-link";
import { cardCopy } from "@/lib/card-copy";
import { MAX_STARTER_QUESTIONS } from "@/lib/starter-questions";
import { headerIdentity } from "@/lib/header-identity";
import { CHAT_MESSAGE_MAX, welcomeLines } from "@/lib/widget-limits";
import { ToolSlotBoundary } from "@/components/chat/tool-slot";
import { MessageRating, ratedMessageId, type MessageRatingValue } from "@/components/generative-ui/message-rating";
import { CsatCard } from "@/components/generative-ui/csat-card";
import { useVisitorCsat } from "@/lib/csat";

export interface MessageThreadFullProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: VariantProps<typeof messageVariants>["variant"];
}

const toTamboMessage = (
  message: RuntimeMessage,
  renderedComponent?: React.ReactNode,
): ChatThreadMessage => {
  return {
    id: message.id,
    role: message.role,
    content: message.text ? [{ type: "text", text: message.text }] : [],
    ...(renderedComponent || message.renderedComponent
      ? { renderedComponent: renderedComponent || message.renderedComponent }
      : {}),
    threadId: "alpharecall-local-thread",
    createdAt: message.createdAt || new Date().toISOString(),
    componentState: {},
    ...(message.cancelled ? { isCancelled: true } : {}),
  } as ChatThreadMessage;
};

const findPreviousUserMessage = (messages: RuntimeMessage[], assistantIndex: number) => {
  for (let i = assistantIndex - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role !== "user") continue;
    if (message.text?.trim()) return message;
  }
  return null;
};

/** The files a message sent again takes along; one past its date is gone and would refuse the whole send. */
const resendableFiles = (message: RuntimeMessage): ChatAttachment[] => {
  const files = message.metadata?.attachments;
  return Array.isArray(files) ? (files as ChatAttachment[]).filter((file) => !attachmentExpiry(file.expires_at)?.expired) : [];
};

const widgetConfig = () => (typeof window !== "undefined" && (window as any).AlphaRecallChat?.config) || {};

const getStarterQuestions = (): string[] => {
  const config = widgetConfig();
  const configured = Array.isArray(config.starterQuestions)
    ? config.starterQuestions.filter((q: unknown): q is string => typeof q === "string" && q.trim() !== "")
    : [];
  if (configured.length > 0) return configured.slice(0, MAX_STARTER_QUESTIONS);
  const helpdesk = Array.isArray(config.helpdeskEntries) ? config.helpdeskEntries : [];
  const fromHelpdesk = helpdesk
    .map((entry: any) => (typeof entry?.question === "string" ? entry.question.trim() : ""))
    .filter((q: string) => q !== "")
    .slice(0, MAX_STARTER_QUESTIONS);
  if (fromHelpdesk.length > 0) return fromHelpdesk;
  return getChatStrings().starterQuestions.slice(0, MAX_STARTER_QUESTIONS);
};

const safeHttpUrl = (value: unknown): string | null => {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = new URL(value, window.location.origin);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
};

/** The assistant's own name (persona), used by the welcome and status lines. */
export const assistantName = (config: any = widgetConfig()) =>
  String(config.chatbotName || "").trim();

export const assistantImage = (config: any = widgetConfig(), theme?: string) =>
  safeHttpUrl(avatarImageUrl(config, theme));

const StarterChips = ({ onPick, disabled }: { onPick: (q: string) => void; disabled: boolean }) => {
  const questions = React.useMemo(getStarterQuestions, []);
  if (questions.length === 0) return null;
  return <ChatSuggestions questions={questions} onPick={onPick} disabled={disabled} />;
};

const ThreadWelcome = () => {
  const strings = getChatStrings();
  const config = widgetConfig();
  const theme = React.useContext(WidgetThemeContext);
  const name = assistantName(config);
  const displayName = name || config.headerTitle || strings.assistantFallbackName;
  const image = assistantImage(config, theme);
  const identity = headerIdentity({
    chatbotName: config.chatbotName,
    headerTitle: config.headerTitle,
    headerSubtitle: config.headerSubtitle,
    fallbackName: strings.assistantFallbackName,
    onlineStatus: strings.onlineStatus,
    personaStatus: strings.personaStatus,
  });
  return (
    <>
      {/* A new conversation opens on the contact, as in a messenger: who answers,
          large, while the header keeps only its buttons (see .ar-welcome-profile). */}
      <div className="ar-welcome-profile" aria-hidden="true">
        <AssistantAvatar name={displayName} imageUrl={image} size="lg" />
        <span className="ar-welcome-profile-name">{identity.name}</span>
        <span className="ar-welcome-profile-status">{identity.status}</span>
      </div>
      <ChatWelcome
        avatar={<AssistantAvatar name={displayName} imageUrl={image} size="sm" />}
        {...welcomeLines(config, name, strings)}
      />
    </>
  );
};

const timeOf = (iso: string | undefined) => {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
};

/** The language the dates are written in: the widget's, else the page's. */
const dateLocale = () => {
  const configured = typeof window !== "undefined" ? (window as any).AlphaRecallChat?.language : "";
  const value = String(configured || (typeof document !== "undefined" ? document.documentElement.lang : "") || "it");
  try { return Intl.DateTimeFormat.supportedLocalesOf(value).length ? value : "it"; } catch { return "it"; }
};

/** "10:20" for a bubble's tooltip (timestamps show on demand, not on every message). */
const clockLabel = (iso: string | undefined, locale: string) => {
  const at = timeOf(iso);
  return at ? at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : undefined;
};

/** "Oggi 10:20" or "lun 7 dic, 10:20": the one quiet time mark above the conversation. */
const dayLabel = (iso: string | undefined, locale: string, today: string) => {
  const at = timeOf(iso);
  if (!at) return null;
  const clock = at.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  if (at.toDateString() === new Date().toDateString()) return `${today} ${clock}`;
  return `${at.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })}, ${clock}`;
};

/** Messages by the assistant (not a person from the team) that group under one avatar. */
const isAiMessage = (message: RuntimeMessage | undefined) =>
  !!message && message.role === "assistant" && !message.metadata?.human && !message.metadata?.syntheticWelcome;

/** The name over a team reply. */
const operatorLabel = (message: RuntimeMessage) =>
  (typeof message.metadata?.operatorName === "string" && message.metadata.operatorName) || getChatStrings().humanReplyLabel;

/** An answer with nothing to draw (its turn failed before any text): only the avatar would show, alone on its row. */
const isEmptyAnswer = (message: RuntimeMessage) => {
  const files = message.metadata?.attachments;
  return isAiMessage(message) && !message.text?.trim() && !message.toolResult && !message.renderedComponent
    && !message.cancelled && !(Array.isArray(files) && files.length);
};

type SourceItem = { title: string; url: string | null };

/** Human names of what the answer was based on (never file paths). */
const messageSources = (message: RuntimeMessage): SourceItem[] => {
  const raw = message.metadata?.sources;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item: any): SourceItem | null => {
      const title = typeof item === "string" ? item : typeof item?.title === "string" ? item.title : "";
      if (!title.trim()) return null;
      return { title: title.trim(), url: safeHttpUrl(item?.url) };
    })
    .filter((item): item is SourceItem => !!item)
    .slice(0, 8);
};

const NETWORK_ERROR = /^(Chat request failed|Failed to fetch|NetworkError|Load failed|Request failed)/i;
/** The server took the message but sent no answer (5xx, or a body that is not JSON). */
const REPLY_ERROR = /^Chat reply failed/i;

/** Plain JSON equality: the runtime parses tool results and copies metadata again on every update. */
const sameValue = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b) || React.isValidElement(a) || React.isValidElement(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every((key) => Object.prototype.hasOwnProperty.call(right, key) && sameValue(left[key], right[key]));
};

const sameMessage = (a: RuntimeMessage, b: RuntimeMessage) =>
  a.id === b.id && a.role === b.role && a.text === b.text && a.createdAt === b.createdAt
  && a.renderedComponent === b.renderedComponent && a.toolName === b.toolName && !!a.cancelled === !!b.cancelled
  && sameValue(a.metadata, b.metadata) && sameValue(a.toolResult, b.toolResult);

/**
 * The runtime hands over new message objects on every streamed token. An unchanged message keeps
 * its previous object here, so its memoized turn (and the cards in it) is not drawn again.
 */
function useStableMessages(messages: RuntimeMessage[]) {
  const cache = React.useRef(new Map<string, RuntimeMessage>());
  return React.useMemo(() => {
    const next = new Map<string, RuntimeMessage>();
    const stable = messages.map((message) => {
      const previous = cache.current.get(message.id);
      const kept = previous && sameMessage(previous, message) ? previous : message;
      next.set(message.id, kept);
      return kept;
    });
    cache.current = next;
    return stable;
  }, [messages]);
}

/** Copy an answer; the tick shows for a moment on this answer only. */
function CopyAnswerButton({ text }: { text: string }) {
  const strings = getChatStrings();
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);
  const label = copied ? strings.copiedLabel : strings.copyMessage;
  return (
    <button
      type="button"
      className="ar-chat-action-icon"
      aria-label={label}
      title={label}
      onClick={async () => {
        if (!text) return;
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setCopied(false), 1400);
        } catch {
          // ignore clipboard errors
        }
      }}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </button>
  );
}

type ThreadTurnProps = {
  message: RuntimeMessage;
  sameSender: boolean;
  entering: boolean;
  /** This is the answer being written now. */
  streaming: boolean;
  running: boolean;
  /** What the assistant is doing; empty for a turn that cannot show it. */
  statusMessage: string;
  statusTool?: string;
  isLatest: boolean;
  stale: boolean;
  name: string;
  avatarUrl: string | null;
  locale: string;
  attachmentClient?: AttachmentClient;
  onSend: (text: string) => void;
  onRetry: (messageId: string) => void;
};

/**
 * One message of the thread. Memoized with stable props: typing in the composer or a token of the
 * newest answer does not draw the older turns (and their maps, tables and forms) again.
 */
const ThreadTurn = React.memo(function ThreadTurn({
  message, sameSender, entering, streaming, running, statusMessage, statusTool, isLatest, stale,
  name, avatarUrl, locale, attachmentClient, onSend, onRetry,
}: ThreadTurnProps) {
  const strings = getChatStrings();
  const copy = widgetCopy();
  const isAssistant = message.role === "assistant";
  const toolName = message.toolName || "tool";
  const generatedComponent = React.useMemo(
    () => isAssistant && message.toolResult && !message.renderedComponent
      ? buildGenerativeToolComponent({
          toolName,
          result: message.toolResult,
          onSendMessage: onSend,
          // Booking and flow sheets open by themselves only for the newest answer.
          isLatest,
          messageId: message.id,
          stale,
          // A chart draws its bars in only when its answer arrives now, not from the history.
          animate: isLatest && entering,
        })
      : null,
    [isAssistant, message.toolResult, message.renderedComponent, message.id, toolName, onSend, isLatest, stale, entering],
  );
  const toolNarrative = React.useMemo(
    () => isAssistant && !message.text?.trim() && message.toolResult
      ? extractToolNarrative(message.toolResult, toolName)
      : "",
    [isAssistant, message.text, message.toolResult, toolName],
  );
  // Don't pass generatedComponent to tambo — we render it ourselves inline
  const tamboMessage = React.useMemo(() => toTamboMessage(message), [message]);
  const sentAt = clockLabel(message.createdAt, locale);

  if (!isAssistant) {
    return (
      <Message
        role="user"
        message={tamboMessage}
        className={cn("ar-turn ar-turn--user", entering && "ar-message-enter")}
        data-group={sameSender ? "next" : "start"}
      >
        <div className="ar-turn-user-body">
          <MessageAttachments files={message.metadata?.attachments as ChatAttachment[]} client={attachmentClient} />
          <MessageContent className="ar-bubble-user" markdown title={sentAt} />
        </div>
      </Message>
    );
  }

  if (message.metadata?.human) {
    return (
      <Message
        role="assistant"
        message={tamboMessage}
        className={cn("ar-turn ar-turn--human", entering && "ar-message-enter")}
      >
        <ChatIdentity human name={operatorLabel(message)} />
        <div className="ar-bubble-human">
          <MessageAttachments files={message.metadata?.attachments as ChatAttachment[]} client={attachmentClient} />
          {message.text?.trim() ? <MessageContent className="ar-answer-text" markdown /> : null}
        </div>
      </Message>
    );
  }

  const sources = messageSources(message);
  const hasText = !!message.text?.trim();
  const hasActions = hasText || !!toolNarrative;
  return (
    <Message
      role="assistant"
      message={tamboMessage}
      isLoading={streaming}
      className={cn("ar-turn ar-turn--ai", entering && "ar-message-enter")}
      data-group={sameSender ? "next" : "start"}
    >
      <span className="ar-turn-avatar" aria-hidden="true">
        {sameSender ? null : <AssistantAvatar name={name} imageUrl={avatarUrl} size="sm" />}
      </span>
      <div className="ar-answer">
        <MessageAttachments files={message.metadata?.attachments as ChatAttachment[]} client={attachmentClient} />
        {hasText ? (
          <MessageContent className="ar-answer-text" markdown title={sentAt} />
        ) : null}
        {!hasText && toolNarrative ? (
          <div className="ar-answer-text ar-answer-narrative">{toolNarrative}</div>
        ) : null}
        {running && !hasText && !toolNarrative ? (
          <ChatWorking tool={statusTool}>
            <Shimmer as="span" duration={1.6} className="ar-working-text">{statusMessage || strings.thinking}</Shimmer>
          </ChatWorking>
        ) : null}
        {/* Tool results sit in the thread as soft cards (see .ar-tool-slot) */}
        <ToolSlotBoundary tool={toolName}>
          {generatedComponent ? (
            <div className="ar-tool-slot" data-tool={toolName}>{generatedComponent}</div>
          ) : (
            <MessageRenderedComponentArea className="ar-tool-slot" />
          )}
        </ToolSlotBoundary>
        {/* A stopped answer with no text (an action ran, its card came
            back on reload): the mark normally sits after the text. */}
        {message.cancelled && !hasText ? (
          <span className="ar-cancelled">{copy.cancelled}</span>
        ) : null}

        {/* While the answer is written its action row keeps its height, empty: when the stream
            ends the buttons appear in place instead of pushing the thread down. */}
        {streaming && hasActions ? (
          <div className="ar-msg-actions" aria-hidden="true" data-reserved="" style={{ visibility: "hidden" }}>
            <span className="ar-chat-action-icon" />
          </div>
        ) : null}
        {!streaming && hasActions ? (
          <div className="ar-msg-actions">
            <CopyAnswerButton text={message.text?.trim() || toolNarrative.trim()} />
            <button
              type="button"
              className="ar-chat-action-icon"
              aria-label={strings.retryMessage}
              title={strings.retryMessage}
              disabled={running}
              onClick={() => onRetry(message.id)}
            >
              <RotateCcw aria-hidden="true" />
            </button>
            <MessageRating
              messageId={ratedMessageId(message.metadata as Record<string, unknown> | undefined, message.id)}
              initial={(message.metadata?.rating === "up" || message.metadata?.rating === "down" ? message.metadata.rating : null) as MessageRatingValue}
            />
            <ChatSources items={sources} countLabel={copy.sourcesCount(sources.length)} title={copy.sourcesTitle}
              documentLabel={copy.documentSource} newTabLabel={copy.opensNewTab} closeLabel={cardCopy().close} />
          </div>
        ) : null}
      </div>
    </Message>
  );
});

/**
 * What a screen reader hears of the replies that arrived since the visitor's last message: each once, when it
 * is finished (never token by token), and nothing of a conversation loaded from the history.
 */
function ReplyAnnouncer({ messages, running, since }: { messages: RuntimeMessage[]; running: boolean; since: number }) {
  const lines = React.useMemo(() => {
    let start = messages.length;
    while (start > 0 && messages[start - 1].role !== "user") start -= 1;
    return messages.slice(start).flatMap((message) => {
      const human = !!message.metadata?.human;
      if (message.metadata?.syntheticWelcome || message.cancelled || (running && !human)) return [];
      if (!message.createdAt || !(Date.parse(message.createdAt) >= since)) return [];
      const text = spokenText(message.text?.trim()
        || (message.toolResult ? extractToolNarrative(message.toolResult, message.toolName || "tool") : ""));
      return text ? [human ? `${operatorLabel(message)}: ${text}` : text] : [];
    });
  }, [messages, running, since]);
  return (
    <div className="ar-sr-only" aria-live="polite" data-testid="reply-announcer">
      {/* By position: the same reply read again from the server under another id is not said twice. */}
      {lines.map((line, index) => <p key={index}>{line}</p>)}
    </div>
  );
}

type SendMessage = ReturnType<typeof useChatRuntime>["sendMessage"];

type ComposerAreaProps = {
  running: boolean;
  /** Whether the draft has text, told only when that changes (the follow-ups in the thread fade out). */
  onTypingChange: (typing: boolean) => void;
  errorText: string;
  /** A message that never left (no session): it is what Riprova sends, not the last one in the thread. */
  failedSend: ReturnType<typeof useChatRuntime>["failedSend"];
  /** The visitor's message Riprova sends again, with its files. */
  retryMessage: RuntimeMessage | null;
  away: boolean;
  onJump: () => void;
  onResend: (message: RuntimeMessage) => void;
  send: SendMessage;
  onCancel: () => void;
  attachmentClient?: AttachmentClient;
  conversationKey?: string;
  placeholder: string;
};

/**
 * Everything under the thread: jump button, alert and the composer. The draft lives here, so a
 * keystroke draws this area only; the thread hears only when the draft goes from empty to not.
 */
const ComposerArea = React.memo(function ComposerArea({
  running, onTypingChange, errorText, failedSend, retryMessage, away, onJump, onResend, send, onCancel,
  attachmentClient, conversationKey, placeholder,
}: ComposerAreaProps) {
  const strings = getChatStrings();
  const copy = widgetCopy();
  // A case e-mail's link that did not open its conversation: one sentence, until the visitor writes.
  const caseLinkProblem = React.useSyncExternalStore(subscribeCaseLinkNotice, caseLinkNotice, () => null);
  const attachments = useAttachmentDraft(attachmentClient, conversationKey);
  const [draft, setDraft] = React.useState("");
  const [preparing, setPreparing] = React.useState(false);
  const submitting = React.useRef(false);

  const outgoing = draft.trim() || (attachments.ready.length ? attachments.labels.defaultMessage : "");
  const submit = async () => {
    const text = outgoing;
    if (!text || running || attachments.blocked || submitting.current) return;
    submitting.current = true; setPreparing(true);
    try {
      const sent = attachments.ready.length ? await send(text, attachments.ready) : await send(text);
      if (sent) { setDraft(""); attachments.clearSent(); }
    } finally { submitting.current = false; setPreparing(false); }
  };

  const retryLast = () => {
    if (!failedSend) { if (retryMessage) onResend(retryMessage); return; }
    // Still in the box: sent from there, so it leaves the box. A starter or a FAQ question was never in it.
    if (outgoing === failedSend.text) void submit();
    else void (failedSend.attachments ? send(failedSend.text, failedSend.attachments) : send(failedSend.text));
  };

  const typing = !!draft.trim();
  React.useLayoutEffect(() => { onTypingChange(typing); }, [typing, onTypingChange]);

  return (
    <div className="ar-composer-area">
      {away && (
        <button type="button" className="ar-jump-latest" onClick={onJump}><ArrowDown aria-hidden="true" />{strings.latestMessages}</button>
      )}
      {caseLinkProblem && (
        <div className="ar-alert ar-alert-note" role="status" data-testid="case-link-notice">
          <span className="ar-alert-text">{copy.caseLink[caseLinkProblem]}</span>
        </div>
      )}
      {errorText ? (
        <div className="ar-alert" role="alert">
          <RefreshCw aria-hidden="true" />
          <span className="ar-alert-text">{errorText}</span>
          {(failedSend || retryMessage) && !running ? (
            <button type="button" className="ar-alert-action" onClick={retryLast}>
              {strings.retryMessage}
            </button>
          ) : null}
        </div>
      ) : null}
      <ChatComposer value={draft} onChange={setDraft} onSubmit={() => { void submit(); }}
        attachments={attachmentClient ? attachments : undefined}
        sending={preparing}
        busy={running} onCancel={onCancel} placeholder={placeholder}
        inputLabel={strings.messageInput} sendLabel={strings.sendMessage} stopLabel={strings.stopGenerating}
        limit={{ max: CHAT_MESSAGE_MAX, truncated: copy.messageTruncated(CHAT_MESSAGE_MAX) }}
        agentTool />
    </div>
  );
});

/** How long a scroll the thread started itself is not mistaken for the visitor scrolling. */
const AUTO_SCROLL_MS = { smooth: 700, auto: 150 } as const;

export const MessageThreadFull = React.forwardRef<HTMLDivElement, MessageThreadFullProps>(
  ({ className, ...props }, ref) => {
    const runtime = useChatRuntime();
    const { isRunning, statusMessage, statusTool, humanHandling, error, failedSend, sendMessage, cancel, attachmentClient, conversationKey } = runtime;
    const messages = useStableMessages(runtime.messages);
    const strings = getChatStrings();
    const config = widgetConfig();
    const [awayFromBottom, setAwayFromBottom] = React.useState(false);
    const [typing, setTyping] = React.useState(false);
    const { followups } = useFollowups();
    const csat = useVisitorCsat();
    const awayRef = React.useRef(false);
    // A scroll the thread started (to the bottom) is still moving: its scroll events are not the visitor's.
    const autoScrollRef = React.useRef(false);
    const autoScrollTimer = React.useRef<number | undefined>(undefined);
    const wasRunningRef = React.useRef(false);
    const mountedAt = React.useRef(Date.now());
    const viewportRef = React.useRef<HTMLDivElement>(null);
    const stackRef = React.useRef<HTMLDivElement>(null);
    const prevMessageCountRef = React.useRef(0);
    const hasHydratedRef = React.useRef(false);
    const name = assistantName(config) || config.headerTitle || strings.assistantFallbackName;
    const theme = React.useContext(WidgetThemeContext);
    const avatarUrl = assistantImage(config, theme);
    const locale = dateLocale();
    const firstMessage = messages.find((m) => !m.metadata?.syntheticWelcome);
    const startedAt = dayLabel(firstMessage?.createdAt, locale, widgetCopy().today);
    const onlyWelcome = messages.length === 0 || messages.every((m) => m.metadata?.syntheticWelcome);
    const onlyWelcomeRef = React.useRef(onlyWelcome);
    onlyWelcomeRef.current = onlyWelcome;

    // Stable callbacks for the memoized turns and composer: they read the newest values from refs.
    const sendRef = React.useRef(sendMessage);
    sendRef.current = sendMessage;
    const cancelRef = React.useRef(cancel);
    cancelRef.current = cancel;
    const messagesRef = React.useRef(messages);
    messagesRef.current = messages;
    const runningRef = React.useRef(isRunning);
    runningRef.current = isRunning;
    const send = React.useCallback<SendMessage>(
      (text, files) => { clearCaseLinkNotice(); return files ? sendRef.current(text, files) : sendRef.current(text); },
      [],
    );
    const sendText = React.useCallback((text: string) => { clearCaseLinkNotice(); void sendRef.current(text); }, []);
    const onCancel = React.useCallback(() => cancelRef.current(), []);
    const resend = React.useCallback((message: RuntimeMessage) => {
      const files = resendableFiles(message);
      void send(message.text.trim(), files.length ? files : undefined);
    }, [send]);
    const retry = React.useCallback((messageId: string) => {
      const list = messagesRef.current;
      const index = list.findIndex((m) => m.id === messageId);
      const previousUserMessage = index > 0 ? findPreviousUserMessage(list, index) : null;
      if (!previousUserMessage || runningRef.current) return;
      resend(previousUserMessage);
    }, [resend]);

    const lastAssistantId = React.useMemo(() => {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        const message = messages[i];
        if (message.role === "assistant" && !message.metadata?.human) {
          return message.id;
        }
      }
      return null;
    }, [messages]);

    const lastUserMessage = React.useMemo(() => findPreviousUserMessage(messages, messages.length), [messages]);

    const setAway = React.useCallback((away: boolean) => {
      if (awayRef.current === away) return;
      awayRef.current = away;
      setAwayFromBottom(away);
    }, []);

    const scrollToBottom = React.useCallback((behavior: ScrollBehavior) => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      autoScrollRef.current = true;
      window.clearTimeout(autoScrollTimer.current);
      autoScrollTimer.current = window.setTimeout(() => {
        autoScrollRef.current = false;
        const el = viewportRef.current;
        // Content that grew while the scroll ran (an image, a map) is caught up here.
        if (el && !awayRef.current && !onlyWelcomeRef.current && el.scrollHeight - el.scrollTop - el.clientHeight > 1) {
          el.scrollTop = el.scrollHeight;
        }
      }, behavior === "smooth" ? AUTO_SCROLL_MS.smooth : AUTO_SCROLL_MS.auto);
      viewport.scrollTo({ top: viewport.scrollHeight, behavior });
    }, []);

    React.useEffect(() => () => window.clearTimeout(autoScrollTimer.current), []);

    // A layout effect: it runs before the resize observer below, so a scroll it starts is known there.
    React.useLayoutEffect(() => {
      const viewport = viewportRef.current;
      if (!viewport) return;
      const prevCount = prevMessageCountRef.current;
      prevMessageCountRef.current = messages.length;
      const wasRunning = wasRunningRef.current;
      wasRunningRef.current = isRunning;
      // First time messages appear (history load): instant scroll, no animation
      // Subsequent messages (user typing / AI responding): smooth scroll
      const isHistoryLoad = prevCount === 0 && messages.length > 0 && !hasHydratedRef.current;
      if (isHistoryLoad) hasHydratedRef.current = true;
      // Only the welcome: open at its top, so a long one keeps the avatar and
      // the greeting in view instead of under the header (card caa2u6e305z0).
      if (messages.every((m) => m.metadata?.syntheticWelcome)) {
        viewport.scrollTo({ top: 0, behavior: "auto" });
        return;
      }
      if (awayRef.current && !isHistoryLoad && messages[messages.length - 1]?.role !== "user") return;
      setAway(false);
      // The end of a streamed answer follows instantly too: a smooth slide there reads as a jump.
      scrollToBottom(isRunning || wasRunning || isHistoryLoad || config.motionStyle === "none" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");
    }, [messages, isRunning]);

    // Cards grow after they are drawn (images, maps, charts) and the composer area changes height:
    // while the visitor is at the bottom, the bottom stays in view.
    React.useEffect(() => {
      const viewport = viewportRef.current;
      const stack = stackRef.current;
      if (!viewport || !stack || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(() => {
        if (awayRef.current || autoScrollRef.current || onlyWelcomeRef.current) return;
        if (viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > 1) viewport.scrollTop = viewport.scrollHeight;
      });
      observer.observe(viewport);
      observer.observe(stack);
      return () => observer.disconnect();
    }, []);

    // The visitor took over (wheel, touch, scrollbar, keys): from now on scroll events are theirs.
    const releaseAutoScroll = React.useCallback(() => {
      if (!autoScrollRef.current) return;
      autoScrollRef.current = false;
      window.clearTimeout(autoScrollTimer.current);
    }, []);

    const jumpToLatest = React.useCallback(() => {
      setAway(false);
      scrollToBottom("auto");
    }, [scrollToBottom, setAway]);

    const lastMessage = messages[messages.length - 1];
    const followupsApply = !!lastAssistantId && lastMessage?.id === lastAssistantId;
    // Follow-ups belong to the newest answer and sit right after it, scrolling with the thread
    // (pinned on the composer they read as a block floating with the keyboard). They step aside
    // once the visitor types: chips that were on screen keep their place while hidden, so the
    // thread does not jump on the first keystroke; chips that arrive while the visitor is already
    // typing never take any room.
    const followupsReady = !isRunning && followups.length > 0 && followupsApply;
    const followupsShownRef = React.useRef(false);
    const keepFollowups = followupsReady && (!typing || followupsShownRef.current);
    React.useLayoutEffect(() => { followupsShownRef.current = keepFollowups; });

    // An empty answer still being written stays: its line says what the assistant is doing.
    const shownMessages = messages.filter((message) =>
      !isEmptyAnswer(message) || (isRunning && message.id === lastAssistantId));

    const errorText = failedSend ? (failedSend.error === "pow_expired" ? strings.securityCheckFailed : strings.connectionError)
      : !error ? ""
      : error === NO_REPLY_ERROR ? strings.noReplyError.replace("{name}", name)
      : REPLY_ERROR.test(error) ? strings.replyError
      : NETWORK_ERROR.test(error) ? strings.connectionError
      // The bot shield's proof ran out of time on a slow device (lib/proof-of-work.ts).
      : error === "pow_expired" ? strings.securityCheckFailed
      : error;

    return (
      <ThreadContainer ref={ref} disableSidebarSpacing className={cn("ar-thread h-full", className)} {...props}>
        {humanHandling && <div role="status" className="ar-sys">{strings.humanHandlingLabel}</div>}
        <div
          ref={viewportRef}
          onScroll={(event) => {
            const el = event.currentTarget;
            const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
            // Our own scroll on its way down is not the visitor leaving the bottom.
            if (autoScrollRef.current && distance > 0) return;
            // Shown past 100px, hidden again under 60px: no flicker around one threshold.
            setAway(awayRef.current ? distance > 60 : distance > 100);
          }}
          onWheel={releaseAutoScroll}
          onTouchStart={releaseAutoScroll}
          onPointerDown={releaseAutoScroll}
          onKeyDown={releaseAutoScroll}
          className="ar-thread-viewport relative flex flex-1 flex-col overflow-x-hidden overflow-y-auto no-scrollbar"
          data-empty={onlyWelcome ? "true" : undefined}
        >
          <div ref={stackRef} className="ar-thread-stack">
            {onlyWelcome ? <ThreadWelcome /> : null}
            {!onlyWelcome && startedAt ? <div className="ar-thread-day">{startedAt}</div> : null}

            {shownMessages.map((message, index) => {
              if (message.metadata?.syntheticWelcome) return null;
              const isAssistant = message.role === "assistant";
              const previous = shownMessages[index - 1];
              // Bubbles from the same sender sit close together; the avatar marks where a group starts.
              const sameSender = !!previous && !previous.metadata?.syntheticWelcome && (isAssistant
                ? isAiMessage(previous) && isAiMessage(message)
                : previous.role === "user");
              const running = isAssistant && isRunning;
              return (
                <ThreadTurn
                  key={message.id}
                  message={message}
                  sameSender={sameSender}
                  entering={!!message.createdAt && Date.parse(message.createdAt) >= mountedAt.current}
                  streaming={running && index === shownMessages.length - 1}
                  running={running}
                  statusMessage={running && !message.text?.trim() ? statusMessage : ""}
                  statusTool={running && !message.text?.trim() ? statusTool : ""}
                  isLatest={message.id === lastAssistantId}
                  stale={!!lastAssistantId && message.id !== lastAssistantId}
                  name={name}
                  avatarUrl={avatarUrl}
                  locale={locale}
                  attachmentClient={attachmentClient}
                  onSend={sendText}
                  onRetry={retry}
                />
              );
            })}

            {onlyWelcome ? <StarterChips disabled={isRunning} onPick={sendText} /> : null}
            {keepFollowups ? (
              <ChatFollowups items={followups.slice(0, 2)} label={widgetCopy().suggestions} hidden={typing} onPick={sendText} />
            ) : null}
            {/* After a resolved case: the one satisfaction question, under the last message. */}
            {csat && !isRunning ? <CsatCard key={csat.id} csat={csat} /> : null}
          </div>
        </div>
        <ReplyAnnouncer messages={messages} running={isRunning} since={mountedAt.current} />

        <ComposerArea
          running={isRunning}
          onTypingChange={setTyping}
          errorText={errorText}
          failedSend={failedSend}
          retryMessage={lastUserMessage}
          away={awayFromBottom}
          onJump={jumpToLatest}
          onResend={resend}
          send={send}
          onCancel={onCancel}
          attachmentClient={attachmentClient}
          conversationKey={conversationKey}
          placeholder={composerPlaceholder(launcherStyleOf(config.launcherStyle), config, strings)}
        />
      </ThreadContainer>
    );
  },
);

MessageThreadFull.displayName = "MessageThreadFull";
