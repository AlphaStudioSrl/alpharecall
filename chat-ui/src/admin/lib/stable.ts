/**
 * Keep object identity across polls.
 *
 * A poll parses fresh JSON every time, so an unchanged list arrives as new
 * objects: every row re-renders and every effect keyed on them runs again.
 * These hand back the previous object where nothing changed, and the previous
 * array itself when no row did, so React bails out of the update.
 */

/** Same JSON content. For API records (plain data, keys in the server's order). */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/**
 * `next`, with each item replaced by the item of `prev` with the same key
 * when their content is equal. Returns `prev` itself when every position
 * holds the same item as before.
 */
export function reuseUnchanged<T>(prev: readonly T[], next: readonly T[], keyOf: (item: T) => unknown): T[] {
  if (prev === next) return prev as T[];
  const byKey = new Map<unknown, T>();
  for (const item of prev) byKey.set(keyOf(item), item);
  let same = prev.length === next.length;
  const merged = next.map((item, i) => {
    const old = byKey.get(keyOf(item));
    const kept = old !== undefined && sameData(old, item) ? old : item;
    if (same && prev[i] !== kept) same = false;
    return kept;
  });
  return same ? (prev as T[]) : merged;
}
