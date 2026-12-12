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
const number = (value: number, lang?: string, digits = 0) =>
  new Intl.NumberFormat(locale(lang), { maximumFractionDigits: digits, useGrouping: "always" } as unknown as Intl.NumberFormatOptions).format(value);

export function money(amountCents: number, currency: string, lang?: string): string {
  const symbol = currency === "eur" ? "€" : currency === "usd" ? "$" : currency.toUpperCase() + " ";
  return symbol + number(amountCents / 100, lang, amountCents % 100 ? 2 : 0);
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
    return fill(t("planPage.advantage.timesReplies"), { times: number(ratio, lang, Number.isInteger(ratio) ? 0 : 1) });
  }

  // A smaller plan: what it saves, only when both prices are for the same period.
  const currentInterval: Interval = isYear(input.currentInterval) ? "year" : "month";
  const paying = find(plans, current, currentInterval);
  const target_ = find(plans, target, interval);
  if (!paying || !target_ || currentInterval !== interval) return "";
  const less = cents(paying) - cents(target_);
  if (less <= 0) return "";
  return fill(t(interval === "year" ? "planPage.advantage.lessPerYear" : "planPage.advantage.lessPerMonth"),
    { amount: money(less, target_.currency, lang) });
}
