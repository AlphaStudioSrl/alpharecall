import {
  formatRelativeTime as relativeTime,
  getLocale,
  getTimezone,
  parseApiDate,
} from "./datetime";

export function toNumber(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = parseFloat(value);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

/**
 * "50.000" in Italian, "50,000" in English: the whole number with the
 * locale's grouping. The old "50.0K" read as a decimal to Italian owners.
 */
export function formatNumber(value: number): string {
  const n = Number.isFinite(value) ? value : 0;
  const locale = getLocale();
  let format = numberFormats.get(locale);
  if (!format) {
    // "always": Italian leaves four digits ungrouped by default ("8000"), which
    // read wrong beside "50.000" and the sidebar's "1.284/8.000".
    format = new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
    numberFormats.set(locale, format);
  }
  return format.format(n);
}

const moneyFormats = new Map<string, Intl.NumberFormat>();

/**
 * A payment from its minor units: "129,00 €" in Italian, "€129.00" in English. Always two decimals (a
 * receipt's amount), the currency the order names; an unknown code falls back to "129,00 XYZ".
 */
export function formatPayment(minorUnits: number, currency: string): string {
  const amount = (Number.isFinite(minorUnits) ? minorUnits : 0) / 100;
  const code = (currency || "EUR").toUpperCase();
  const locale = getLocale();
  const key = `${locale}|${code}`;
  let format = moneyFormats.get(key);
  if (!format) {
    try {
      format = new Intl.NumberFormat(locale, { style: "currency", currency: code, minimumFractionDigits: 2, maximumFractionDigits: 2 });
    } catch {
      const plain = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${plain.format(amount)} ${code}`;
    }
    moneyFormats.set(key, format);
  }
  return format.format(amount);
}

/**
 * "4 ago, 15:04" in the tenant's timezone.
 *
 * Keeps the original field set (no year) so existing screens look the same;
 * the parsing and the zone are what changed. See ./datetime for why.
 * Not datetime.ts's formatDate, which has the year and no time.
 */
export function formatDayTime(dateStr: string): string {
  const date = parseApiDate(dateStr);
  if (!date) return dateStr;
  try {
    return new Intl.DateTimeFormat(getLocale(), {
      timeZone: getTimezone(),
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return dateStr;
  }
}


/** Echoes the raw string when it cannot be parsed, as this always has. */
export function formatRelativeTime(dateStr: string): string {
  return relativeTime(dateStr, dateStr);
}
