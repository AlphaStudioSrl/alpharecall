/**
 * Numbers and money in the chat cards, written the way the site's language writes them.
 *
 * Italian groups thousands from four digits on ("1.450 €", "7.800"), but the
 * locale's own Intl rule ("auto") only groups from five, so every formatter here
 * asks for useGrouping "always"; an engine that ignores it gets the separator
 * put in by hand (groupedParts). Whole money amounts drop ",00"; percentages
 * and deltas use the locale's decimal comma ("+12,5%", never "+12.0%").
 * Formatters are cached: a table formats every cell on each render.
 */

/** The widget's locale: the tenant language, with the host page's region when they agree. */
export function widgetLocale(): string {
  const configured = typeof window !== "undefined" ? String((window as any).AlphaRecallChat?.language || "") : "";
  const pageLang = typeof document !== "undefined" ? String(document.documentElement.lang || "") : "";
  const language = (configured || pageLang || "it").replace(/_/g, "-");
  const page = pageLang.replace(/_/g, "-");
  const base = language.split("-")[0].toLowerCase();
  // "it" + <html lang="it-CH"> formats like the Swiss site; a page in another
  // language keeps the tenant language alone.
  const candidate = page && page.split("-")[0].toLowerCase() === base && page.includes("-") ? page : language;
  try {
    return Intl.getCanonicalLocales(candidate)[0] || "it";
  } catch {
    return "it";
  }
}

type Options = Intl.NumberFormatOptions & { useGrouping?: unknown };

const cache = new Map<string, Intl.NumberFormat>();
const separators = new Map<string, string>();

function formatter(locale: string, options: Options): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`;
  let format = cache.get(key);
  if (!format) {
    // An unknown currency throws here, before anything is cached.
    try {
      format = new Intl.NumberFormat(locale, { ...options, useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
    } catch (error) {
      if (error instanceof RangeError && /currency/i.test(String(error.message))) throw error;
      format = new Intl.NumberFormat(locale, options as Intl.NumberFormatOptions);
    }
    cache.set(key, format);
  }
  return format;
}

/** The locale's thousands separator ("." in Italian, "," in English). */
function groupSeparator(locale: string): string {
  let separator = separators.get(locale);
  if (separator === undefined) {
    separator = new Intl.NumberFormat(locale).formatToParts(12345678).find((p) => p.type === "group")?.value ?? "";
    separators.set(locale, separator);
  }
  return separator;
}

/** `parts` with the integer grouped in threes, for an engine that left "1450" whole. */
export function groupedParts(parts: Intl.NumberFormatPart[], separator: string): Intl.NumberFormatPart[] {
  if (!separator || parts.some((p) => p.type === "group")) return parts;
  return parts.flatMap((part) => {
    if (part.type !== "integer" || part.value.length < 4) return [part];
    const out: Intl.NumberFormatPart[] = [];
    const digits = part.value;
    const head = digits.length % 3 || 3;
    out.push({ type: "integer", value: digits.slice(0, head) });
    for (let i = head; i < digits.length; i += 3) {
      out.push({ type: "group", value: separator }, { type: "integer", value: digits.slice(i, i + 3) });
    }
    return out;
  });
}

function write(value: number, locale: string, options: Options): string {
  const parts = formatter(locale, options).formatToParts(value);
  const compact = options.notation === "compact";
  return (compact ? parts : groupedParts(parts, groupSeparator(locale))).map((p) => p.value).join("");
}

type Common = { locale?: string };

/** 7800 -> "7.800"; 1450.5 -> "1.450,5" (maxDecimals defaults to 2). */
export function formatNumber(value: number, { locale = widgetLocale(), minDecimals = 0, maxDecimals = 2 }: Common & { minDecimals?: number; maxDecimals?: number } = {}): string {
  return write(value, locale, { minimumFractionDigits: minDecimals, maximumFractionDigits: Math.max(minDecimals, maxDecimals) });
}

const clampPlaces = (n: number) => Math.max(0, Math.min(4, Math.round(n)));

/**
 * How many decimals the amounts of one card are written with: `maxDecimals`
 * (default 2) when any of them has a fraction, 0 when all are whole. A card
 * writes money one way: "94,90 €" sits next to "5,00 €", never "5 €".
 */
export function moneyDecimals(amounts: Iterable<number>, maxDecimals = 2): number {
  const places = clampPlaces(maxDecimals);
  for (const amount of amounts) {
    if (Number.isFinite(amount) && !Number.isInteger(Number(amount.toFixed(places)))) return places;
  }
  return 0;
}

/**
 * 1450 -> "1.450 €", 1450.5 -> "1.450,50 €". The currency is EUR when the
 * source named none; an unknown code is written after the number. Alone, a
 * whole amount never shows ",00"; `maxDecimals` (default 2) is how many a
 * fraction gets ("decimals" a table column or a stat asked for: 0 rounds to
 * whole). `decimals` fixes the count for every amount of a card (see
 * moneyDecimals).
 */
export function formatMoney(amount: number, currency?: string | null, { locale = widgetLocale(), maxDecimals = 2, decimals }: Common & { maxDecimals?: number; decimals?: number } = {}): string {
  const code = (typeof currency === "string" && currency.trim() ? currency.trim() : "EUR").toUpperCase();
  const places = clampPlaces(decimals ?? maxDecimals);
  const rounded = Number(amount.toFixed(places));
  const digits = decimals != null || !Number.isInteger(rounded) ? places : 0;
  try {
    return write(rounded, locale, { style: "currency", currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits });
  } catch {
    return `${formatNumber(rounded, { locale, minDecimals: digits, maxDecimals: digits })} ${code}`;
  }
}

/** 12 -> "12%", 12.5 -> "12,5%"; with `fraction`, 0.125 -> "12,5%". */
export function formatPercent(value: number, { locale = widgetLocale(), fraction = false, maxDecimals = 1 }: Common & { fraction?: boolean; maxDecimals?: number } = {}): string {
  return write(fraction ? value : value / 100, locale, { style: "percent", maximumFractionDigits: maxDecimals });
}

/** A change in points: 12 -> "+12%", 12.5 -> "+12,5%", -3 -> "−3%" (a real minus), 0 -> "0%". */
export function formatDelta(value: number, { locale = widgetLocale(), maxDecimals = 1 }: Common & { maxDecimals?: number } = {}): string {
  const body = formatPercent(Math.abs(value), { locale, maxDecimals });
  const rounded = Number(Math.abs(value).toFixed(maxDecimals));
  if (rounded === 0) return body;
  return `${value < 0 ? "−" : "+"}${body}`;
}

/** A chart tick: "1.450", "25.000", and from a million on "2,5 Mln". */
export function formatAxisNumber(value: number, { locale = widgetLocale() }: Common = {}): string {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value) >= 1_000_000) return write(value, locale, { notation: "compact", maximumFractionDigits: 1 });
  return write(value, locale, { maximumFractionDigits: Math.abs(value) < 10 ? 2 : 0 });
}
