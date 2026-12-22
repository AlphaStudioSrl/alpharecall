/**
 * Keep object identity across polls.
 *
 * A poll parses fresh JSON every time, so an unchanged list arrives as new
 * objects: every row re-renders and every effect keyed on them runs again.
 * These hand back the previous object where nothing changed, and the previous
 * array itself when no row did, so React bails out of the update.
 */

/**
 * Same content, for API records (plain objects, arrays and primitives). Memoised
 * rows compare with it too, so an unchanged row does not render again.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    const other = b as unknown[];
    if (a.length !== other.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameData(a[i], other[i])) return false;
    return true;
  }
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(right, key) || !sameData(left[key], right[key])) return false;
  }
  return true;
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
