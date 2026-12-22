/**
 * The staff copilot of the conversation open in Messaggi: its state (plan, allowance,
 * summary, translations), the requests a person makes (suggest a reply, write or save the
 * summary, translate a reply before sending) and the one it makes on its own: translating
 * a thread written in another language, a batch at a time, when it is opened.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { apiFetch, errorText } from "@/admin/lib/api";
import {
  awaitingTranslation, mergeTranslations,
  type CopilotState, type CopilotSummary, type Suggestion, type TranslatedReply,
} from "@/admin/components/conversations/copilot-model";

export type CopilotBusy = "suggest" | "summary" | "saveSummary" | "translateReply";

/** Batches of translation asked for one opening of a thread: a long thread is read in a few. */
const TRANSLATE_ROUNDS = 4;

export function useCopilot(threadId: number | null, refreshKey: string) {
  const { t } = useApp();
  const [held, setHeld] = useState<{ threadId: number | null; state: CopilotState | null }>({ threadId: null, state: null });
  const [busy, setBusy] = useState<CopilotBusy | null>(null);
  const [translating, setTranslating] = useState(false);
  const run = useRef(0);
  const rounds = useRef(0);
  /** The translation request under way for the open thread. It outlives a refresh of the state, not a change of thread. */
  const flight = useRef<object | null>(null);
  /** Counts the finished requests: each one looks again at what is still to translate. */
  const [settled, setSettled] = useState(0);

  const path = threadId === null ? "" : `/chat-threads/${threadId}/copilot`;

  const load = useCallback(async () => {
    if (threadId === null) return;
    const mine = ++run.current;
    try {
      const state = await apiFetch<CopilotState>(path, { cache: "reload" });
      if (run.current === mine && state && typeof state.available === "boolean") setHeld({ threadId, state });
    } catch {
      // The conversation reads fine without its copilot: the next refresh asks again.
    }
  }, [threadId, path]);

  useEffect(() => {
    rounds.current = 0;
    flight.current = null;
    setTranslating(false);
  }, [threadId]);
  useEffect(() => {
    void load();
    return () => { run.current += 1; };
  }, [load, refreshKey]);

  const state = held.threadId === threadId ? held.state : null;

  // A thread in another language is translated as it is opened, without a click.
  const waiting = awaitingTranslation(state);
  useEffect(() => {
    if (!waiting || flight.current || rounds.current >= TRANSLATE_ROUNDS || threadId === null) return;
    const mine = {};
    flight.current = mine;
    rounds.current += 1;
    setTranslating(true);
    apiFetch<{ translations?: Record<string, string> }>(`${path}/translate`, { method: "POST", body: "{}" })
      .then((res) => {
        const added = res?.translations ?? {};
        if (flight.current !== mine) return;
        // Nothing came back: stop asking for this opening instead of looping.
        if (!Object.keys(added).length) rounds.current = TRANSLATE_ROUNDS;
        setHeld((current) => current.threadId === threadId && current.state
          ? { threadId, state: mergeTranslations(current.state, added) } : current);
      })
      .catch(() => { if (flight.current === mine) rounds.current = TRANSLATE_ROUNDS; })
      .finally(() => {
        if (flight.current !== mine) return;
        flight.current = null;
        setTranslating(false);
        setSettled((n) => n + 1);
      });
    // No cleanup: a message that arrives meanwhile must not throw the batch away; the next one starts when it settles.
  }, [waiting, threadId, path, state?.pending?.length, settled]);

  const ask = useCallback(async <T,>(what: CopilotBusy, tail: string, method: "POST" | "PUT", body: unknown, failed: string): Promise<T | null> => {
    if (!path) return null;
    setBusy(what);
    try {
      return await apiFetch<T>(`${path}${tail}`, { method, body: JSON.stringify(body) });
    } catch (err) {
      toast.error(errorText(err, failed));
      // A refusal for the allowance or the plan changes what the screen offers.
      void load();
      return null;
    } finally {
      setBusy(null);
    }
  }, [path, load]);

  const setSummary = useCallback((summary: CopilotSummary | null | undefined) => {
    if (!summary) return;
    setHeld((current) => current.threadId === threadId && current.state
      ? { threadId, state: { ...current.state, summary } } : current);
  }, [threadId]);

  const suggest = useCallback(() => ask<Suggestion>("suggest", "/suggest", "POST", {}, t("inboxPage.copilot.errors.suggest")), [ask, t]);
  const writeSummary = useCallback(async () => {
    const res = await ask<{ summary?: CopilotSummary }>("summary", "/summary", "POST", {}, t("inboxPage.copilot.errors.summary"));
    setSummary(res?.summary);
    return !!res?.summary;
  }, [ask, setSummary, t]);
  const saveSummary = useCallback(async (text: string) => {
    const res = await ask<{ summary?: CopilotSummary }>("saveSummary", "/summary", "PUT", { text }, t("inboxPage.copilot.errors.saveSummary"));
    setSummary(res?.summary);
    return !!res?.summary;
  }, [ask, setSummary, t]);
  const translateReply = useCallback((text: string) =>
    ask<TranslatedReply>("translateReply", "/translate-reply", "POST", { text }, t("inboxPage.copilot.errors.translateReply")), [ask, t]);
  /** Kept quietly: the reply is already sent, and it reads fine without its original. */
  const keepOriginal = useCallback(async (messageId: number, text: string) => {
    if (!path || messageId <= 0) return;
    try {
      await apiFetch(`${path}/originals`, { method: "POST", body: JSON.stringify({ message_id: messageId, text }) });
      setHeld((current) => current.threadId === threadId && current.state
        ? { threadId, state: { ...current.state, originals: { ...(current.state.originals ?? {}), [String(messageId)]: text } } } : current);
    } catch {
      // nothing to show: the sent text is the message
    }
  }, [path, threadId]);

  return { state, busy, translating: translating && waiting, suggest, writeSummary, saveSummary, translateReply, keepOriginal, refresh: load };
}
