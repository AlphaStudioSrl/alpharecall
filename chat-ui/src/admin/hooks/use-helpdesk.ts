import { useState, useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { apiFetch } from "../lib/api";
import { staleGet } from "../lib/get-memory";
import { postBulk, type BulkResult } from "../components/shared/bulk-select";
import { useApp } from "../app-context";
import { faqErrorText, FaqFileTooBig } from "../components/helpdesk/faq-errors";

export interface HelpdeskItem {
  id: number | string;
  question: string;
  answer: string;
  category?: string;
  category_id?: number | null;
  position?: number;
  enabled?: boolean;
  /** "generated" for answers the assistant drafted from the site, until someone reviews them. */
  source?: string | null;
  generated?: boolean;
}

/** `enabled` false (a plan without domande frequenti) asks the server nothing. */
export function useHelpdesk(enabled = true) {
  const { settings, t } = useApp();
  // The list of up to five minutes ago, if there is one: on screen at once
  // while the first load asks again, instead of the skeleton.
  const [seed] = useState(() => {
    const kept = settings.tenant_id ? staleGet<HelpdeskItem[]>("/helpdesk") : null;
    return Array.isArray(kept) ? kept : null;
  });
  const [items, setItems] = useState<HelpdeskItem[]>(seed ?? []);
  const confirmedItemsRef = useRef<HelpdeskItem[]>(seed ?? []);
  const [loading, setLoading] = useState(false);
  const quietFirst = useRef(seed !== null);
  const [error, setError] = useState<string | null>(null);
  // The callbacks keep their identity (load runs on mount); the error text reads the current language.
  const tRef = useRef(t);
  tRef.current = t;
  const tr = useCallback((key: string) => tRef.current(key), []);

  /** Set items and mark as server-confirmed state for rollback. */
  const setConfirmedItems = useCallback((next: HelpdeskItem[]) => {
    confirmedItemsRef.current = next;
    setItems(next);
  }, []);

  /** `keep`: the list stays on screen while it is read again, and when that read fails. */
  const load = useCallback(async ({ keep = false }: { keep?: boolean } = {}) => {
    if (!settings.tenant_id || !enabled) return;
    const quiet = keep || quietFirst.current;
    quietFirst.current = false;
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<HelpdeskItem[]>("/helpdesk");
      setConfirmedItems(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(faqErrorText(err, "load", tr));
      if (!keep) setConfirmedItems([]);
    } finally {
      setLoading(false);
    }
  }, [settings.tenant_id, enabled, setConfirmedItems]);

  /** `restored`: a deleted entry put back as it was (a draft stays a draft, to be reviewed). */
  const add = useCallback(
    async (question: string, answer: string, category?: string, category_id?: number | null, restored?: Pick<HelpdeskItem, "source" | "generated" | "enabled">) => {
      setError(null);
      try {
        const item = await apiFetch<HelpdeskItem>("/helpdesk", {
          method: "POST",
          body: JSON.stringify({
            question,
            answer,
            category: category || undefined,
            category_id: category_id ?? undefined,
            enabled: restored?.enabled ?? true,
            ...(restored && { source: restored.source ?? undefined, generated: restored.generated }),
          }),
        });
        if (item && item.id) {
          setItems((prev) => {
            const next = [item, ...prev];
            confirmedItemsRef.current = next;
            return next;
          });
          // The caller may link the new entry elsewhere (a resolved knowledge gap).
          return item;
        }
        await load();
        return null;
      } catch (err) {
        setError(faqErrorText(err, "add", tr));
        throw err;
      }
    },
    [load]
  );

  const update = useCallback(
    async (id: number | string, data: { question?: string; answer?: string; category?: string | null; category_id?: number | null; enabled?: boolean; source?: string }) => {
      setError(null);
      try {
        const item = await apiFetch<HelpdeskItem>(`/helpdesk/${id}`, {
          method: "PUT",
          body: JSON.stringify(data),
        });
        if (item && item.id) {
          setItems((prev) => {
            const next = prev.map((entry) => (entry.id === id ? item : entry));
            confirmedItemsRef.current = next;
            return next;
          });
        }
      } catch (err) {
        setError(faqErrorText(err, "save", tr));
        throw err;
      }
    },
    [t]
  );

  const toggleEnabled = useCallback(
    async (id: number | string, enabled: boolean) => {
      // Optimistic update
      setItems((prev) => prev.map((item) => (item.id === id ? { ...item, enabled } : item)));
      try {
        await update(id, { enabled });
        toast.success(t("toast.faqUpdated"));
      } catch {
        // Revert on failure
        setItems((prev) => prev.map((item) => (item.id === id ? { ...item, enabled: !enabled } : item)));
      }
    },
    [update]
  );

  /** `quiet`: no toast here, the caller says what happened (a discarded draft). */
  const remove = useCallback(
    async (id: number | string, { quiet = false }: { quiet?: boolean } = {}) => {
      setError(null);
      try {
        await apiFetch(`/helpdesk/${id}`, { method: "DELETE" });
        setItems((prev) => {
          const next = prev.filter((item) => item.id !== id);
          confirmedItemsRef.current = next;
          return next;
        });
        if (!quiet) toast.success(t("toast.faqDeleted"));
      } catch (err) {
        setError(faqErrorText(err, "delete", tr));
        throw err;
      }
    },
    [t]
  );

  const reorder = useCallback(
    async (reorderedItems: HelpdeskItem[]): Promise<boolean> => {
      const previous = confirmedItemsRef.current;
      setItems(reorderedItems);
      setError(null);
      try {
        await apiFetch("/helpdesk/reorder", {
          method: "POST",
          body: JSON.stringify({
            items: reorderedItems.map((item, idx) => ({ id: item.id, position: idx })),
          }),
        });
        confirmedItemsRef.current = reorderedItems;
        return true;
      } catch (err) {
        setError(faqErrorText(err, "reorder", tr));
        setItems(previous);
        return false;
      }
    },
    []
  );

  /**
   * May take minutes: the list stays readable and editable meanwhile (the button shows the job).
   * Resolves to how many questions were created (0 when the pages gave nothing new).
   */
  const generate = useCallback(async (opts?: { max_pairs?: number; max_pages?: number; overwrite?: boolean }): Promise<number> => {
    setError(null);
    try {
      const created = await apiFetch<HelpdeskItem[]>("/helpdesk/generate", {
        method: "POST",
        // The proxy waits up to 180 s for the LLM; give up shortly after so
        // the button cannot stay in "Generazione…" forever.
        signal: AbortSignal.timeout(200_000),
        body: JSON.stringify({
          max_pairs: opts?.max_pairs ?? 12,
          max_pages: opts?.max_pages ?? 6,
          overwrite: opts?.overwrite ?? false,
        }),
      });
      // The response holds only the batch just created. Without overwrite the
      // API appends to what exists, so showing the response alone made the
      // earlier FAQs look deleted until the next page load.
      await load({ keep: true });
      return Array.isArray(created) ? created.length : 0;
    } catch (err) {
      setError(faqErrorText(err, "generate", tr));
      await load({ keep: true });
      throw err;
    }
  }, [load]);

  /** Resolves to how many questions the file added (0 when all were already there). */
  const importFromFile = useCallback(
    async (file: File): Promise<number> => {
      if (file.size > 600000) {
        const tooBig = new FaqFileTooBig(600000);
        setError(faqErrorText(tooBig, "import", tr));
        throw tooBig;
      }
      setError(null);
      try {
        const text = await file.text();
        const result = await apiFetch<HelpdeskItem[]>("/helpdesk/import", {
          method: "POST",
          body: JSON.stringify({ text, source: file.name }),
        });
        // Only the entries just created come back: the list is read again, as in generate().
        await load();
        return Array.isArray(result) ? result.length : 0;
      } catch (err) {
        setError(faqErrorText(err, "import", tr));
        throw err;
      }
    },
    [load]
  );

  /**
   * Switch on or off, approve (AI drafts) or delete many entries: one
   * POST /helpdesk/bulk per 500. The rows change at once; the ones the server
   * did not change go back to what they were.
   */
  const bulk = useCallback(
    async (action: "enable" | "disable" | "approve" | "delete", ids: Array<number | string>): Promise<BulkResult> => {
      const touched = new Set(ids.map(String));
      const before = confirmedItemsRef.current;
      const change = (item: HelpdeskItem): HelpdeskItem | null => {
        if (!touched.has(String(item.id))) return item;
        if (action === "delete") return null;
        if (action === "approve") return { ...item, source: "reviewed" };
        return { ...item, enabled: action === "enable" };
      };
      setItems((prev) => prev.map(change).filter((i): i is HelpdeskItem => i !== null));
      setError(null);
      let result: BulkResult;
      try {
        result = await postBulk("/helpdesk/bulk", { action }, { field: "ids", rows: ids.map(Number) });
      } catch (err) {
        setItems(before);
        throw err;
      }
      const failed = new Set(result.failed.map((f) => String(f.id)));
      const next = before
        .map((item) => (failed.has(String(item.id)) ? item : change(item)))
        .filter((i): i is HelpdeskItem => i !== null);
      setConfirmedItems(next);
      return result;
    },
    [setConfirmedItems]
  );

  useEffect(() => {
    load();
  }, [load]);

  return { items, setItems, loading, error, setError, add, update, toggleEnabled, remove, reorder, generate, importFromFile, bulk, reload: load };
}
