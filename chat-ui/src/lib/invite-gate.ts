import { getGatedItem, hasSessionChoice } from "@/lib/consent-storage";

/**
 * The proactive invite (teaser bubble, or auto-open without a greeting) after
 * config.autoOpenDelay seconds. No React: the launcher (src/launcher) asks
 * `inviteMayShow` to decide whether to load the app before the delay runs out.
 */

/** Session flag: the invite showed, or the visitor opened the chat, during this visit. */
export const TEASER_SESSION_KEY = () => `alpharecall_teaser_closed:${window.location.host}`;
/** When the invite last showed or was closed: 24 hours of quiet after that. */
export const TEASER_DISMISSED_KEY = () => `alpharecall_teaser_dismissed:${window.location.host}`;
export const TEASER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function inviteDelaySeconds(config: Record<string, any>): number {
  const delay = Number(config.autoOpenDelay || config.auto_open_delay || 0);
  return Number.isFinite(delay) && delay > 0 ? delay : 0;
}

/** Whether the invite could still show on this page view (the app checks the rest: open chat, slot). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function inviteMayShow(config: Record<string, any>, now = Date.now()): boolean {
  if (inviteDelaySeconds(config) <= 0) return false;
  if (hasSessionChoice(TEASER_SESSION_KEY())) return false;
  const dismissed = getGatedItem(TEASER_DISMISSED_KEY(), {
    strictlyNecessary: false,
    privacyNoticeConfigured: !!config.privacyNoticeUrl,
  });
  if (dismissed) {
    const ts = parseInt(dismissed, 10);
    if (now - ts < TEASER_COOLDOWN_MS) return false;
  }
  return true;
}
