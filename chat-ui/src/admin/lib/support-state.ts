import { useEffect, useSyncExternalStore } from "react";
import { apiFetch } from "@/admin/lib/api";
import { usePoll } from "@/admin/lib/poll";

/**
 * What the support panel knows before the owner asks (GET /support-chat/state):
 * the site's open problems, the actions a card may offer, when a person answers
 * and an operator reply not read yet. One copy for the whole app: the top bar's
 * button polls it lightly, the panel and the bell read the same value.
 */
export type SupportActionId = "resync" | "open_plan" | "open_calendar" | "open_widget" | "open_content";
export type SupportIssueId =
  | "sync_failed" | "never_synced" | "sync_stale" | "replies_low" | "replies_exhausted" | "trial_ended"
  | "calendar_disconnected" | "widget_off" | "widget_test_mode";

export interface SupportIssue {
  id: SupportIssueId;
  severity: "critical" | "warning" | "info";
  action: SupportActionId | null;
  params: Record<string, string | number | null>;
}

export interface SupportState {
  issues: SupportIssue[];
  actions: SupportActionId[];
  site: {
    plan: string | null; replies_used: number; replies_limit: number; pages: number;
    pages_quota: number | null; sync_status: string | null; last_ok_at: string | null;
  } | null;
  reply_time: { it: string; en: string } | null;
  unseen_reply: { thread_id: number; message_id: number; name: string | null } | null;
}

/** The panel page each link action opens (lib/nav.ts leaf ids). */
export const ACTION_TARGET: Record<Exclude<SupportActionId, "resync">, string> = {
  open_plan: "impostazioni/piano",
  open_calendar: "integrazioni/integrazioni",
  open_widget: "widget/widget",
  open_content: "assistente/contenuti",
};
const KNOWN_ACTIONS = new Set<string>(["resync", ...Object.keys(ACTION_TARGET)]);
export const isSupportAction = (value: unknown): value is SupportActionId => typeof value === "string" && KNOWN_ACTIONS.has(value);

const POLL_MS = 5 * 60 * 1000;
let current: SupportState | null = null;
let inFlight: Promise<SupportState | null> | null = null;
const listeners = new Set<() => void>();

function publish(next: SupportState | null) {
  current = next;
  listeners.forEach((listener) => listener());
}

/** Read the state now. A failed read keeps the last value: the panel still opens. */
export function refreshSupportState(init?: RequestInit): Promise<SupportState | null> {
  inFlight ??= apiFetch<SupportState>("/support-chat/state", { cache: "reload", ...init })
    .then((state) => {
      publish({ ...state, issues: state.issues || [], actions: (state.actions || []).filter(isSupportAction) });
      return current;
    })
    .finally(() => { inFlight = null; });
  return inFlight;
}

/** The operator's reply was read (the panel opened that thread): no more dot, no more bell row. */
export function markSupportReplySeen(threadId: number) {
  if (current?.unseen_reply?.thread_id === threadId) publish({ ...current, unseen_reply: null });
}

export function resetSupportState() {
  publish(null);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

/**
 * The shared state. `poll` (one caller, the top bar) keeps it fresh every five minutes while the tab shows.
 * `enabled` false (anyone but an administrator: the help chat is the site owner's) reads nothing and gives null.
 */
export function useSupportState({ poll = false, enabled = true }: { poll?: boolean; enabled?: boolean } = {}): SupportState | null {
  const state = useSyncExternalStore(subscribe, () => current, () => current);
  usePoll(async ({ init }) => { await refreshSupportState(init); },
    { enabled: enabled && poll, intervalMs: POLL_MS, path: "/support-chat/state" });
  useEffect(() => {
    if (enabled && !poll && !current) void refreshSupportState().catch(() => {});
  }, [enabled, poll]);
  return enabled ? state : null;
}

/** Something the owner should look at: a problem worse than a hint, or a reply from a person. */
export function supportNeedsAttention(state: SupportState | null): boolean {
  return !!state && (!!state.unseen_reply || state.issues.some((issue) => issue.severity !== "info"));
}
