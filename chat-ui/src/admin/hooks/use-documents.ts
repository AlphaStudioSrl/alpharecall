import { useState, useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { apiFetch } from "@/admin/lib/api";
import { useApp } from "@/admin/app-context";
import { postBulk, type BulkResult } from "@/admin/components/shared/bulk-select";

export interface IndexedDocument {
  id: number;
  source_id: string;
  source_url: string;
  source_type: string;
  title: string;
  published_at?: string;
  updated_at?: string;
  content_hash?: string;
  chunk_count?: number;
  last_uploaded_at?: string;
  /** `language`: only for a page of a site in more than one language (Polylang). */
  meta?: { language?: { lang?: string; translations?: Record<string, unknown> } | null } | null;
}

export function useDocuments() {
  const { t } = useApp();
  const [documents, setDocuments] = useState<IndexedDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<unknown>("/documents?limit=200");
      const list = Array.isArray(res) ? res : (res as Record<string, unknown>)?.items ?? [];
      setDocuments(list as IndexedDocument[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load your documents.");
    } finally {
      setLoading(false);
    }
  }, []);

  const remove = useCallback(
    async (sourceId: string) => {
      try {
        await apiFetch(`/documents/${encodeURIComponent(sourceId)}`, {
          method: "DELETE",
        });
        setDocuments((prev) => prev.filter((d) => d.source_id !== sourceId));
        toast.success(t("toast.documentRemoved"));
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Couldn't delete the document.";
        setError(msg);
        toast.error(msg);
      }
    },
    []
  );

  /**
   * Take many sources out of the knowledge base (POST /documents/bulk-delete,
   * one request per 500). The rows leave at once; the ones the server kept
   * come back.
   */
  const docsRef = useRef<IndexedDocument[]>([]);
  docsRef.current = documents;
  const removeMany = useCallback(async (sourceIds: string[]): Promise<BulkResult> => {
    const touched = new Set(sourceIds);
    const before = docsRef.current;
    setDocuments((prev) => prev.filter((d) => !touched.has(d.source_id)));
    let result: BulkResult;
    try {
      result = await postBulk("/documents/bulk-delete", {}, { field: "source_ids", rows: sourceIds });
    } catch (error) {
      setDocuments(before);
      throw error;
    }
    const failed = new Set(result.failed.map((f) => String(f.id)));
    if (failed.size) {
      setDocuments((prev) => [...prev, ...before.filter((d) => failed.has(d.source_id) && !prev.some((p) => p.source_id === d.source_id))]);
    }
    return result;
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { documents, loading, error, remove, removeMany, refresh: load };
}
