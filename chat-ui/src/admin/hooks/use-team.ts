/**
 * Team scale (0.7.0, Business): the dashboard's side of `/team/*` (class-ar-rest-team.php).
 *
 * One store for the whole app. The presence heartbeat tells the API this person is at the
 * dashboard (what "online" means for the routing) and is also how the app learns whether the
 * site's plan has team scale: until it answers `available: true` nothing else here asks
 * anything, so every other plan pays one small request a minute and shows nothing.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { apiFetch, invalidateApiCache } from "@/admin/lib/api";
import { rateLimitedUntil } from "@/admin/lib/rate-limit";
import type {
  CaseTargets, TeamAlert, TeamMember, TeamReport, TeamSettings, TeamState,
} from "@/admin/components/team/team-model";

const HEARTBEAT_MS = 60_000;
const TARGETS_MS = 60_000;
const ALERTS_MS = 2 * 60_000;
/** Fired after a change that moves targets or alerts (a reply, a new owner, new settings). */
export const TEAM_CHANGED = "ar:team-changed";

export type RowTargets = CaseTargets & { case_id: number };

interface Store {
  available: boolean | null;
  targets: Record<string, RowTargets>;
  alerts: TeamAlert[];
}
let store: Store = { available: null, targets: {}, alerts: [] };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const snapshot = () => store;
/** A tick that falls inside a 429 cool-down of the team routes is skipped: the next one asks. */
const coolingDown = () => rateLimitedUntil("/team") > Date.now();
function set(next: Partial<Store>) {
  store = { ...store, ...next };
  for (const listener of listeners) listener();
}

async function beat(): Promise<void> {
  try {
    const res = await apiFetch<{ available?: boolean }>("/team/presence", { method: "POST", body: JSON.stringify({ online: true }) });
    const available = !!res?.available;
    if (available !== store.available) set({ available });
  } catch {
    // Offline for a moment, or a plugin without the route: the next beat asks again.
  }
}

async function loadTargets(): Promise<void> {
  try {
    const res = await apiFetch<{ available?: boolean; items?: Record<string, RowTargets> }>("/team/targets", { cache: "reload" });
    set({ targets: res?.items && typeof res.items === "object" ? res.items : {} });
  } catch {
    // The rows keep the chips they had.
  }
}

async function loadAlerts(): Promise<void> {
  try {
    const res = await apiFetch<{ items?: TeamAlert[] }>("/team/alerts", { cache: "reload" });
    set({ alerts: Array.isArray(res?.items) ? res.items : [] });
  } catch {
    // The bell keeps what it had.
  }
}

/** Mounted once by the app: the heartbeat, while this tab is the one in front. */
export function useTeamPresence(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const tick = () => { if (!document.hidden && store.available !== false && !coolingDown()) void beat(); };
    tick();
    const timer = window.setInterval(tick, HEARTBEAT_MS);
    const shown = () => { if (!document.hidden) tick(); };
    document.addEventListener("visibilitychange", shown);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", shown); };
  }, [enabled]);
}

export function useTeamAvailable(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot).available === true;
}

function usePoll(load: () => Promise<void>, everyMs: number): void {
  const available = useTeamAvailable();
  useEffect(() => {
    if (!available) return;
    if (!coolingDown()) void load();
    const again = () => { if (!document.hidden && !coolingDown()) void load(); };
    const timer = window.setInterval(again, everyMs);
    window.addEventListener(TEAM_CHANGED, again);
    return () => { window.clearInterval(timer); window.removeEventListener(TEAM_CHANGED, again); };
  }, [available, load, everyMs]);
}

/** Keeps the targets of the unresolved cases fresh: mounted once, by the inbox list. */
export function useTeamTargetsPoll(): void {
  usePoll(loadTargets, TARGETS_MS);
}

/** The targets of every unresolved case by conversation id (inbox rows, the case strip). */
export function useTeamTargets(): Record<string, RowTargets> {
  return useSyncExternalStore(subscribe, snapshot, snapshot).targets;
}

/** Keeps the bell's target alerts fresh: mounted once, by the bell (its count, rows and "read" only read). */
export function useTeamAlertsPoll(): void {
  usePoll(loadAlerts, ALERTS_MS);
}

/** Targets close to being missed, or missed, that concern this person (the bell). */
export function useTeamAlerts(): TeamAlert[] {
  return useSyncExternalStore(subscribe, snapshot, snapshot).alerts;
}

export function teamChanged(): void {
  window.dispatchEvent(new Event(TEAM_CHANGED));
}

export type MemberPatch = Pick<TeamMember, "languages" | "topics" | "auto_assign">;

/** Impostazioni > Team: the settings, the people, and the two writes. */
export function useTeamState() {
  const [state, setState] = useState<TeamState | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await apiFetch<TeamState>("/team/state", { cache: "reload" });
      if (!alive.current) return;
      setState(res);
      if (typeof res?.available === "boolean" && res.available !== store.available) set({ available: res.available });
    } catch {
      if (alive.current) setFailed(true);
    } finally {
      if (alive.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const saveSettings = useCallback(async (settings: TeamSettings): Promise<TeamState> => {
    const res = await apiFetch<TeamState>("/team/settings", { method: "PUT", body: JSON.stringify(settings) });
    invalidateApiCache("/team");
    invalidateApiCache("/cases");
    if (alive.current) setState(res);
    teamChanged();
    return res;
  }, []);

  const saveMember = useCallback(async (wpUserId: number, patch: MemberPatch): Promise<void> => {
    const res = await apiFetch<{ member: TeamMember }>(`/team/members/${wpUserId}`, { method: "PUT", body: JSON.stringify(patch) });
    invalidateApiCache("/team");
    if (!alive.current || !res?.member) return;
    setState((prev) => {
      if (!prev) return prev;
      const others = (prev.members ?? []).filter((member) => member.wp_user_id !== wpUserId);
      const before = (prev.members ?? []).find((member) => member.wp_user_id === wpUserId);
      return { ...prev, members: [...others, { ...res.member, open_cases: before?.open_cases ?? 0 }] };
    });
  }, []);

  return { state, loading, failed, reload: load, saveSettings, saveMember };
}

/** Statistiche > Team: the report of a period. `null` while loading; `available: false` on another plan. */
export function useTeamReport(from: Date, to: Date, enabled = true) {
  const [report, setReport] = useState<TeamReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "plan" | "failed">(enabled ? "loading" : "plan");
  const range = `${from.toISOString()}|${to.toISOString()}`;
  const load = useCallback(async (signal?: { cancelled: boolean }) => {
    // Not asked where the plan or the role has no team report: nothing to wait for.
    if (!enabled) {
      setReport(null);
      setStatus("plan");
      return;
    }
    setStatus("loading");
    const [start, end] = range.split("|");
    try {
      const res = await apiFetch<TeamReport>(`/team/reports?from=${encodeURIComponent(start)}&to=${encodeURIComponent(end)}`);
      if (signal?.cancelled) return;
      setReport(res);
      setStatus("ready");
    } catch (error) {
      if (signal?.cancelled) return;
      setReport(null);
      setStatus((error as { status?: number })?.status === 403 ? "plan" : "failed");
    }
  }, [range, enabled]);
  useEffect(() => {
    const signal = { cancelled: false };
    void load(signal);
    return () => { signal.cancelled = true; };
  }, [load]);
  return { report, status, reload: load };
}

/** Tests only. */
export function resetTeamStore(): void {
  store = { available: null, targets: {}, alerts: [] };
}
