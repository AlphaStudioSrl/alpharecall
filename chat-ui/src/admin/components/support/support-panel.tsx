import { useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, Clock, Loader2, MoreHorizontal, Plus, X, XCircle } from "lucide-react";
import { useApp } from "@/admin/app-context";
import { getConfig } from "@/admin/lib/config";
import type { useSupportChat } from "@/admin/hooks/use-support-chat";
import { formatShortDate, formatTime } from "@/admin/lib/datetime";
import { interpolate } from "@/admin/lib/i18n";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { SupportState } from "@/admin/lib/support-state";
import { SupportChat, focusInPanel } from "./support-chat";
import type { SupportActionRunner } from "./support-action-card";
import type { SupportPlace } from "./support-opening";
import widgetDesignCss from "@/widget-design.css?raw";
import "./support-panel.css";

// Admin Tailwind utilities are ID-scoped. Give the actual widget rules that same
// scope so its spacing wins here just as it does in the public widget bundle.
const supportDesignCss = widgetDesignCss.replaceAll(".ar-chat-shell", "#alpharecall-admin-app .ar-support-shell")
  .replaceAll(".lp-root", "#alpharecall-admin-app .ar-support-shell");

/** A panel with nothing to act on: outside the app shell (tests, the support-only popup) no action is offered. */
const NO_RUNNER: SupportActionRunner = {
  allowed: [], sync: { status: "idle", done: null, total: null }, startSync: () => {}, open: () => false,
};

/**
 * The line under the title: who is on the other side now. The reply time is
 * only said when the server has one configured (`state.reply_time`).
 */
export function supportStatusLine(t: (key: string) => string, lang: string, chat: Pick<ReturnType<typeof useSupportChat>, "threadStatus" | "messages">,
  state: SupportState | null): string {
  if (chat.threadStatus === "closed") return t("support.statusLine.closed");
  if (chat.threadStatus === "handoff") {
    const name = [...chat.messages].reverse().find((message) => message.role === "human" && message.name)?.name;
    return name ? interpolate(t("support.statusLine.human"), { name }) : t("support.statusLine.humanUnnamed");
  }
  if (chat.threadStatus === "escalated") {
    const time = state?.reply_time ? (lang === "en" ? state.reply_time.en : state.reply_time.it) : "";
    return time ? interpolate(t("support.statusLine.waitingTime"), { time }) : t("support.statusLine.waiting");
  }
  return t("support.statusLine.ai");
}

/** The text not sent yet: closing the panel unmounts it, reopening finds the words again. In memory only. */
let keptDraft = "";

/** Adapts the support lifecycle to the same presentation contract as Chat/FAQ. */
export function SupportPanel({ chat, onDismiss, place, state = null, runner = NO_RUNNER }: {
  chat: ReturnType<typeof useSupportChat>; onDismiss?: () => void;
  place?: SupportPlace; state?: SupportState | null; runner?: SupportActionRunner;
}) {
  const { t, theme, lang } = useApp();
  const where = place ?? { id: "", label: t("support.title") };
  const [tab, setTab] = useState<"chat" | "history">("chat");
  const [draft, setDraftText] = useState(keptDraft);
  const setDraft = (text: string) => { keptDraft = text; setDraftText(text); };
  // A streamed conversation_id must not remount the focused composer.
  const [threadView, setThreadView] = useState(0);
  const id = useId();
  // Earlier conversations: every one but the one on screen. With none, nothing about a history is shown.
  const previous = chat.threads.filter((thread) => thread.id !== chat.activeThreadId);
  const showHistory = tab === "history" && previous.length > 0;
  const assets = (getConfig()?.assetsUrl || "").replace(/\/$/, "");
  // These replace the view the clicked button was in: once the new one is there, it takes the focus.
  const shell = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    focusInPanel(shell.current);
  });
  const toChat = () => { refocus.current = true; setTab("chat"); };
  const newThread = () => { chat.startNewThread(); setDraft(""); setThreadView(value => value + 1); toChat(); };
  const history = () => { setTab("history"); void chat.fetchThreads(); };

  return (
    <section ref={shell} className="ar-chat-shell ar-support-shell" data-theme={theme} data-header-style="soft"
      data-motion="subtle" data-starter-layout="cards" aria-label={t("support.title")}>
      <style>{supportDesignCss}</style>
      <div className="ar-chat-panel ar-support-panel" data-widget-style="popup" data-open="true">
        <header className="ar-chat-header flex items-center justify-between">
          <div className="ar-chat-identity">
            {assets ? <img className="ar-chat-avatar ar-support-mark" src={`${assets}/img/alpharecall-icon.png`} alt="" width={36} height={36} />
              : <span className="ar-chat-avatar ar-support-mark" aria-hidden="true">AR</span>}
            <div className="min-w-0 leading-tight">
              <div className="ar-chat-header-name truncate">{t("support.title")}</div>
              <div className="ar-chat-header-status" role="status" data-thread-status={chat.threadStatus}>{supportStatusLine(t, lang, chat, state)}</div>
            </div>
          </div>
          <div className="ar-chat-header-actions flex items-center">
            {previous.length > 0 && <button type="button" className="ar-chat-header-btn" onClick={showHistory ? () => setTab("chat") : history}
              aria-label={t("support.previous")} title={t("support.previous")} aria-pressed={showHistory}><Clock size={16} /></button>}
            <button type="button" className="ar-chat-header-btn" onClick={newThread} aria-label={t("support.newConversation")} title={t("support.newConversation")}><Plus size={16} /></button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" className="ar-chat-header-btn" aria-label={t("support.actions")} title={t("support.actions")}><MoreHorizontal size={16} /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="ar-support-menu" data-theme={theme}>
                <DropdownMenuItem disabled={!chat.activeThreadId || chat.threadStatus === "closed"}
                  onSelect={() => { if (chat.activeThreadId) void chat.closeThread(chat.activeThreadId); }}><XCircle />{t("support.closeThread")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {onDismiss && <button type="button" className="ar-chat-header-btn ar-chat-header-btn--close" onClick={onDismiss}
              aria-label={t("support.dismiss")} title={t("support.dismiss")}><X size={16} /></button>}
          </div>
        </header>
        {chat.error && <div className="ar-support-error" role="alert"><span>{
          (chat.error === "Plan" || chat.error === "Server") && chat.errorDetail ? chat.errorDetail
            : interpolate(t(`support.error${chat.error}`), { seconds: chat.retryAfter ?? 60 })}</span>
          <button type="button" onClick={() => { void chat.refresh(); }}>{t("support.refresh")}</button></div>}
        {/* Keep the composer and scroll position alive when browsing history. */}
        <div id={`${id}-chat`} className="ar-support-content" hidden={showHistory}>
          <SupportChat key={threadView} messages={chat.messages} streamingText={chat.streamingText}
             sending={chat.sending} loading={chat.loading} threadStatus={chat.threadStatus}
             attachmentClient={chat.attachmentClient} proposedAction={chat.proposedAction}
             place={where} state={state} runner={runner}
            draft={draft} onDraftChange={setDraft} onSend={chat.sendMessage} onNewThread={newThread} />
        </div>
        {showHistory && (
          <div id={`${id}-history`} className="ar-thread-viewport ar-support-history">
            <button type="button" className="ar-support-back" onClick={toChat}>
              <ArrowLeft size={16} aria-hidden="true" /><span>{t("support.backToChat")}</span>
              {chat.threadsLoading && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            </button>
            <ul className="ar-support-threads" aria-label={t("support.previous")}>
              {previous.map((thread) => <li key={thread.id}>
                <button type="button" className="ar-support-thread"
                  onClick={() => { chat.selectThread(thread.id); setDraft(""); setThreadView(value => value + 1); toChat(); }}>
                  <span className="ar-support-thread-title">{thread.title || `${t("support.conversation")} #${thread.id}`}</span>
                  <span className="ar-support-thread-meta">
                    <span data-status={thread.status}>{t(`support.status${thread.status}`)}</span>
                    {thread.last_message_at && <time dateTime={thread.last_message_at}>{formatShortDate(thread.last_message_at)}, {formatTime(thread.last_message_at)}</time>}
                  </span>
                </button>
              </li>)}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
