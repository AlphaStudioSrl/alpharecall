import { useEffect, useState } from "react";
import { apiFetch } from "@/admin/lib/api";
import type { DashboardData, DashboardThread } from "@/admin/hooks/use-dashboard";
import { waitingThreadsOf } from "./dashboard-page";
import { NEEDS_PERSON, timeOf, visitorThreads } from "./metrics";

type InboxWaiting = { items: DashboardThread[]; total: number };

/**
 * The chats handed to the team over the whole inbox, for Statistiche: the
 * same request as Oggi's list (one answer within the GET cache), since the
 * /dashboard payload holds only the newest threads and a chat that has
 * waited longer was missing. Null until it answers, or when it cannot.
 */
export function useWaitingThreads(enabled: boolean): InboxWaiting | null {
  const [waiting, setWaiting] = useState<InboxWaiting | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    apiFetch<unknown>("/chat-threads?status=handoff,escalated&limit=50")
      .then((res) => {
        const parsed = waitingThreadsOf(res);
        if (alive && parsed) setWaiting(parsed);
      })
      .catch(() => { /* the payload's own threads stand in */ });
    return () => {
      alive = false;
    };
  }, [enabled]);
  return waiting;
}

/** A person of the team wrote last: nobody is waiting in this chat (Oggi and Messaggi read it the same way). */
function answeredByTeam(thread: DashboardThread): boolean {
  const last = thread.last_message as { role?: string } | string | null | undefined;
  return typeof last === "object" && last?.role === "human";
}

/** How many visitors wait for a person and since when the first one does; null when nobody waits. */
export function waitingNow(data: DashboardData | null, inbox: InboxWaiting | null): { count: number; oldest: number } | null {
  const handedOver = inbox ? inbox.items : visitorThreads(data).filter((th) => NEEDS_PERSON.has(String(th.status)));
  const since = handedOver
    .filter((th) => !answeredByTeam(th))
    .map((th) => timeOf(th.last_visitor_message?.created_at ?? th.last_message_at ?? th.created_at) ?? Date.now());
  if (!since.length) return null;
  // The inbox's total counts the chats beyond the ones loaded.
  const count = Math.max((inbox?.total ?? 0) - (handedOver.length - since.length), since.length);
  return { count, oldest: Math.min(...since) };
}
