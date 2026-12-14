import { getGatedItem, hasSessionChoice } from "@/lib/consent-storage";
import { siteStorageScope } from "@/lib/site-scope";

/**
 * The proactive invite (teaser bubble, or auto-open without a greeting) after
 * config.autoOpenDelay seconds. No React: the launcher (src/launcher) asks
 * `inviteMayShow` to decide whether to load the app before the delay runs out.
 */

/** Session flag: the invite showed, or the visitor opened the chat, during this visit. */
export const TEASER_SESSION_KEY = () => `alpharecall_teaser_closed:${siteStorageScope()}`;
/** When the invite last showed or was closed: 24 hours of quiet after that. */
export const TEASER_DISMISSED_KEY = () => `alpharecall_teaser_dismissed:${siteStorageScope()}`;
export const TEASER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function inviteDelaySeconds(config: Record<string, any>): number {
  const delay = Number(config.autoOpenDelay || config.auto_open_delay || 0);
  return Number.isFinite(delay) && delay > 0 ? delay : 0;
}

/**
 * True while no proactive message may show: one (the invite or a shop nudge, lib/shop-nudge) already showed
 * or the visitor opened the chat during this visit, or the last one showed or was closed under 24 hours ago.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function proactiveQuiet(config: Record<string, any>, now = Date.now()): boolean {
  if (hasSessionChoice(TEASER_SESSION_KEY())) return true;
  const dismissed = getGatedItem(TEASER_DISMISSED_KEY(), {
    strictlyNecessary: false,
    privacyNoticeConfigured: !!config.privacyNoticeUrl,
  });
  if (dismissed) {
    const ts = parseInt(dismissed, 10);
    if (now - ts < TEASER_COOLDOWN_MS) return true;
  }
  return false;
}

/** Whether the invite could still show on this page view (the app checks the rest: open chat, slot). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function inviteMayShow(config: Record<string, any>, now = Date.now()): boolean {
  return inviteDelaySeconds(config) > 0 && !proactiveQuiet(config, now);
}
