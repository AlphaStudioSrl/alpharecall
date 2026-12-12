/**
 * The guided first test in Prova: after an answer, one quiet line at a time
 * shows where the next thing is (the sources, the correction, the test
 * question). Each line is shown until its action is used or it is closed, and
 * then never again in this browser. No tour: the page is never covered.
 */
import { getConfig } from "@/admin/lib/config";

export const PROVA_HINTS = ["sources", "fix", "save"] as const;
export type ProvaHint = (typeof PROVA_HINTS)[number];

/** The next line to show; a step the plan or the answer does not offer is passed over, not marked seen. */
export function nextHint(seen: ProvaHint[], can: { fix: boolean; save: boolean }): ProvaHint | null {
  for (const hint of PROVA_HINTS) {
    if (seen.includes(hint)) continue;
    if (hint === "fix" && !can.fix) continue;
    if (hint === "save" && !can.save) continue;
    return hint;
  }
  return null;
}

function storageKey(): string {
  const config = getConfig();
  return `ar-prova-hints:${config?.siteUrl ?? ""}:${config?.settings?.tenant_id ?? ""}:${config?.currentUser?.id ?? ""}`;
}

export function readSeenHints(): ProvaHint[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey()) || "[]");
    return Array.isArray(stored) ? PROVA_HINTS.filter((hint) => stored.includes(hint)) : [];
  } catch {
    return [];
  }
}

/** Marks a line as seen and answers the new list (in the hints' own order). */
export function rememberHint(hint: ProvaHint): ProvaHint[] {
  const seen = readSeenHints();
  const next = PROVA_HINTS.filter((item) => item === hint || seen.includes(item));
  try {
    localStorage.setItem(storageKey(), JSON.stringify(next));
  } catch {
    // Private mode: the line is closed for this visit only.
  }
  return next;
}
