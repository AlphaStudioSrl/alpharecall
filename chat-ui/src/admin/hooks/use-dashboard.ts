import { useState, useEffect, useCallback, useRef } from "react";
import { apiFetch, errorText } from "@/admin/lib/api";
import { useApp } from "@/admin/app-context";
import { asCounts, mergeSubmissionCounts, type CollectionCounts } from "@/admin/hooks/use-conversions-data";
import { publishPlanUsage } from "@/admin/lib/plan-usage";

export interface QuotaData {
  messages_used?: number;
  messages_limit?: number;
  monthly_used?: number;
  monthly_allowance?: number;
  yearly_used?: number;
  yearly_allowance?: number;
  messages_remaining?: number;
  license_tier?: string;
  plan?: string;
  trial_expired?: boolean;
}

export interface ConversationItem {
  id?: number | string;
  session_id?: string;
  query?: string;
  first_message?: string;
  input?: unknown;
  output?: unknown;
  workflow?: string;
  message_count?: number;
  created_at?: string;
  updated_at?: string;
  visitor_ip?: string;
  status?: string;
}

export interface IngestionItem {
  id?: number | string;
  status?: string;
  /** Dev fixtures only; the API sends `stats` (app/schemas.py IngestionResponse). */
  documents_count?: number;
  created_at?: string;
  completed_at?: string;
  started_at?: string;
  finished_at?: string;
  stats?: { processed_items?: number; total_items?: number; documents_uploaded?: number } | null;
  error?: string;
}

/**
 * Pages a sync read. The API has no `documents_count`: reading only it showed
 * 0 for every real run. Not `documents_uploaded` either, which counts chunks.
 */
export function ingestionPages(run: IngestionItem): number {
  const value = run.documents_count ?? run.stats?.processed_items ?? run.stats?.total_items ?? 0;
  return Number(value) || 0;
}

/** When a sync started and ended, whichever field set the payload uses. */
export function ingestionStarted(run: IngestionItem): string | undefined {
  return run.created_at ?? run.started_at;
}
export function ingestionFinished(run: IngestionItem): string | undefined {
  return run.completed_at ?? run.finished_at ?? ingestionStarted(run);
}

export interface AnalyticsEntry {
  date?: string;
  conversations?: number;
  messages?: number;
  tool_calls?: number;
  tool_name?: string;
  count?: number;
}

export interface ContentCounts {
  pages?: number;
  posts?: number;
}

export interface TenantInfo {
  id?: number;
  domain?: string;
  plan?: string;
  status?: string;
  name?: string;
}

/**
 * One row of a /tools/* or submissions collection. The API sends the whole
 * record; only `created_at` is guaranteed, the rest depends on the kind
 * (lead: email/extra, appointment: user_info/timeslot/status, submission:
 * name/type/status, feedback: rating/name, escalation: issue/status).
 */
export interface ConversionRow {
  id?: number;
  created_at: string;
  [key: string]: unknown;
}

export interface ConversionCounts {
  leads: { total: number; items: ConversionRow[] };
  appointments: { total: number; items: ConversionRow[] };
  /** Contact submissions plus escalations, as Richieste lists them. */
  submissions: { total: number; items: ConversionRow[] };
  feedback: { total: number; items: ConversionRow[] };
  /** Escalations on their own (also counted in `submissions`). */
  escalations?: { total: number; items: ConversionRow[] };
  /**
   * Records per status over the whole collections (the API's with_counts),
   * shaped like Richieste's: Oggi counts "nuove" from these with the same
   * rule as the board's Nuove column. A collection is null from an older
   * API, which leaves only the 200 rows fetched to count.
   */
  counts?: CollectionCounts;
  /**
   * Collections the last load could not read and that have no earlier rows
   * to show: empty here means unknown, not that nothing arrived.
   */
  missing?: RowsKey[];
}

export interface DashboardThread {
  id: number;
  thread_type?: string;
  title?: string | null;
  status?: string;
  created_at: string;
  last_message_at?: string | null;
  message_count?: number;
  last_message?: { content?: string; text?: string; created_at?: string } | string | null;
  last_visitor_message?: { content?: string; created_at?: string } | null;
  visitor?: { id?: number | null; display_name?: string | null; name?: string | null; email?: string | null } | null;
  visitor_id?: number | null;
}

/** What /tenants/{id}/analytics/tenant answers (the PHP payload passes it through). */
export interface AnalyticsPayload {
  analytics?: Record<string, unknown>[];
  summary?: {
    total?: number;
    by_kind?: Record<string, number>;
    tools?: Record<string, number>;
    conversions?: number;
    message_ratings?: { up?: number; down?: number } & Record<string, unknown>;
    /**
     * Open "could not answer" turns and the distinct questions behind them;
     * asks the safety filter refused are not in them but in `filtered`.
     */
    knowledge_gaps?: { open?: number; questions?: number; filtered?: number };
    /** What the spam shield set aside (still labelled): conversations, and visitor messages it sank. */
    spam_stopped?: { conversations?: number; messages?: number };
  };
}

export interface DashboardData {
  tenant?: TenantInfo;
  quota?: QuotaData;
  conversations?: ConversationItem[];
  chat_threads?: { items: DashboardThread[]; total: number };
  ingestions?: IngestionItem[];
  /** Daily rows in older payloads and the dev fixtures, the analytics envelope from the API. */
  analytics?: AnalyticsEntry[] | AnalyticsPayload;
  content_counts?: ContentCounts;
  commerce?: Record<string, unknown>;
  conversions?: ConversionCounts;
}

interface UseDashboardReturn {
  data: DashboardData | null;
  loading: boolean;
  /** Only when there is nothing to show; a failed background refresh sets `stale` instead. */
  error: string | null;
  /** The last refresh failed, whole or for a collection: what it could not read is as it was before. */
  stale: boolean;
  /** When `data` was last read whole (ms), null before the first load. */
  updatedAt: number | null;
  /** `refresh(true)` goes past the 15s caches to the server. */
  refresh: (force?: boolean) => void;
}

/**
 * Cache the last payload at module scope rather than in a ref.
 *
 * Switching tabs unmounts the whole page, so a useRef-based TTL was destroyed
 * every time and coming back to the dashboard refired /dashboard plus four
 * /tools/* requests -- each proxied through WordPress to the remote API. That
 * round trip is what made navigation feel slow. Module scope survives the
 * unmount, so returning to a tab within the TTL paints instantly from cache
 * and then revalidates.
 */
const CACHE_TTL_MS = 15000;

/**
 * The collections Oggi and Statistiche read, newest first. The bell asks for
 * the latest rows of the same collections: while these are in flight or
 * fresh it reads them instead of sending its own five requests (see
 * use-notifications.ts), so these URLs are its to share.
 */
export const DASHBOARD_ROWS = {
  leads: "/tools/leads?limit=200&with_total=1&with_counts=1",
  appointments: "/tools/appointments?limit=200&with_total=1&with_counts=1",
  submissions: "/contact-submissions?limit=200&with_total=1&with_counts=1",
  feedback: "/feedback?limit=200&with_total=1&with_counts=1",
  escalations: "/tools/escalations?limit=200&with_total=1&with_counts=1",
} as const;
type RowsKey = keyof typeof DASHBOARD_ROWS;
interface RowsSlice {
  items: ConversionRow[];
  total: number;
  counts: ReturnType<typeof asCounts>;
}
let cachedData: DashboardData | null = null;
let cachedAt = 0;
let cachedTenant = "";
/** False when a collection of `cachedData` could not be read: shown as stale and never served as fresh. */
let cachedWhole = true;
/** The last answer of each collection: a request that fails keeps it instead of reading as "nothing". */
let lastRows: Partial<Record<RowsKey, RowsSlice>> = {};
let lastRowsTenant = "";

/** A collection's answer: with_total=1 gives {items, total}, an older API a bare array. */
function rowsSlice(value: unknown): RowsSlice {
  if (Array.isArray(value)) return { items: value as ConversionRow[], total: value.length, counts: null };
  const obj = (value ?? {}) as { items?: unknown; total?: unknown; counts?: unknown };
  const items = Array.isArray(obj.items) ? (obj.items as ConversionRow[]) : [];
  return { items, total: typeof obj.total === "number" ? obj.total : items.length, counts: asCounts(obj.counts) };
}

/** Oggi reads on up to here, as Agenda does (READ_ON_MAX). */
const APPOINTMENTS_MAX = 2000;
const APPOINTMENTS_PAGE = 500;
const toConfirm = (status: unknown) => String(status || "scheduled") === "scheduled";

/**
 * The bookings, newest made first as the API lists them. One made long ago for tomorrow is past the first
 * page: read on while the counts say some still to confirm are not here. An older API sends no counts and
 * leaves the first page alone; a later page that fails leaves what was read.
 */
async function appointmentRows(live: RequestInit): Promise<RowsSlice> {
  const first = rowsSlice(await apiFetch<unknown>(DASHBOARD_ROWS.appointments, live));
  const wanted = (first.counts ?? []).reduce((sum, row) => sum + (toConfirm(row.status) ? row.count : 0), 0);
  const items = [...first.items];
  const seen = new Set(items.map((row) => row.id));
  let found = items.filter((row) => toConfirm(row.status)).length;
  while (found < wanted && items.length < Math.min(first.total, APPOINTMENTS_MAX)) {
    const page = await apiFetch<unknown>(`/tools/appointments?limit=${APPOINTMENTS_PAGE}&offset=${items.length}&with_total=1`, live)
      .then(rowsSlice, () => null);
    const fresh = (page?.items ?? []).filter((row) => !seen.has(row.id));
    if (!fresh.length) break;
    for (const row of fresh) {
      seen.add(row.id);
      items.push(row);
    }
    found += fresh.filter((row) => toConfirm(row.status)).length;
  }
  return { ...first, items };
}

export function useDashboard(): UseDashboardReturn {
  const { settings, updateSettings, t } = useApp();
  // The load keeps its identity; the error sentence reads the current language.
  const tRef = useRef(t);
  tRef.current = t;
  // The tenant settings on hand, to tell whether a fresh copy changes anything.
  const tenantSettingsRef = useRef(settings.tenant_settings);
  tenantSettingsRef.current = settings.tenant_settings;
  // Seed from cache so the first paint after a tab switch has content.
  const seed = cachedTenant === settings.tenant_id ? cachedData : null;
  const [data, setData] = useState<DashboardData | null>(seed);
  const [loading, setLoading] = useState(!seed);
  const [error, setError] = useState<string | null>(null);
  // A background refresh that fails keeps the last payload on screen and
  // only flags it; the error state is for when there is nothing to show.
  const [stale, setStale] = useState(Boolean(seed) && !cachedWhole);
  const fetchedAtRef = useRef(seed ? cachedAt : 0);
  const wholeRef = useRef(cachedWhole);
  const dataRef = useRef<DashboardData | null>(seed);
  // Loads overlap (mount, the live poller's refresh(true), "riprova"): only
  // the latest one may write, or an older slow answer overwrote a newer one
  // (and the module cache) with a chat still listed as waiting.
  const loadSeq = useRef(0);

  const load = useCallback(async (force = false) => {
    if (!settings.tenant_id) {
      setData(null);
      dataRef.current = null;
      setLoading(false);
      return;
    }
    const now = Date.now();
    if (!force && wholeRef.current && fetchedAtRef.current && now - fetchedAtRef.current < CACHE_TTL_MS) {
      return;
    }
    // Only show the skeleton when there is nothing to show; a cached payload
    // stays on screen while it revalidates instead of flashing empty.
    const seq = ++loadSeq.current;
    const latest = () => seq === loadSeq.current;
    if (!cachedData || cachedTenant !== settings.tenant_id) setLoading(true);
    setError(null);
    // An explicit refresh must reach the server, not the shared GET cache in
    // lib/api -- the button exists precisely to bypass staleness.
    const live: RequestInit = force ? { cache: "reload" } : {};
    // All six at once: the collections used to wait for /dashboard, a
    // second round trip, and the bell (which shares them) waited with them.
    const collections = Promise.allSettled([
      apiFetch<unknown>(DASHBOARD_ROWS.leads, live),
      appointmentRows(live),
      apiFetch<unknown>(DASHBOARD_ROWS.submissions, live),
      apiFetch<unknown>(DASHBOARD_ROWS.feedback, live),
      apiFetch<unknown>(DASHBOARD_ROWS.escalations, live),
    ]);
    // Tenant settings keep the assistant's name and tools on Oggi in sync
    // (matches the old admin). Sent with the rest, not after the whole page
    // loaded (a serial round trip of its own), and applied only when the
    // copy differs: every new object re-renders each reader of the settings.
    void apiFetch<Record<string, unknown>>("/tenant-settings")
      .then((tenantSettings) => {
        if (!tenantSettings || typeof tenantSettings !== "object") return;
        if (JSON.stringify(tenantSettings) === JSON.stringify(tenantSettingsRef.current ?? null)) return;
        updateSettings({ tenant_settings: tenantSettings });
      })
      .catch(() => {
        // ignore tenant settings load failures
      });
    try {
      const result = await apiFetch<DashboardData>("/dashboard", live);

      // The badge must show the collection size (the API's total), not the
      // length of the page fetched for the chart buckets. A collection that
      // failed is not an empty one: it keeps its last rows, and the page
      // says it could not refresh.
      const [leadsRes, apptRes, subRes, fbRes, escRes] = await collections;
      if (!latest()) return;
      const known = lastRowsTenant === settings.tenant_id ? lastRows : {};
      const kept: Partial<Record<RowsKey, RowsSlice>> = { ...known };
      const missing: RowsKey[] = [];
      const read = (key: RowsKey, res: PromiseSettledResult<unknown>): RowsSlice => {
        if (res.status === "fulfilled") return (kept[key] = rowsSlice(res.value));
        const before = known[key];
        if (!before) missing.push(key);
        return before ?? { items: [], total: 0, counts: null };
      };
      const leads = read("leads", leadsRes);
      const appts = read("appointments", apptRes);
      const subs = read("submissions", subRes);
      const fb = read("feedback", fbRes);
      // Risultati lists escalations under "Richieste"; count them the same
      // way here or the two pages disagree on the same label.
      const escs = read("escalations", escRes);
      const whole = [leadsRes, apptRes, subRes, fbRes, escRes].every((res) => res.status === "fulfilled");
      lastRows = kept;
      lastRowsTenant = settings.tenant_id;
      result.conversions = {
        // "200 richieste da leggere" was the pending rows among the 200 fetched.
        counts: {
          leads: leads.counts,
          appointments: appts.counts,
          submissions: mergeSubmissionCounts(subs.counts, escs.counts),
          feedback: fb.counts,
        },
        leads: { total: leads.total, items: leads.items },
        appointments: { total: appts.total, items: appts.items },
        submissions: { total: subs.total + escs.total, items: [...subs.items, ...escs.items] },
        feedback: { total: fb.total, items: fb.items },
        escalations: { total: escs.total, items: escs.items },
        ...(missing.length ? { missing } : {}),
      };

      setData(result);
      dataRef.current = result;
      // The top bar's plan chip reads it from here instead of asking /quota.
      publishPlanUsage(result.quota);
      setStale(!whole);
      wholeRef.current = whole;
      if (whole || !fetchedAtRef.current) fetchedAtRef.current = now;
      cachedData = result;
      cachedAt = fetchedAtRef.current;
      cachedWhole = whole;
      cachedTenant = settings.tenant_id;
    } catch (err) {
      if (!latest()) return;
      if (dataRef.current) {
        setStale(true);
      } else {
        setData(null);
        setError(errorText(err, tRef.current("messages.dashboardError")));
      }
    } finally {
      if (latest()) setLoading(false);
    }
  }, [settings.tenant_id, updateSettings]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, error, stale, updatedAt: fetchedAtRef.current || null, refresh: load };
}
