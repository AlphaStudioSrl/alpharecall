/**
 * The first steps on Oggi: what a new owner does after the setup, as rows that
 * tick from real actions. They replace the section tours. Pure rules; the
 * state is kept by the plugin (AlphaRecall_Settings::first_steps) and held in
 * the app context.
 */

import type { SectionId } from "@/admin/lib/nav";

/**
 * Steps the owner ticks by doing them (the same list as AlphaRecall_Settings::FIRST_STEPS).
 * The site being read and the assistant being configured are read from the site.
 */
export const FIRST_STEP_KEYS = [
  "business", "prova", "widget", "site", "notifications", "reply", "requests", "stats",
] as const;
export type FirstStepKey = (typeof FIRST_STEP_KEYS)[number];

export interface FirstStepsState {
  /** step => unix time it was done */
  done: Partial<Record<FirstStepKey, number>>;
  hidden: boolean;
}

export type FirstRowKey = "read" | "configured" | FirstStepKey;
export type FirstGroupKey = "prepare" | "publish" | "follow";

/**
 * The rows in three groups, so the list never reads as ten tasks: one group is
 * open at a time. Between them the steps visit every section of the dashboard.
 */
export const FIRST_GROUPS: readonly { key: FirstGroupKey; steps: readonly FirstRowKey[] }[] = [
  { key: "prepare", steps: ["read", "configured", "business", "prova"] },
  { key: "publish", steps: ["widget", "site"] },
  { key: "follow", steps: ["notifications", "reply", "requests", "stats"] },
];

/** The section each step takes the owner to. */
const SECTION: Record<FirstRowKey, SectionId> = {
  read: "assistente",
  configured: "assistente",
  business: "assistente",
  prova: "assistente",
  widget: "widget",
  site: "widget",
  notifications: "impostazioni",
  reply: "inbox",
  requests: "richieste",
  stats: "statistiche",
};

export interface FirstRow {
  key: FirstRowKey;
  group: FirstGroupKey;
  section: SectionId;
  done: boolean;
  /** Nothing the owner can do now: it happens with the first chat handed to a person. */
  waiting: boolean;
}

export interface FirstGroup {
  key: FirstGroupKey;
  rows: FirstRow[];
  done: number;
  total: number;
  complete: boolean;
}

/** The state as the plugin sends it; anything else reads as a new site. */
export function readFirstSteps(raw: unknown): FirstStepsState {
  const value = raw && typeof raw === "object" ? (raw as { done?: unknown; hidden?: unknown }) : {};
  const stored = value.done && typeof value.done === "object" && !Array.isArray(value.done)
    ? (value.done as Record<string, unknown>)
    : {};
  const done: FirstStepsState["done"] = {};
  for (const key of FIRST_STEP_KEYS) {
    const at = Number(stored[key]);
    if (Number.isFinite(at) && at > 0) done[key] = at;
  }
  return { done, hidden: Boolean(value.hidden) };
}

export function firstRows({ state, siteRead, hasSite }: {
  state: FirstStepsState;
  /** A content sync ran and did not fail. */
  siteRead: boolean;
  /** The site's address is known, so it can be opened. */
  hasSite: boolean;
}): FirstRow[] {
  const rows: FirstRow[] = [];
  for (const group of FIRST_GROUPS) {
    for (const key of group.steps) {
      if (key === "site" && !hasSite) continue;
      // The assistant's name, tone and tools come from the pages: "configured" follows the reading.
      const done = key === "read" || key === "configured" ? siteRead : Boolean(state.done[key]);
      rows.push({ key, group: group.key, section: SECTION[key], done, waiting: (key === "reply" || key === "configured") && !done });
    }
  }
  return rows;
}

/** The rows by group, each with its count. */
export function firstGroups(rows: FirstRow[]): FirstGroup[] {
  return FIRST_GROUPS.map(({ key }) => {
    const own = rows.filter((row) => row.group === key);
    const done = own.filter((row) => row.done).length;
    return { key, rows: own, done, total: own.length, complete: own.length > 0 && done === own.length };
  }).filter((group) => group.total > 0);
}

/** The group shown open: the first with a step the owner can do now. */
export function openGroup(groups: FirstGroup[]): FirstGroupKey | null {
  return groups.find((group) => group.rows.some((row) => !row.done && !row.waiting))?.key ?? null;
}

/** The list stays while there is a step the owner can do; a row that only waits does not keep it. */
export function firstStepsShown({ isAdmin, onboardingCompleted, hidden, rows }: {
  isAdmin: boolean;
  onboardingCompleted: boolean;
  hidden: boolean;
  rows: FirstRow[];
}): boolean {
  if (!isAdmin || !onboardingCompleted || hidden) return false;
  return rows.some((row) => !row.done && !row.waiting);
}
