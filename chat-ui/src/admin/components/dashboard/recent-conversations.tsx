/**
 * Dati > Ultime conversazioni: who wrote, the first words, where the
 * conversation stands and when it last moved. Each row opens its thread in
 * Messaggi.
 */
import { useApp } from "@/admin/app-context";
import { NavLink } from "@/admin/lib/nav-context";
import { Status, type Tone } from "@/admin/components/shared/kit";
import type { ConversationItem, DashboardThread } from "@/admin/hooks/use-dashboard";
import { anonymousVisitorLabel } from "@/admin/components/conversations/inbox-format";
import type { TFunction } from "@/admin/lib/i18n";
import { feedTime } from "./text";

const ROWS = 6;

const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/\*(.+?)\*/g, "$1").replace(/^- /gm, "").trim();

function lastText(thread: DashboardThread): string {
  const last = thread.last_message;
  return typeof last === "string" ? last : last?.content || last?.text || "";
}

/** Who a thread belongs to: the name, the e-mail, else the visitor's own label (never the thread id), as in Messaggi. */
export function threadVisitor(thread: DashboardThread, t: TFunction): string {
  return (
    thread.visitor?.display_name ||
    thread.visitor?.name ||
    thread.visitor?.email ||
    anonymousVisitorLabel(thread.visitor?.id ?? thread.visitor_id, t)
  );
}

/** Exported for tests. What a thread is about; the last resort is the visitor's label. */
export function threadPreview(thread: DashboardThread, t: TFunction): string {
  return thread.title || lastText(thread) || threadVisitor(thread, t);
}

function legacyPreview(conv: ConversationItem): string {
  if (conv.query) return conv.query;
  if (conv.first_message) return conv.first_message;
  for (const side of [conv.input, conv.output]) {
    if (typeof side === "string" && side) return side;
    if (side && typeof side === "object") {
      const value = (side as Record<string, unknown>).text ?? (side as Record<string, unknown>).output;
      if (value) return String(value);
    }
  }
  return "";
}

const TONE: Record<string, Tone> = { open: "accent", closed: "mute", handoff: "warn", escalated: "warn" };

interface Row { id: string; who: string; text: string; status: string; when?: string | null }

/** The rows shown, newest first: chat threads when the payload has them, else the older inference turns. */
export function recentRows(conversations: ConversationItem[], threads: DashboardThread[], t: TFunction): Row[] {
  if (threads.length) {
    return threads.slice(0, ROWS).map((thread) => ({
      id: String(thread.id),
      who: threadVisitor(thread, t),
      text: plain(thread.title || lastText(thread)),
      status: String(thread.status || "open"),
      when: thread.last_message_at || thread.created_at,
    }));
  }
  return conversations.slice(0, ROWS).map((conv, i) => ({
    id: String(conv.id ?? conv.session_id ?? i),
    who: t("common.visitor"),
    text: plain(legacyPreview(conv)),
    status: String(conv.status || "open"),
    when: conv.created_at,
  }));
}

export function RecentConversations({
  conversations, threads,
}: {
  conversations: ConversationItem[];
  /** Chat threads from the dashboard payload; these ids open in Messaggi. */
  threads: DashboardThread[];
}) {
  const { t } = useApp();
  // One conversation's state ("Chiusa"); a state this page does not know is shown as it came.
  const statusLabel = (status: string) => {
    const label = t(`stats.state_${status}`);
    return label === `stats.state_${status}` ? status : label;
  };
  const rows = recentRows(conversations, threads, t);
  if (!rows.length) return null;
  return (
    <div className="ar-stats-scroll">
      <table className="ar-stats-recent" data-testid="stats-recent">
        <thead className="sr-only">
          <tr>
            <th scope="col">{t("stats.recentWho")}</th>
            <th scope="col">{t("stats.recentText")}</th>
            <th scope="col">{t("stats.recentState")}</th>
            <th scope="col">{t("stats.recentWhen")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row">
                <NavLink to="inbox/conversazioni" params={{ thread: row.id }}>{row.who}</NavLink>
              </th>
              <td>{row.text}</td>
              <td><Status tone={TONE[row.status] ?? "mute"}>{statusLabel(row.status)}</Status></td>
              <td>{feedTime(t, row.when)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
