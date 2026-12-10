import { useState, useCallback, useEffect, useRef } from "react";
import { apiFetch } from "../lib/api";
import { useApp } from "../app-context";
import { postBulk, type BulkResult } from "../components/shared/bulk-select";

interface ToolItem {
  id: string;
  [key: string]: unknown;
}

type ToolType = "appointments" | "leads" | "escalations" | "products";

interface ToolsState {
  appointments: ToolItem[];
  leads: ToolItem[];
  escalations: ToolItem[];
  products: ToolItem[];
  loading: Record<ToolType, boolean>;
  /** How many records the API holds (appointments and leads: the bulk "all N"); null when not reported. */
  totals: Record<ToolType, number | null>;
}

/** The tables whose records can be deleted (and so selected for bulk delete). */
const COUNTED: ToolType[] = ["appointments", "leads"];

export function useTools() {
  const { settings } = useApp();
  const [state, setState] = useState<ToolsState>({
    appointments: [],
    leads: [],
    escalations: [],
    products: [],
    loading: {
      appointments: false,
      leads: false,
      escalations: false,
      products: false,
    },
    totals: { appointments: null, leads: null, escalations: null, products: null },
  });

  const stateRef = useRef(state);
  stateRef.current = state;

  const loadTool = useCallback(
    async (type: ToolType) => {
      if (!settings.tenant_id) return;
      setState((prev) => ({
        ...prev,
        loading: { ...prev.loading, [type]: true },
      }));
      try {
        const counted = COUNTED.includes(type);
        const result = await apiFetch<ToolItem[] | { items: ToolItem[]; total?: number }>(
          `/tools/${type}?limit=50${counted ? "&with_total=1" : ""}`,
          // After a bulk delete the table is read again: not from the short GET cache.
          { cache: "reload" }
        );
        const items = Array.isArray(result)
          ? result
          : Array.isArray((result as { items?: ToolItem[] })?.items)
            ? (result as { items: ToolItem[] }).items
            : [];
        const total = !Array.isArray(result) && typeof result?.total === "number" ? result.total : null;
        setState((prev) => ({
          ...prev,
          [type]: items,
          loading: { ...prev.loading, [type]: false },
          totals: { ...prev.totals, [type]: total },
        }));
      } catch {
        setState((prev) => ({
          ...prev,
          [type]: [],
          loading: { ...prev.loading, [type]: false },
        }));
      }
    },
    [settings.tenant_id]
  );

  const loadAll = useCallback(async () => {
    await Promise.all([
      loadTool("appointments"),
      loadTool("leads"),
      loadTool("escalations"),
      loadTool("products"),
    ]);
  }, [loadTool]);

  const deleteItem = useCallback(
    async (type: ToolType, id: string) => {
      await apiFetch(`/tools/${type}/${id}`, { method: "DELETE" });
      setState((prev) => ({
        ...prev,
        [type]: prev[type].filter((item) => item.id !== id),
        totals: { ...prev.totals, [type]: prev.totals[type] === null ? null : Math.max(0, prev.totals[type]! - 1) },
      }));
    },
    []
  );

  /**
   * Delete many appointments or leads (POST /requests/bulk-delete, the same
   * route as Richieste): the picked rows, or every record of the table
   * (`all`). The rows leave at once; the ones the server kept come back.
   */
  const deleteMany = useCallback(
    async (type: "appointments" | "leads", ids: string[], all: boolean): Promise<BulkResult> => {
      const kind = type === "appointments" ? "appointment" : "lead";
      const touched = new Set(ids.map(String));
      const before = stateRef.current[type];
      setState((prev) => ({ ...prev, [type]: prev[type].filter((item) => !touched.has(String(item.id))) }));
      let result: BulkResult;
      try {
        result = all
          ? await postBulk("/requests/bulk-delete", {}, { filter: { kinds: [kind] }, verb: "delete" })
          : await postBulk("/requests/bulk-delete", {}, { field: "items", rows: ids.map((id) => ({ kind, id: Number(id) })) }, (r) => r.id);
      } catch (error) {
        setState((prev) => ({ ...prev, [type]: before }));
        throw error;
      }
      const failed = new Set(result.failed.map((f) => String(f.id)));
      setState((prev) => ({
        ...prev,
        [type]: before.filter((item) => !touched.has(String(item.id)) || failed.has(String(item.id))),
        totals: { ...prev.totals, [type]: prev.totals[type] === null ? null : Math.max(0, prev.totals[type]! - result.done) },
      }));
      if (all) await loadTool(type);
      return result;
    },
    [loadTool]
  );

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  return { ...state, loadTool, loadAll, deleteItem, deleteMany };
}
