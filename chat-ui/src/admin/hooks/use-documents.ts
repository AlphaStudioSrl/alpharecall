import { useState, useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";
import { apiFetch, errorText } from "@/admin/lib/api";
import { staleGet } from "@/admin/lib/get-memory";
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

/** The list Contenuti reads when it opens (lib/page-prefetch warms it). */
export const DOCUMENTS_PATH = "/documents?limit=200";

function asDocuments(res: unknown): IndexedDocument[] {
  return (Array.isArray(res) ? res : (res as Record<string, unknown> | null)?.items ?? []) as IndexedDocument[];
}

export function useDocuments() {
  const { t } = useApp();
  // The list of up to five minutes ago, if there is one: on screen at once
  // while the first load asks again, instead of the skeleton.
  const [seed] = useState(() => {
    const kept = staleGet<unknown>(DOCUMENTS_PATH);
    return kept === null ? null : asDocuments(kept);
  });
  const [documents, setDocuments] = useState<IndexedDocument[]>(seed ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quietFirst = useRef(seed !== null);

  const load = useCallback(async () => {
    if (quietFirst.current) quietFirst.current = false;
    else setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<unknown>(DOCUMENTS_PATH);
      setDocuments(asDocuments(res));
    } catch (err) {
      setError(errorText(err, t("toast.genericError")));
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
        const msg = errorText(err, t("toast.deleteFailed"));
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
