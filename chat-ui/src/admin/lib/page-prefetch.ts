/**
 * Warm a leaf's page chunk before it is opened.
 *
 * app.tsx owns the page loaders (each page is its own chunk) and registers
 * them here; links (NavLink) and the idle warm-up call prefetchLeaf. The
 * indirection keeps lib/ free of an import of app.tsx, which imports lib/.
 *
 * A prefetch only downloads and evaluates the module: the page renders when
 * it is opened, straight from the loaded module, without the skeleton.
 */
type Prefetcher = (leafId: string) => Promise<unknown> | void;

let prefetcher: Prefetcher | null = null;

export function registerLeafPrefetch(fn: Prefetcher | null): void {
  prefetcher = fn;
}

/** Start loading the chunk of a leaf ("inbox/contatti"). Never throws. */
export function prefetchLeaf(leafId: string): void {
  if (!prefetcher || !leafId) return;
  try {
    const pending = prefetcher(leafId);
    // A failed prefetch is retried by the real open, which shows the error.
    if (pending && typeof (pending as Promise<unknown>).catch === "function") {
      (pending as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Same: the open itself reports it.
  }
}

/** True when the visitor asked the browser to save data, or is on a 2G link. */
export function saveDataRequested(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return Boolean(connection?.saveData) || /(^|-)2g$/.test(connection?.effectiveType ?? "");
}
