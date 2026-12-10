import { useState, useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/admin/lib/api";
import { useApp } from "@/admin/app-context";
import { postBulk, type BulkResult } from "@/admin/components/shared/bulk-select";

export interface Visitor {
  id: number;
  /** Null for anonymous visitors (the API hides its internal placeholder address). */
  email: string | null;
  /** An address the visitor typed without proving they own it. */
  unverified_email?: string | null;
  display_name?: string | null;
  avatar_url?: string | null;
  wp_user_id?: number | null;
  is_banned: boolean;
  ban_reason?: string | null;
  notification_consent?: boolean;
  notes?: string | null;
  last_seen_at?: string | null;
  created_at: string;
  thread_count?: number;
}

const PAGE = 100;

function collection(res: unknown): Visitor[] {
  const items = Array.isArray(res)
    ? res
    : (res as Record<string, unknown>)?.items ?? (res as Record<string, unknown>)?.data ?? [];
  return Array.isArray(items) ? (items as Visitor[]) : [];
}

function totalOf(res: unknown): number | null {
  const total = Number((res as { total?: unknown } | null)?.total);
  return Number.isFinite(total) ? total : null;
}

/**
 * One page of Contatti (`/visitors` pages by offset, newest activity first).
 * Only people who wrote: the widget registers a visitor on load, and those
 * who never sent a message are not contacts ("Chat 0" rows and an inflated
 * "N persone hanno scritto"). An older backend ignores `has_chats`.
 */
export async function fetchVisitorPage(search: string | undefined, offset: number, limit = PAGE) {
  const params = new URLSearchParams({ limit: String(limit), has_chats: "true" });
  if (offset) params.set("offset", String(offset));
  if (search) params.set("search", search);
  const res = await apiFetch<unknown>(`/visitors?${params.toString()}`);
  return { items: collection(res), total: totalOf(res) };
}

export function useVisitors() {
  const { t } = useApp();
  const [visitors, setVisitors] = useState<Visitor[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The list itself shows an empty state on failure (the endpoint may be
  // missing on old backends); `failed` lets the page offer a retry instead.
  const [failed, setFailed] = useState(false);
  const [total, setTotal] = useState<number | null>(null);
  const query = useRef<string | undefined>(undefined);
  const version = useRef(0);

  const load = useCallback(async (searchQuery?: string) => {
    const run = ++version.current;
    query.current = searchQuery;
    setLoading(true);
    setError(null);
    setFailed(false);
    try {
      const page = await fetchVisitorPage(searchQuery, 0);
      if (run !== version.current) return;
      setVisitors(page.items);
      setTotal(page.total);
    } catch {
      if (run !== version.current) return;
      // Silently show empty state — endpoint may not be available yet
      setVisitors([]);
      setTotal(null);
      setFailed(true);
    } finally {
      if (run === version.current) setLoading(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    const run = version.current;
    setLoadingMore(true);
    try {
      const page = await fetchVisitorPage(query.current, visitors.length);
      if (run !== version.current) return;
      setVisitors((prev) => [...prev, ...page.items.filter((v) => !prev.some((p) => p.id === v.id))]);
      if (page.total !== null) setTotal(page.total);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("inboxPage.errors.morePeople"));
    } finally {
      setLoadingMore(false);
    }
  }, [visitors.length, t]);

  /** Replace one row in place (after a rectify, or a fresh GET /visitors/{id}). */
  const patchVisitor = useCallback((id: number, patch: Partial<Visitor>) => {
    setVisitors((prev) => prev.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  }, []);

  const removeVisitor = useCallback((id: number) => {
    setVisitors((prev) => prev.filter((v) => v.id !== id));
    setTotal((n) => (n === null ? n : Math.max(0, n - 1)));
  }, []);

  const banVisitor = useCallback(
    async (id: number, reason?: string) => {
      try {
        await apiFetch(`/visitors/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_banned: true, ban_reason: reason || null }),
        });
        setVisitors((prev) =>
          prev.map((v) =>
            v.id === id ? { ...v, is_banned: true, ban_reason: reason } : v
          )
        );
        toast.warning(t("toast.visitorBanned") || "Visitor banned");
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : t("inboxPage.errors.ban"));
        return false;
      }
    },
    [t]
  );

  const unbanVisitor = useCallback(
    async (id: number) => {
      try {
        await apiFetch(`/visitors/${id}`, {
          method: "PATCH",
          body: JSON.stringify({ is_banned: false, ban_reason: null }),
        });
        setVisitors((prev) =>
          prev.map((v) =>
            v.id === id
              ? { ...v, is_banned: false, ban_reason: undefined }
              : v
          )
        );
        toast.success(t("toast.visitorUnbanned") || "Visitor unbanned");
        return true;
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : t("inboxPage.errors.unban")
        );
        return false;
      }
    },
    [t]
  );

  /**
   * Block, unblock or erase (GDPR) many contacts in one request per batch, or
   * every contact matching `filter` (the search, as the list sends it). The
   * loaded rows change at once; the ones the server did not change go back.
   */
  const visitorsRef = useRef<Visitor[]>([]);
  visitorsRef.current = visitors;
  const bulkVisitors = useCallback(
    async (action: "ban" | "unban" | "erase", ids: number[], filter?: Record<string, unknown>, reason?: string): Promise<BulkResult> => {
      const touched = new Set(ids);
      const before = visitorsRef.current.filter((v) => touched.has(v.id));
      const patch = (v: Visitor): Visitor | null => {
        if (action === "erase") return null;
        return action === "ban" ? { ...v, is_banned: true, ban_reason: reason || v.ban_reason } : { ...v, is_banned: false };
      };
      setVisitors((prev) => prev.flatMap((v) => {
        if (!touched.has(v.id)) return [v];
        const next = patch(v);
        return next ? [next] : [];
      }));
      const restore = (failed: Set<number>) => {
        if (!failed.size) return;
        setVisitors((prev) => {
          const back = prev.map((v) => (failed.has(v.id) ? before.find((b) => b.id === v.id) ?? v : v));
          const missing = before.filter((b) => failed.has(b.id) && !prev.some((v) => v.id === b.id));
          return missing.length ? [...back, ...missing] : back;
        });
      };
      let result: BulkResult;
      try {
        if (action === "erase") {
          result = await postBulk("/gdpr/visitors/bulk-erase", {}, filter ? { filter, verb: "erase" } : { field: "ids", rows: ids });
        } else {
          result = await postBulk("/visitors/bulk", { action, ...(action === "ban" && reason ? { ban_reason: reason } : {}) }, filter ? { filter, verb: "update" } : { field: "ids", rows: ids });
        }
      } catch (error) {
        restore(touched);
        throw error;
      }
      const failed = new Set(result.failed.map((f) => Number(f.id)));
      restore(failed);
      if (action === "erase" && !filter) {
        const gone = ids.filter((id) => !failed.has(id)).length;
        setTotal((n) => (n === null ? n : Math.max(0, n - gone)));
      }
      // "All N" reached contacts that are not loaded: read the list again.
      if (filter) void load(query.current);
      return result;
    },
    [load]
  );

  useEffect(() => {
    void load();
  }, [load]);

  return {
    visitors, loading, loadingMore, error, failed, search, setSearch, load, loadMore,
    total, hasMore: total !== null && visitors.length < total,
    banVisitor, unbanVisitor, patchVisitor, removeVisitor, bulkVisitors,
  };
}

/** A single visitor (Ctrl K deep links, the inbox context panel). */
export async function fetchVisitor(id: number): Promise<Visitor | null> {
  const res = await apiFetch<Visitor>(`/visitors/${encodeURIComponent(String(id))}`);
  return res && typeof res === "object" && "id" in res ? res : null;
}
