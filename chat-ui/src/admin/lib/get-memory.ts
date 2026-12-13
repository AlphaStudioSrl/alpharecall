/**
 * What the API last answered to each GET, kept for five minutes.
 *
 * lib/api owns the requests and keeps its answers here. An answer is "fresh"
 * for 15 seconds (apiFetch serves it instead of asking again) and after that
 * it is only "remembered": apiFetch asks the server, but a page that opens
 * can show the remembered answer at once (staleGet) while its own request is
 * on the way, instead of a skeleton for data that was on screen a minute ago.
 * A write deletes what it changes (invalidateApiCache), fresh or remembered,
 * so a remembered answer is never older than the last write to its resource.
 *
 * A module of its own, without imports, like ./rate-limit: test files that
 * mock lib/api leave this empty, and a hook's staleGet answers null there.
 */
export const FRESH_MS = 15000;
export const REMEMBER_MS = 5 * 60 * 1000;
/** Entries kept at most: a long session pages through many URLs. */
const MAX_ENTRIES = 200;

interface Entry {
  at: number;
  data: unknown;
}

const answers = new Map<string, Entry>();
/**
 * What the polls (`cache: "reload"`) were answered. Apart from `answers`: a
 * poll's answer must not pass for a fresh one to the next plain GET (it never
 * did), but it is the newest the page that polled has seen, and Messaggi and
 * Richieste read their lists only this way.
 */
const polled = new Map<string, Entry>();
let scopeGuard: (() => void) | null = null;

/**
 * Hand back a copy, never the kept object.
 *
 * Callers do mutate what they get (useDashboard attaches `conversions` to the
 * /dashboard payload), and a shared reference would let one page's edit leak
 * into the next reader's data.
 */
export function copy<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch {
    return value;
  }
}

/** lib/api's check that the site, user and nonce are still the ones the answers belong to. */
export function setScopeGuard(guard: (() => void) | null): void {
  scopeGuard = guard;
}

/**
 * "ar-nav-cache" = "off" in localStorage: no remembered answers and no data
 * warm-up, the dashboard of before. For measuring (scripts/_nav-prefetch-check.mjs)
 * and for a site where it has to be ruled out.
 */
export function navCacheOff(): boolean {
  try {
    return localStorage.getItem("ar-nav-cache") === "off";
  } catch {
    return false;
  }
}

function keep(map: Map<string, Entry>, path: string, data: unknown): void {
  const now = Date.now();
  map.delete(path);
  map.set(path, { at: now, data: copy(data) });
  if (map.size <= MAX_ENTRIES) return;
  for (const [key, entry] of map) {
    if (now - entry.at >= REMEMBER_MS) map.delete(key);
  }
  // Insertion order is age order: every write re-inserts its key.
  for (const key of map.keys()) {
    if (map.size <= MAX_ENTRIES) break;
    map.delete(key);
  }
}

function read(map: Map<string, Entry>, path: string, maxAgeMs: number): Entry | undefined {
  const hit = map.get(path);
  if (!hit) return undefined;
  const age = Date.now() - hit.at;
  if (age >= REMEMBER_MS) {
    map.delete(path);
    return undefined;
  }
  return age < maxAgeMs ? hit : undefined;
}

/** Keep the answer to a plain GET. */
export function remember(path: string, data: unknown): void {
  keep(answers, path, data);
}

/** Keep the answer to a poll: for staleGet only. */
export function rememberPolled(path: string, data: unknown): void {
  keep(polled, path, data);
}

/** The answer to a plain GET no older than `maxAgeMs`, or undefined. The caller copies. */
export function recall(path: string, maxAgeMs: number): Entry | undefined {
  return read(answers, path, maxAgeMs);
}

/** Drop every answer, or those whose path starts with `prefix`. */
export function forget(prefix?: string): void {
  if (!prefix) {
    answers.clear();
    polled.clear();
    return;
  }
  for (const map of [answers, polled]) {
    for (const key of map.keys()) {
      if (key.startsWith(prefix)) map.delete(key);
    }
  }
}

/**
 * The last answer to a GET, up to five minutes old, for a page to show while
 * it asks again. Null when there is none (never asked, too old, deleted by a
 * write): the page then loads as it always did. Nothing is sent.
 *
 * Only for what a page shows and then reloads on its own. Anything that must
 * be current when read (plan usage, a poll) keeps asking apiFetch.
 */
export function staleGet<T = unknown>(path: string, maxAgeMs = REMEMBER_MS): T | null {
  if (navCacheOff()) return null;
  scopeGuard?.();
  const plain = read(answers, path, maxAgeMs);
  const poll = read(polled, path, maxAgeMs);
  const hit = plain && poll ? (poll.at >= plain.at ? poll : plain) : plain ?? poll;
  return hit ? (copy(hit.data) as T) : null;
}

let getListener: ((path: string) => void) | null = null;

/**
 * Told, synchronously, the path of every GET a caller asks apiFetch for,
 * served from memory or not. lib/page-prefetch learns from it what each page
 * reads when it opens.
 */
export function onGetRequested(listener: ((path: string) => void) | null): void {
  getListener = listener;
}

export function noteGetRequested(path: string): void {
  if (!getListener) return;
  try {
    getListener(path);
  } catch {
    // A listener's failure is not the request's.
  }
}
