/**
 * Prova > Controlli: the panel's data and its writes (`/quality*`,
 * class-ar-rest-quality.php). One read for the whole panel; every write answers
 * the fresh list of test questions, which replaces the one on screen.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, invalidateApiCache } from "@/admin/lib/api";
import type {
  PageRef, QualityOverview, StaleSource, Suggestion, TestOrigin, TestsBlock,
} from "@/admin/components/quality/quality-model";

/** Fired after a write that can change the bell's item (quality-bell.tsx). */
export const QUALITY_CHANGED = "ar:quality-changed";

export interface RunCounts { ran: number; passed: number; failed: number; regressed: number; errors: number }
interface TestsAnswer { tests: TestsBlock; run?: RunCounts }

export interface KeepItem { question: string; expected_url: string; origin: TestOrigin }

function changed() {
  invalidateApiCache("/quality");
  window.dispatchEvent(new Event(QUALITY_CHANGED));
}

export function useQuality() {
  const [data, setData] = useState<QualityOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const load = useCallback(async (fresh = false) => {
    // Again on "Riprova": with no data and no failure the panel would draw nothing while it reads.
    setLoading(true);
    setFailed(false);
    try {
      const res = await apiFetch<QualityOverview>("/quality", fresh ? { cache: "reload" } : {});
      if (alive.current) setData(res);
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const setTests = useCallback((tests: TestsBlock) => {
    if (alive.current) setData((prev) => (prev ? { ...prev, tests } : prev));
  }, []);

  const write = useCallback(async (path: string, method: string, body?: unknown): Promise<TestsAnswer> => {
    const res = await apiFetch<TestsAnswer>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    changed();
    if (res?.tests) setTests(res.tests);
    return res;
  }, [setTests]);

  const keep = useCallback((questions: KeepItem[]) => write("/quality/tests", "POST", { questions }), [write]);
  const run = useCallback(() => write("/quality/tests/run", "POST", {}), [write]);
  const setExpected = useCallback((id: number, page: PageRef) => write(`/quality/tests/${id}`, "PUT", { expected_url: page.url }), [write]);

  const remove = useCallback(async (id: number) => {
    await apiFetch(`/quality/tests/${id}`, { method: "DELETE" });
    changed();
    await load(true);
  }, [load]);

  const dismiss = useCallback(async (questions: KeepItem[]) => {
    await apiFetch("/quality/tests/dismiss", { method: "POST", body: JSON.stringify({ questions }) });
    invalidateApiCache("/quality");
  }, []);

  const reviewed = useCallback(async (source: StaleSource) => {
    const res = await apiFetch<{ sources: StaleSource[] }>("/quality/stale/reviewed", { method: "POST", body: JSON.stringify({ urls: [source.url] }) });
    invalidateApiCache("/quality");
    if (alive.current && Array.isArray(res?.sources)) {
      setData((prev) => (prev ? { ...prev, stale: { ...prev.stale, sources: res.sources } } : prev));
    }
  }, []);

  return { data, loading, failed, reload: load, keep, run, setExpected, remove, dismiss, reviewed };
}

/** The suggested questions, read when the section shows and after the list changes (`version`). */
export function useSuggestions(enabled: boolean, version: number) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) { setItems([]); setLoading(false); return; }
    let live = true;
    setLoading(true);
    setFailed(false);
    apiFetch<{ suggestions: Suggestion[] }>("/quality/tests/suggestions", { cache: "reload" }).then(
      (res) => { if (live) setItems(Array.isArray(res?.suggestions) ? res.suggestions : []); },
      () => { if (live) setFailed(true); },
    ).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [enabled, version]);
  const drop = useCallback((question: string) => setItems((prev) => prev.filter((s) => s.question !== question)), []);
  return { items, loading, failed, drop };
}

/** The pages a question can expect, by title or address. */
export async function searchPages(q: string, signal?: AbortSignal): Promise<PageRef[]> {
  const query = q.trim();
  const res = await apiFetch<{ pages: PageRef[] }>(`/quality/pages?limit=30${query ? `&q=${encodeURIComponent(query)}` : ""}`, { signal });
  return Array.isArray(res?.pages) ? res.pages : [];
}
