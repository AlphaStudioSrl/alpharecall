/**
 * A person's chats: the open one drawn whole by the caller (`renderOpen`, with
 * `renderAfter` under it), then the person's other chats, one line each, that
 * open them. No timeline around them: a chat's case, request, order and
 * rating are shown in the chat itself (owner 2026-12-16).
 */
import type { ReactNode } from "react";
import { useApp } from "@/admin/app-context";
import { formatNumber } from "@/admin/lib/format";
import { formatTime } from "@/admin/lib/datetime";
import { dayLabel, tf, threadStatus, useBotName } from "@/admin/components/conversations/inbox-format";
import type { ChatThread } from "@/admin/hooks/use-conversations";
import { ChevronRight } from "@/components/icons";

/** A chat's own name: its title, else the day it began. */
export function chatName(thread: ChatThread, t: ReturnType<typeof useApp>["t"]): string {
  return thread.title?.trim() || tf(t, "peoplePage.chatOn", { date: dayLabel(thread.created_at, t).toLocaleLowerCase() });
}

export function PersonChats({ chats, openId, onOpen, renderOpen, renderAfter }: {
  /** Newest first. */
  chats: ChatThread[];
  /** The chat drawn whole. */
  openId: number | null;
  onOpen: (threadId: number) => void;
  renderOpen: (thread: ChatThread) => ReactNode;
  /** Under the open chat: its WooCommerce orders (read from the store). */
  renderAfter?: (thread: ChatThread) => ReactNode;
}) {
  const { t } = useApp();
  const bot = useBotName();
  const open = chats.find((thread) => thread.id === openId) ?? null;
  const others = chats.filter((thread) => thread !== open);
  return (
    <div className="ar-person-chats">
      {open && (
        <div className="ar-person-open">
          {renderOpen(open)}
          {renderAfter && <div className="ar-person-after">{renderAfter(open)}</div>}
        </div>
      )}
      {others.length > 0 && (
        <section className="ar-person-others" aria-labelledby="ar-person-others-title">
          <h3 id="ar-person-others-title">{t("peoplePage.otherChats")}</h3>
          <ul aria-labelledby="ar-person-others-title">
            {others.map((thread) => {
              const count = Number(thread.message_count) || 0;
              const at = String(thread.last_message_at || thread.created_at || "");
              return (
                <li key={thread.id}>
                  <button type="button" className="ar-person-chat-line ark-focus" aria-expanded={false} onClick={() => onOpen(thread.id)}>
                    <span className="ar-person-chat-name">{chatName(thread, t)}</span>
                    <span className="ar-person-chat-meta">
                      {[
                        tf(t, "peoplePage.when", { day: dayLabel(at, t), time: formatTime(at) }),
                        threadStatus(thread, t, bot).label,
                        tf(t, count === 1 ? "peoplePage.messagesOne" : "peoplePage.messages", { n: formatNumber(count) }),
                      ].join(" · ")}
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
