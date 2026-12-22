import { useState } from "react";
import { resetBellRoutes, useBellPoll } from "@/admin/hooks/use-notifications";

/** Tests only: forget that the counts route (or the summary route) was missing. */
export function resetInboxCountRoute() {
  resetBellRoutes();
}

/**
 * How many conversations are waiting for a person: visitor threads the
 * assistant handed off (status handoff/escalated). Shown next to "Messaggi" in
 * the WordPress menu. Read with the bell, in the same request every 30 s
 * (GET /notifications/summary, section `counts`: `waiting` from one COUNT on
 * the server over every thread). An older API without /chat-threads/counts
 * falls back to counting the first 200 threads of the list. Null until the
 * first answer (or when it fails).
 */
export function useInboxCount(enabled = true): number | null {
  const [count, setCount] = useState<number | null>(null);

  // The shared poll pauses in a hidden tab and backs off on errors and 429s.
  // A failed count just keeps the last number; the inbox itself reports
  // errors. No CHAT_INBOX_CHANGED listener: that event carries read and
  // favorite state, which never moves a chat in or out of handoff, and
  // recounting on it cost a list read per notification click.
  useBellPoll(["counts"], (round) => {
    const counts = round.counts;
    if (counts?.status === "fulfilled" && typeof counts.value === "number") setCount(counts.value);
  }, { enabled });

  return count;
}
