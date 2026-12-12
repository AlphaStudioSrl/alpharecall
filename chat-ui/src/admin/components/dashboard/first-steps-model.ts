/**
 * The first steps on Oggi: what a new owner does after the setup, as rows that
 * tick from real actions. They replace the section tours. Pure rules; the
 * state is kept by the plugin (AlphaRecall_Settings::first_steps) and held in
 * the app context.
 */

/** Steps the owner ticks by doing them. The site being read and the assistant being configured are read from the site. */
export const FIRST_STEP_KEYS = ["prova", "site", "notifications", "reply"] as const;
export type FirstStepKey = (typeof FIRST_STEP_KEYS)[number];

export interface FirstStepsState {
  /** step => unix time it was done */
  done: Partial<Record<FirstStepKey, number>>;
  hidden: boolean;
}

export type FirstRowKey = "read" | "configured" | FirstStepKey;

export interface FirstRow {
  key: FirstRowKey;
  done: boolean;
  /** Nothing the owner can do now: it happens with the first chat handed to a person. */
  waiting: boolean;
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
  const step = (key: FirstStepKey, waiting = false): FirstRow => {
    const done = Boolean(state.done[key]);
    return { key, done, waiting: waiting && !done };
  };
  return [
    { key: "read", done: siteRead, waiting: false },
    // The setup ends with the assistant configured: this row is the head start.
    { key: "configured", done: true, waiting: false },
    step("prova"),
    ...(hasSite ? [step("site")] : []),
    step("notifications"),
    step("reply", true),
  ];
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
