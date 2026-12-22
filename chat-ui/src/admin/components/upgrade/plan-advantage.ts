/**
 * Plan page figures computed from what the billing API returns (kanban bahnbo7talw5): what the yearly
 * billing saves, and one line per plan saying what it gives compared with the plan in use.
 * No price or allowance of a paid plan is written here: a missing figure means no line.
 */
export type AdvantagePlan = {
  tier: string;
  billing_interval?: string | null;
  price_cents?: number;
  price?: number;
  messages: number;
  currency: string;
};

type Interval = "month" | "year";
type T = (key: string) => string;

/** The free trial's allowance is for its whole life, not per month (app/plans.py). */
const TRIAL_REPLIES = 200;
const ORDER = ["free", "pro", "business", "enterprise"];

const isYear = (interval?: string | null) => interval === "year" || interval === "yearly";
const cents = (plan?: AdvantagePlan) => (plan ? plan.price_cents ?? plan.price ?? 0 : 0);
const find = (plans: AdvantagePlan[], tier: string, interval: Interval) =>
  plans.find((p) => p.tier === tier && isYear(p.billing_interval) === (interval === "year"));

/** Twelve monthly payments minus the yearly price; null unless both prices exist and yearly is cheaper. */
export function yearlySaving(plans: AdvantagePlan[], tier: string): { cents: number; percent: number; currency: string } | null {
  const monthly = cents(find(plans, tier, "month"));
  const yearly = find(plans, tier, "year");
  const saved = monthly * 12 - cents(yearly);
  if (!yearly || monthly <= 0 || cents(yearly) <= 0 || saved <= 0) return null;
  return { cents: saved, percent: Math.round((saved / (monthly * 12)) * 100), currency: yearly.currency };
}

/** The largest yearly saving among the plans, in percent (0 when there is none), for the frequency switch. */
export function bestYearlySavingPercent(plans: AdvantagePlan[]): number {
  return Math.max(0, ...ORDER.map((tier) => yearlySaving(plans, tier)?.percent ?? 0));
}

const locale = (lang?: string) => (lang === "en" ? "en-GB" : "it-IT");
const number = (value: number, lang?: string, digits = 0, minDigits = 0) =>
  new Intl.NumberFormat(locale(lang), { minimumFractionDigits: minDigits, maximumFractionDigits: digits, useGrouping: "always" } as unknown as Intl.NumberFormatOptions).format(value);

/** A price as the site writes it ("€2.988", "€71,90"): thousands separator, cents only when there are any. */
export function money(amountCents: number, currency: string, lang?: string): string {
  const symbol = currency === "eur" ? "€" : currency === "usd" ? "$" : currency.toUpperCase() + " ";
  const digits = amountCents % 100 ? 2 : 0;
  return symbol + number(amountCents / 100, lang, digits, digits);
}

const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? vars[key] : match));

/**
 * One short line for a plan row: what `target` gives compared with `current` at the frequency shown.
 * "" when there is nothing true to say (no figures, the same purchase, prices on different periods).
 */
export function planAdvantage(t: T, input: {
  current: string | null;
  target: string;
  interval: Interval;
  currentInterval: string | null | undefined;
  plans: AdvantagePlan[];
  lang?: string;
  /** Replies the month will use at the current pace (projectedReplies); null or absent when unknown. */
  projected?: number | null;
}): string {
  const { current, target, interval, plans, lang } = input;
  if (!current || target === "free") return "";
  const shown = find(plans, target, interval) ?? find(plans, target, "month");
  if (!shown) return "";

  if (current === target) {
    const saving = yearlySaving(plans, target);
    if (interval !== "year" || isYear(input.currentInterval) || !saving) return "";
    return fill(t("planPage.advantage.sameYearly"), { amount: money(saving.cents, saving.currency, lang) });
  }

  const up = ORDER.indexOf(target) > ORDER.indexOf(current);
  if (up) {
    if (!(shown.messages > 0)) return "";
    if (current === "free") {
      return fill(t("planPage.advantage.fromTrial"), { replies: number(shown.messages, lang), trial: number(TRIAL_REPLIES, lang) });
    }
    const now = (find(plans, current, "month") ?? find(plans, current, "year"))?.messages ?? 0;
    const ratio = now > 0 ? shown.messages / now : 0;
    if (ratio <= 1) return "";
    // The month's use is past what the plan in use includes: that is the reason to move, said plainly.
    if (input.projected != null && input.projected > now) {
      return fill(t("planPage.advantage.outgrown"), { now: number(now, lang), replies: number(shown.messages, lang) });
    }
    return fill(t("planPage.advantage.timesReplies"), { times: number(ratio, lang, Number.isInteger(ratio) ? 0 : 1) });
  }

  // A smaller plan is never sold as a saving (owner 2026-12-13): it is enough for the month's use, or it is not.
  const projected = input.projected;
  if (projected == null || !(shown.messages > 0)) return "";
  return fill(t(projected > shown.messages ? "planPage.advantage.tooSmall" : "planPage.advantage.enough"),
    { n: number(projected, lang), limit: number(shown.messages, lang) });
}

/**
 * The replies the month will have used at its end, at the pace so far (the paid allowance is a UTC calendar
 * month, app.main._monthly_window). Null when there is nothing to project: the trial's allowance is for its
 * whole life, and an unused month has no pace.
 */
export function projectedReplies(input: { used: number; lifetime: boolean; now?: Date }): number | null {
  if (input.lifetime || !(input.used > 0)) return null;
  const now = input.now ?? new Date();
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  const dayMs = 86_400_000;
  const elapsed = Math.max(0.5, (now.getTime() - start) / dayMs);
  return Math.round((input.used / elapsed) * ((end - start) / dayMs));
}
