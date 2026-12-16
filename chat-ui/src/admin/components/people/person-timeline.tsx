/**
 * A person's timeline: every chat of theirs and what came of it (a case, a
 * request, an order, a rating), newest first. One chat is open, drawn by the
 * caller (`renderOpen`); the others are one line each that opens them. An
 * entry names its chat and opens it.
 */
import type { ReactNode } from "react";
import { useApp } from "@/admin/app-context";
import { formatNumber } from "@/admin/lib/format";
import { formatTime } from "@/admin/lib/datetime";
import { dayLabel, tf, threadStatus, useBotName } from "@/admin/components/conversations/inbox-format";
import type { ChatThread } from "@/admin/hooks/use-conversations";
import { ChevronRight } from "@/components/icons";
import type { TimelineEntry, TimelineItem } from "./people-model";

/** "Oggi alle 09:58", "Ieri alle 16:18", "2 dic alle 15:04". */
function when(at: string, t: ReturnType<typeof useApp>["t"]): string {
  return tf(t, "peoplePage.timeline.when", { day: dayLabel(at, t), time: formatTime(at) });
}

/** A chat's own name: its title, else the day it began. */
export function chatName(thread: ChatThread, t: ReturnType<typeof useApp>["t"]): string {
  return thread.title?.trim() || tf(t, "peoplePage.chatOn", { date: dayLabel(thread.created_at, t).toLocaleLowerCase() });
}

/** What an entry says, in one line. */
function entryText(entry: TimelineEntry, t: ReturnType<typeof useApp>["t"]): string {
  switch (entry.kind) {
    case "case": {
      const parts = [tf(t, "peoplePage.timeline.case", { reference: entry.data.reference ?? "" })];
      if (entry.data.state) parts.push(t(`inboxPage.case.state.${entry.data.state}`));
      if (entry.data.assignee_name) parts.push(entry.data.assignee_name);
      return parts.join(" · ");
    }
    case "order": {
      const kind = entry.data.request_kind ? t(`inboxPage.orders.request.${entry.data.request_kind}`) : null;
      return [tf(t, "peoplePage.timeline.order", { ref: entry.data.order_ref ?? "" }), kind].filter(Boolean).join(" · ");
    }
    case "request": {
      // A type with no words of its own (one added later) reads as a plain request, never as its key.
      const key = `peoplePage.timeline.request.${entry.data.type ?? "other"}`;
      const named = t(key);
      const type = named && named !== key ? named : t("peoplePage.timeline.request.other");
      return entry.data.subject ? `${type}: ${entry.data.subject}` : type;
    }
    case "csat": {
      const score = tf(t, "peoplePage.timeline.csat", { score: entry.data.score ?? "" });
      return entry.data.comment ? `${score} · «${entry.data.comment}»` : score;
    }
  }
}

export function PersonTimeline({ items, openId, onOpen, renderOpen, renderAfter }: {
  items: TimelineItem[];
  /** The chat drawn whole. */
  openId: number | null;
  onOpen: (threadId: number) => void;
  renderOpen: (thread: ChatThread) => ReactNode;
  /** Under the open chat: its WooCommerce orders (read from the store). */
  renderAfter?: (thread: ChatThread) => ReactNode;
}) {
  const { t } = useApp();
  const bot = useBotName();
  return (
    <ol className="ar-person-timeline" aria-label={t("peoplePage.timeline.label")}>
      {items.map((item) => {
        if (item.kind === "thread") {
          const { thread } = item;
          const open = thread.id === openId;
          const count = Number(thread.message_count) || 0;
          return (
            <li key={`t${thread.id}`} className="ar-person-entry ar-person-chat" data-open={open ? "" : undefined}>
              {open ? (
                <>
                  <p className="ar-person-when">{when(item.at, t)}</p>
                  {renderOpen(thread)}
                  {renderAfter && <div className="ar-person-after">{renderAfter(thread)}</div>}
                </>
              ) : (
                <button type="button" className="ar-person-chat-line ark-focus" aria-expanded={false} onClick={() => onOpen(thread.id)}>
                  <span className="ar-person-chat-name">{chatName(thread, t)}</span>
                  <span className="ar-person-chat-meta">
                    {[
                      when(item.at, t),
                      threadStatus(thread, t, bot).label,
                      tf(t, count === 1 ? "peoplePage.timeline.messagesOne" : "peoplePage.timeline.messages", { n: formatNumber(count) }),
                    ].join(" · ")}
                  </span>
                  <ChevronRight aria-hidden="true" />
                </button>
              )}
            </li>
          );
        }
        return (
          <li key={`${item.kind}-${item.thread_id}-${item.at}`} className="ar-person-entry ar-person-note" data-kind={item.kind}>
            <span className="ar-person-note-text">{entryText(item, t)}</span>
            <span className="ar-person-note-meta">
              <time dateTime={item.at}>{when(item.at, t)}</time>
              {item.thread_id !== openId && (
                <button type="button" className="ar-person-link ark-focus" onClick={() => onOpen(item.thread_id)}>
                  {t("peoplePage.timeline.open")}
                </button>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
