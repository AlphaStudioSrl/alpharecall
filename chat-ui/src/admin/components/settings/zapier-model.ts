/**
 * Zapier in Impostazioni > Avanzate > Integrazioni: the shapes the API answers
 * (app/integrations/zapier_schemas.py) and what the row and its dialog say about
 * them. No React here, so the rules can be tested on their own.
 */

/** The site's Zapier account. `api_token` is there once, right after it was made. */
export interface ZapierConnection {
  status: string;
  has_api_token: boolean;
  api_token?: string | null;
  subscriptions_count: number;
  active_subscriptions_count: number;
  /** Until when the token replaced last still works (24 hours after a new one); null once it does not. */
  previous_token_expires_at?: string | null;
  last_success_at?: string | null;
  last_error_at?: string | null;
  last_error?: string | null;
  created_at: string;
  updated_at: string;
}

/** GET /integrations/zapier. */
export interface ZapierState {
  /** False: the service has not switched Zapier on, or our app is not on Zapier yet ("In arrivo"). */
  available: boolean;
  /** Where our app is on Zapier. */
  app_url: string | null;
  /** A token exists (working or paused). */
  connected: boolean;
  connection: ZapierConnection | null;
}

/** One Zap that listens: its trigger and whether it is on. Never its callback address. */
export interface ZapierZap {
  id: string;
  event_type: string;
  status: string;
  last_success_at?: string | null;
  last_error_at?: string | null;
  last_error?: string | null;
}

/** One event sent (or not) to one Zap. */
export interface ZapDelivery {
  id: number;
  subscription_id: string;
  event_type: string;
  status: string;
  attempt_count: number;
  response_status?: number | null;
  error?: string | null;
  /** Recorded as done without sending: "test" (a Prova conversation) or "unavailable". */
  skipped?: string | null;
  delivered_at?: string | null;
  created_at: string;
}

export type RowKind = "loading" | "soon" | "idle" | "on" | "paused";

export function rowKind(state: ZapierState | null): RowKind {
  if (!state) return "loading";
  if (!state.available) return "soon";
  if (!state.connected || !state.connection) return "idle";
  return state.connection.status === "enabled" ? "on" : "paused";
}

/** The triggers of the Zapier app, in the order the screen lists them; the value is the i18n key under zapier.triggers. */
const TRIGGERS: Array<[string, string]> = [
  ["lead.created", "lead"],
  ["appointment.created", "appointment"],
  ["contact.created", "contact"],
  ["escalation.created", "escalation"],
  ["case.customer_replied", "caseReply"],
];

/** The i18n key (under zapier.triggers) of an event, or null for one this screen does not know. */
export function triggerKey(eventType: string): string | null {
  return TRIGGERS.find(([event]) => event === eventType)?.[1] ?? null;
}

export interface ZapGroup {
  eventType: string;
  /** Zaps that get the event. */
  active: number;
  /** Stopped here with "Metti in pausa". */
  paused: number;
  /** Zapier said the Zap is gone, so nothing is sent to it any more. */
  stopped: number;
}

/** The Zaps by trigger: known triggers first, in their order. */
export function zapsByTrigger(zaps: ZapierZap[]): ZapGroup[] {
  const groups = new Map<string, ZapGroup>();
  for (const zap of zaps) {
    const group = groups.get(zap.event_type) ?? { eventType: zap.event_type, active: 0, paused: 0, stopped: 0 };
    if (zap.status === "enabled") group.active += 1;
    else if (zap.status === "paused") group.paused += 1;
    else group.stopped += 1;
    groups.set(zap.event_type, group);
  }
  const rank = (eventType: string) => {
    const at = TRIGGERS.findIndex(([event]) => event === eventType);
    return at < 0 ? TRIGGERS.length : at;
  };
  return [...groups.values()].sort((a, b) => rank(a.eventType) - rank(b.eventType));
}

export type DeliveryKind = "delivered" | "skipped" | "failed" | "retrying" | "pending";

export function deliveryKind(delivery: ZapDelivery): DeliveryKind {
  if (delivery.skipped) return "skipped";
  if (delivery.status === "delivered" || delivery.status === "failed" || delivery.status === "retrying") return delivery.status;
  return "pending";
}

/** "Invia di nuovo" is for a delivery the service gave up on; one still retrying goes by itself. */
export function canResend(delivery: ZapDelivery): boolean {
  return deliveryKind(delivery) === "failed";
}

/**
 * Why a delivery did not arrive, as an i18n key and its values. The API's own
 * text is English and written for a log; the screen says it in its own words.
 */
export function deliveryProblem(delivery: ZapDelivery): { key: string; vars: Record<string, string | number> } | null {
  const kind = deliveryKind(delivery);
  if (kind !== "failed" && kind !== "retrying") return null;
  if (delivery.response_status === 410) return { key: "zapier.problemGone", vars: {} };
  if (delivery.response_status) return { key: "zapier.problemStatus", vars: { status: delivery.response_status } };
  if (/disabled/i.test(delivery.error || "")) return { key: "zapier.problemPaused", vars: {} };
  return { key: "zapier.problemUnreachable", vars: {} };
}

/** The app's address on Zapier, only when it is on Zapier's own site. */
export function appLink(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return parsed.protocol === "https:" && (host === "zapier.com" || host.endsWith(".zapier.com")) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Until when the replaced token still works, or null: none, already expired, or not a time.
 * The API's times are UTC without a zone.
 */
export function previousTokenUntil(connection: ZapierConnection | null | undefined, now: number = Date.now()): Date | null {
  const raw = connection?.previous_token_expires_at;
  if (!raw) return null;
  const at = new Date(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(raw) ? raw : `${raw}Z`);
  return Number.isFinite(at.getTime()) && at.getTime() > now ? at : null;
}
