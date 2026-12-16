import { apiFetch, peekGet } from "./api";
import { getConfig } from "./config";
import { navCacheOff, onGetRequested, staleGet } from "./get-memory";
import { rateLimitedUntil } from "./rate-limit";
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

/** Start loading the chunk of a leaf ("inbox/contatti") and what the page reads when it opens. Never throws. */
export function prefetchLeaf(leafId: string): void {
  if (!leafId) return;
  try {
    warmLeafOnIntent(leafId);
  } catch {
    // The page asks for its data itself when it opens.
  }
  if (!prefetcher) return;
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

/* ------------------------------------------------------------------ */
/*  The data a page reads when it opens                                */
/* ------------------------------------------------------------------ */

/**
 * A page whose chunk is there still opened on a skeleton: its first requests
 * left only when it mounted, each a full WordPress boot. The same GETs are
 * now sent ahead (on the same intent as the chunk, and a few while the
 * landing page is idle), through apiFetch: the page's own request then joins
 * the one in flight or finds its answer in lib/get-memory, and the hooks that
 * read it (staleGet) render the rows on their first frame.
 *
 * Which GETs: the ones the page asked for the last time it opened in this
 * browser (learned below, kept in localStorage), else DEFAULT_GETS for the
 * pages opened most. Never a path in NEVER_WARM, never one record's address.
 */

/**
 * What these pages ask for when they open with no filter, for a browser that
 * has not opened them yet. The strings are the hooks' own (use-conversations
 * serverQuery, use-conversions-data CONVERSIONS_FIRST_PAGES, use-documents
 * DOCUMENTS_PATH); src/__tests__/admin/page-prefetch.test.ts fails when one
 * drifts. Written out here because importing the hooks would pull the pages'
 * code into the shell's chunk.
 */
const FIRST_PAGE = "limit=100&offset=0&with_total=1&with_counts=1";
export const DEFAULT_GETS: Record<string, string[]> = {
  // usePeople's first page on the landing view (people-page.tsx starts on Da gestire).
  "inbox/persone": ["/people?view=attention&limit=50&offset=0"],
  "richieste/elenco": [
    `/tools/leads?${FIRST_PAGE}`,
    `/tools/appointments?${FIRST_PAGE}`,
    `/contact-submissions?${FIRST_PAGE}`,
    `/feedback?${FIRST_PAGE}`,
    `/tools/escalations?${FIRST_PAGE}`,
  ],
  "assistente/contenuti": ["/documents?limit=200", "/knowledge/stats"],
};

/**
 * Reads that are not a page's content, or that the server takes note of:
 * the support panel (its poll records what the owner has seen), the plan and
 * its usage (always asked when shown), the shell's own polls.
 */
const NEVER_WARM = /^\/(support-chat|license|billing|quota|bootstrap|ui-prefs|ingestion|quality\/summary|team\/(presence|alerts|targets))(\/|\?|$)/;
/** One record ("/chat-threads/2402", "/cases/by-conversation/7"): the deep link's, not the page's. */
const ONE_RECORD = /\/\d+(\/|\?|$)/;

/** A page's requests are the GETs of this long after it opened. */
const LEARN_WINDOW_MS = 2500;
const MAX_PER_LEAF = 8;
const STORE_KEY = "ar-nav-gets";

export function warmable(path: string): boolean {
  return !NEVER_WARM.test(path) && !ONE_RECORD.test(path.split("?")[0]);
}

function storeScope(): string {
  try {
    const config = getConfig();
    return `${config?.siteUrl ?? ""}|${config?.settings?.tenant_id ?? ""}|${config?.currentUser?.id ?? ""}`;
  } catch {
    return "";
  }
}

let learned: Record<string, string[]> | null = null;

const routeOf = (path: string): string => path.split("?")[0];

/**
 * What is written to the browser's storage: addresses without their query
 * string. A query can carry what someone typed (a search in Messaggi asked
 * for in the page's first moments), and localStorage outlives the session.
 * A request with no query is kept as it is; one with a query is kept only
 * when its route is one of the page's DEFAULT_GETS, which `fromStore` gives
 * its known query back. Any other queried request is learned for this page
 * load only: stored bare, it would be warmed as a request the page never makes.
 */
function forStore(leaf: string, paths: string[]): string[] {
  const defaults = (DEFAULT_GETS[leaf] ?? []).map(routeOf);
  const routes = paths.filter((path) => !path.includes("?") || defaults.includes(routeOf(path))).map(routeOf);
  return [...new Set(routes)];
}

/** The stored routes as requests again. An entry with a query (a store written before) is treated like a new one. */
function fromStore(leaf: string, kept: string[]): string[] {
  const defaults = DEFAULT_GETS[leaf] ?? [];
  const paths = forStore(leaf, kept).map((route) => defaults.find((path) => routeOf(path) === route) ?? route);
  return paths.filter(warmable).slice(0, MAX_PER_LEAF);
}

function readLearned(): Record<string, string[]> {
  if (learned) return learned;
  learned = {};
  try {
    const kept = JSON.parse(localStorage.getItem(STORE_KEY) || "null") as { scope?: string; leaves?: Record<string, unknown> } | null;
    if (kept && kept.scope === storeScope() && kept.leaves && typeof kept.leaves === "object") {
      for (const [leaf, paths] of Object.entries(kept.leaves)) {
        if (!Array.isArray(paths)) continue;
        const restored = fromStore(leaf, paths.filter((p): p is string => typeof p === "string"));
        if (restored.length) learned[leaf] = restored;
      }
    }
  } catch {
    // Unreadable or no storage: the defaults.
  }
  return learned;
}

function saveLearned(): void {
  try {
    const leaves: Record<string, string[]> = {};
    for (const [leaf, paths] of Object.entries(learned ?? {})) {
      const routes = forStore(leaf, paths);
      if (routes.length) leaves[leaf] = routes;
    }
    localStorage.setItem(STORE_KEY, JSON.stringify({ scope: storeScope(), leaves }));
  } catch {
    // Storage full or unavailable: learned for this page load only.
  }
}

let opened: { leaf: string; until: number; paths: string[] } | null = null;
let lastLeaf = "";
let warming = false;
let listening = false;

function noteGet(path: string): void {
  // The warm-up's own requests are not the page's.
  if (warming || !opened || Date.now() > opened.until) return;
  if (!warmable(path) || opened.paths.includes(path) || opened.paths.length >= MAX_PER_LEAF) return;
  opened.paths.push(path);
}

/**
 * A leaf is on screen (app.tsx, as it renders the page): the GETs asked for in
 * the next moments are what this page reads when it opens. Called on every
 * render; only a change of leaf starts a new record.
 */
export function leafOpened(leafId: string): void {
  if (leafId === lastLeaf) return;
  lastLeaf = leafId;
  if (navCacheOff()) return;
  if (!listening) {
    listening = true;
    onGetRequested(noteGet);
  }
  const record = { leaf: leafId, until: Date.now() + LEARN_WINDOW_MS, paths: [] as string[] };
  opened = record;
  window.setTimeout(() => {
    if (opened === record) opened = null;
    // A page that asked for nothing (its chunk was late, or it was all in
    // memory and unmounted) teaches nothing: what was known stays.
    if (!record.paths.length) return;
    const known = readLearned();
    if (JSON.stringify(known[leafId]) === JSON.stringify(record.paths)) return;
    known[leafId] = record.paths;
    saveLearned();
  }, LEARN_WINDOW_MS + 50);
}

/** The GETs `leafId` asks for when it opens: learned in this browser, else the defaults. */
export function leafGets(leafId: string): string[] {
  const known = readLearned()[leafId];
  return known?.length ? known : DEFAULT_GETS[leafId] ?? [];
}

/** Warming is off: the browser saves data, the tab is hidden, or the switch is off. */
function mayWarm(): boolean {
  return !navCacheOff() && !saveDataRequested() && (typeof document === "undefined" || document.visibilityState !== "hidden");
}

/**
 * Ask for one GET ahead of the page. Resolves true when a request was sent,
 * false when there was nothing to do: the answer is in flight, or remembered
 * (the page shows it and asks again itself), or the path is cooling down
 * after a 429. Never rejects.
 */
export async function warmGet(path: string): Promise<boolean> {
  try {
    if (!warmable(path) || rateLimitedUntil(path)) return false;
    if (peekGet(path) || staleGet(path) !== null) return false;
    warming = true;
    let pending: Promise<unknown>;
    try {
      pending = apiFetch(path);
    } finally {
      warming = false;
    }
    await pending.catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/** The GETs of `leafId` that are neither remembered nor in flight. */
export function coldGets(leafId: string): string[] {
  try {
    return leafGets(leafId).filter((path) => warmable(path) && !rateLimitedUntil(path) && !peekGet(path) && staleGet(path) === null);
  } catch {
    return [];
  }
}

/** A pointer crossing the menu rests on one item: only that one is warmed. */
const INTENT_REST_MS = 90;
let intentTimer = 0;

/**
 * Hover, focus or touch on a link to `leafId`: send what the page will ask
 * for, together (the click would send the same requests a moment later).
 */
export function warmLeafOnIntent(leafId: string): void {
  if (leafId === lastLeaf || !mayWarm()) return;
  window.clearTimeout(intentTimer);
  intentTimer = window.setTimeout(() => {
    if (!mayWarm()) return;
    for (const path of coldGets(leafId)) void warmGet(path);
  }, INTENT_REST_MS);
}

/** The most GETs one load of the dashboard sends ahead while idle. */
export const IDLE_WARM_MAX = 8;
let idleLeft = IDLE_WARM_MAX;

/**
 * The idle warm-up's list: the cold GETs of `leafIds` in order, at most what
 * is left of IDLE_WARM_MAX. app.tsx sends them one at a time (warmIdle),
 * each in an idle period.
 */
export function idleWarmList(leafIds: string[]): string[] {
  if (!mayWarm()) return [];
  const list: string[] = [];
  for (const leafId of leafIds) {
    for (const path of coldGets(leafId)) {
      if (list.length >= idleLeft) break;
      if (!list.includes(path)) list.push(path);
    }
  }
  return list;
}

/**
 * One GET of the idle list. Not sent when the tab went to the background
 * meanwhile, or when this load of the dashboard has sent its eight.
 */
export async function warmIdle(path: string): Promise<boolean> {
  if (idleLeft <= 0 || !mayWarm()) return false;
  idleLeft -= 1;
  const sent = await warmGet(path);
  if (!sent) idleLeft += 1;
  return sent;
}

/** Forget what was learned (tests). */
export function resetLeafGets(): void {
  learned = null;
  opened = null;
  lastLeaf = "";
  idleLeft = IDLE_WARM_MAX;
  window.clearTimeout(intentTimer);
}
