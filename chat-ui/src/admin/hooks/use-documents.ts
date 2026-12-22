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

const PAGE_SIZE = 200;

/** The first page of the list Contenuti reads when it opens (lib/page-prefetch warms it). */
export const DOCUMENTS_PATH = "/documents?limit=200";

const pagePath = (offset: number) => (offset ? `${DOCUMENTS_PATH}&offset=${offset}` : DOCUMENTS_PATH);

function asDocuments(res: unknown): IndexedDocument[] {
  return (Array.isArray(res) ? res : (res as Record<string, unknown> | null)?.items ?? []) as IndexedDocument[];
}

/** The pages of up to five minutes ago as one list, or null when the first one is gone. */
function rememberedDocuments(): IndexedDocument[] | null {
  let list: IndexedDocument[] | null = null;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const kept = staleGet<unknown>(pagePath(offset));
    if (kept === null) return list;
    const page = asDocuments(kept);
    list = [...(list ?? []), ...page];
    if (page.length < PAGE_SIZE) return list;
  }
}

/**
 * Reads every indexed source into `seen`, newest first: the library counts, searches and selects over the whole list,
 * and a paid plan holds far more than one page. A source indexed meanwhile shifts the pages, so one already read is
 * skipped; a page with nothing new ends the reading.
 */
async function readAllDocuments(seen: Map<string, IndexedDocument>): Promise<void> {
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = asDocuments(await apiFetch<unknown>(pagePath(offset)));
    const before = seen.size;
    for (const doc of page) if (!seen.has(doc.source_id)) seen.set(doc.source_id, doc);
    if (page.length < PAGE_SIZE || seen.size === before) return;
  }
}

export function useDocuments() {
  const { t } = useApp();
  // The list of up to five minutes ago, if there is one: on screen at once
  // while the first load asks again, instead of the skeleton.
  const [seed] = useState(rememberedDocuments);
  const [documents, setDocuments] = useState<IndexedDocument[]>(seed ?? []);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const quietFirst = useRef(seed !== null);

  const load = useCallback(async () => {
    if (quietFirst.current) quietFirst.current = false;
    else setLoading(true);
    setError(null);
    const read = new Map<string, IndexedDocument>();
    try {
      await readAllDocuments(read);
      setDocuments([...read.values()]);
    } catch (err) {
      const msg = errorText(err, t("toast.genericError"));
      setError(msg);
      if (read.size) {
        // A later page failed: what was read, unless a longer list is already on screen, and a word that it is not all.
        setDocuments((prev) => (prev.length > read.size ? prev : [...read.values()]));
        toast.error(msg);
      }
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
