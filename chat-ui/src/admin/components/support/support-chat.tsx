import { useRef, useEffect, useState } from "react";
import { useApp } from "@/admin/app-context";
import { ArrowDown, Loader2 } from "lucide-react";
import { ChatComposer, ChatIdentity, ChatWorking } from "@/components/chat/presentation";
import { interpolate } from "@/admin/lib/i18n";
import type { SupportActionId, SupportState } from "@/admin/lib/support-state";
import { SupportActionCard, type SupportActionRunner } from "./support-action-card";
import { SupportOpening, type SupportPlace } from "./support-opening";
import { SafeMarkdown } from "@/components/safe-markdown";
import { markdownComponents } from "@/components/tambo/markdown-components";
import type { SupportMessage } from "@/admin/hooks/use-support-chat";
import { MessageAttachments, useAttachmentDraft } from "@/components/chat/attachments";
import type { AttachmentClient, ChatAttachment } from "@/lib/chat-attachments";

interface SupportChatProps {
  messages: SupportMessage[];
  streamingText: string;
  sending: boolean;
  loading: boolean;
  threadStatus: string;
  draft: string;
  onDraftChange: (value: string) => void;
  /** Resolves to false when the message never reached the conversation. */
  onSend: (content: string, attachments?: ChatAttachment[]) => Promise<boolean>;
  onNewThread: () => void;
  attachmentClient?: AttachmentClient;
  /** The action the answer that just streamed proposed, before its saved message is read. */
  proposedAction?: SupportActionId | null;
  place: SupportPlace;
  state: SupportState | null;
  runner: SupportActionRunner;
}

/**
 * Where the focus goes when the control that had it goes away, so Escape and
 * the phone's Tab trap keep working: the composer, or the close button when
 * there is none or on a touch screen (the keyboard would cover the answer).
 */
export function focusInPanel(from: Element | null) {
  const panel = from?.closest(".ar-support-shell");
  const field = panel?.querySelector<HTMLElement>("textarea:not(:disabled)");
  const close = panel?.querySelector<HTMLElement>(".ar-chat-header-btn--close");
  const touch = !!window.matchMedia?.("(pointer: coarse)")?.matches;
  (touch ? close ?? field : field ?? close)?.focus({ preventScroll: true });
}

export function SupportChat({ messages, streamingText, sending, loading, threadStatus,
  draft, onDraftChange, onSend, onNewThread, attachmentClient, proposedAction, place, state, runner }: SupportChatProps) {
  const { t, lang } = useApp();
  const attachments = useAttachmentDraft(attachmentClient, undefined, lang);
  const viewportRef = useRef<HTMLDivElement>(null);
  const awayRef = useRef(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  // Where the owner said yes to an action: those cards stay when the conversation goes on, with their progress and receipt.
  const [started, setStarted] = useState<ReadonlyArray<number | "opening">>([]);
  const lastMessage = messages[messages.length - 1];
  // Reconciliation polls replace the array every five seconds. Only changed
  // content should scroll, and staff replies must not pull readers out of history.
  useEffect(() => {
    // The opening is read from its top, where the worst problem is.
    if (!messages.length && !sending) return;
    if (awayRef.current && lastMessage?.role !== "user") return;
    viewportRef.current?.scrollTo({ top: viewportRef.current.scrollHeight, behavior: "auto" });
  }, [messages.length, lastMessage?.id, lastMessage?.content, streamingText, sending]);

  // Another conversation is being opened (a link, an operator's reply): the cards of the one before are not its own.
  const opening = loading && messages.length === 0;
  useEffect(() => { if (opening) setStarted([]); }, [opening]);

  const send = (text: string) => {
    text = text.trim() || (attachments.ready.length ? attachments.labels.defaultMessage : "");
    if (!text || sending || loading || attachments.blocked || threadStatus === "closed") return;
    awayRef.current = false;
    setAwayFromBottom(false);
    const files = attachments.ready;
    const sent = files.length ? onSend(text, files) : onSend(text);
    onDraftChange("");
    attachments.clearSent();
    void Promise.resolve(sent).then((reached) => {
      if (reached !== false) return;
      // Before what the owner has typed meanwhile: neither text is lost.
      onDraftChange(draftRef.current.trim() ? `${text}\n\n${draftRef.current}` : text);
      if (files.length) attachments.restore(files);
    });
  };
  // A question picked from a button that disappears with the click.
  const pick = (text: string) => { send(text); focusInPanel(viewportRef.current); };
  const keepCard = (where: number | "opening") => {
    setStarted((now) => now.includes(where) ? now : [...now, where]);
    focusInPanel(viewportRef.current);
  };
  // SupportOpening keeps its card to itself: the action it starts is what says the owner agreed.
  const openingRunner: SupportActionRunner = { ...runner,
    startSync: () => { keepCard("opening"); runner.startSync(); },
    open: (action) => { keepCard("opening"); return runner.open(action); } };
  const isClosed = threadStatus === "closed";
  // One card: the newest answer's. An older proposal is history, not a button.
  const carded = isClosed ? undefined : [...messages].reverse().find((message) => message.role !== "user" && message.role !== "system");
  const cardFor = carded?.action ? carded.id : null;
  const showOpening = !opening && !isClosed && ((messages.length === 0 && !sending) || started.includes("opening"));

  return (
    <>
      <div ref={viewportRef} className="ar-thread-viewport relative flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto"
        role="log" aria-label={t("support.transcript")} aria-busy={loading || sending}
        onScroll={(event) => {
          const el = event.currentTarget;
          awayRef.current = el.scrollHeight - el.scrollTop - el.clientHeight > 100;
          setAwayFromBottom(awayRef.current);
        }}>
        {opening && <div className="ar-support-loading" role="status"><Loader2 className="size-4 animate-spin" />{t("support.loading")}</div>}
        {showOpening && <SupportOpening place={place} state={state} runner={openingRunner} onPick={pick} disabled={sending || loading} />}
        {messages.map((message) => (
          <SupportMessageBubble key={message.id} message={message} attachmentClient={attachmentClient}>
            {message.action && !isClosed && ((message.id === cardFor && !sending) || started.includes(message.id))
              ? <SupportActionCard action={message.action} runner={runner} onAskTeam={pick} onConfirm={() => keepCard(message.id)} /> : null}
          </SupportMessageBubble>
        ))}
        {(streamingText || sending) && (
          <div className="ar-support-message ar-msg-group">
            <ChatIdentity name={t("support.assistantName")} />
            <div className="ar-support-message-content text-sm">
              {streamingText ? <SafeMarkdown components={markdownComponents}>{streamingText}</SafeMarkdown>
                : <ChatWorking>{t("support.thinking")}</ChatWorking>}
            </div>
          </div>
        )}
        {proposedAction && !sending && !cardFor && !isClosed && (
          <div className="ar-support-message"><SupportActionCard action={proposedAction} runner={runner} onAskTeam={pick} /></div>
        )}
      </div>
      <div className="ar-composer-area mx-auto mt-auto flex w-full max-w-3xl flex-col gap-2"
        style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
        {awayFromBottom && messages.length > 0 && <button type="button" className="ar-support-latest" onClick={() => {
          viewportRef.current?.scrollTo({ top: viewportRef.current.scrollHeight, behavior: "auto" });
          awayRef.current = false;
          setAwayFromBottom(false);
          focusInPanel(viewportRef.current);
        }}><ArrowDown className="size-4" />{t("support.latestMessages")}</button>}
        {isClosed ? <button type="button" className="ar-btn ar-btn--primary" onClick={onNewThread}>{t("support.newConversation")}</button>
          : <ChatComposer value={draft} onChange={onDraftChange} onSubmit={() => send(draft)} busy={sending} disabled={loading}
            attachments={attachmentClient ? attachments : undefined}
            placeholder={t("support.placeholder")} inputLabel={t("support.placeholder")} sendLabel={t("support.send")} />}
      </div>
    </>
  );
}

function SupportMessageBubble({ message, attachmentClient, children }: {
  message: SupportMessage; attachmentClient?: AttachmentClient; children?: React.ReactNode;
}) {
  const { t, lang } = useApp();
  if (message.role === "system") return <p className="ar-support-system">{message.content}</p>;
  if (message.role === "user") return (
    <div className="ar-support-message flex justify-end">
      <div className="max-w-[82%]"><MessageAttachments files={message.attachments} client={attachmentClient} locale={lang} />
        <div className="ar-bubble-user whitespace-pre-wrap text-sm font-medium">{message.content}</div></div>
    </div>
  );
  return (
    <div className="ar-support-message ar-msg-group">
      <ChatIdentity human={message.role === "human"} name={message.role !== "human" ? t("support.assistantName")
        : message.name ? interpolate(t("support.humanLabel"), { name: message.name }) : t("support.humanName")} />
      <div className="ar-support-message-content text-sm">
        <MessageAttachments files={message.attachments} client={attachmentClient} locale={lang} />
        <SafeMarkdown components={markdownComponents}>{message.content}</SafeMarkdown>
      </div>
      {children}
    </div>
  );
}
