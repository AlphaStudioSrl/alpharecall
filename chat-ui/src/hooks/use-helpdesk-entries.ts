import * as React from "react";
import { chatSessionHeaders, fetchWithChatSession } from "@/lib/chat-session";
import { restEndpoint } from "@/lib/rest-url";

const RETRY_MS = 30_000;

/**
 * The FAQ of the "Domande" tab. A long one is not printed in every page of the
 * site: the page then carries its first questions (the starters) and
 * `helpdeskMore`, and the whole list is read once the chat is on screen.
 */
export function useHelpdeskEntries(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: { helpdeskEntries?: any[]; helpdeskMore?: boolean },
  restBase: string,
  shown: boolean,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [all, setAll] = React.useState<any[] | null>(null);
  const wanted = config.helpdeskMore === true && shown && all === null;
  React.useEffect(() => {
    if (!wanted || !restBase) return;
    let cancelled = false;
    let timer: number | null = null;
    const load = async () => {
      try {
        const response = await fetchWithChatSession(restEndpoint(restBase, "/chat-config"), (session) => ({
          headers: chatSessionHeaders(session),
          credentials: "same-origin",
        }));
        const body = response.ok ? await response.json() : null;
        const entries = body?.config?.helpdeskEntries;
        // An empty list is an API the site could not reach: the first questions stay, and it asks again.
        if (!Array.isArray(entries) || entries.length === 0) throw new Error("No FAQ in the answer");
        if (!cancelled) setAll(entries);
      } catch {
        if (!cancelled) timer = window.setTimeout(() => void load(), RETRY_MS);
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [wanted, restBase]);
  return all ?? config.helpdeskEntries ?? [];
}
