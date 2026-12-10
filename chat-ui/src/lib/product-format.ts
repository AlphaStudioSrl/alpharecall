/**
 * How a product card shows its price and where its link opens.
 *
 * The price comes from the store as a plain decimal ("89.00") with the store's
 * own currency (WooCommerce Store API currency_code).
 * It is formatted for the site's locale with that currency ("89 €", "1.290,50 €"
 * in it-IT, src/lib/number-format.ts); no currency is ever assumed when the
 * store did not send one.
 */
import { formatMoney, formatNumber, widgetLocale } from "./number-format";

export { widgetLocale };

/** Fired just before a product card link takes the visitor to another page of this site. */
export const PRODUCT_LINK_EVENT = "alpharecall:product-link";

const DECIMAL = /^-?\d+(?:\.\d+)?$/;
const CURRENCY = /^[A-Za-z]{3}$/;

/** A price as a plain decimal ("89.90", 89.9), else null ("da 10 €", "Gratis"). */
export function priceAmount(price: unknown): number | null {
  const raw = typeof price === "number" ? String(price) : typeof price === "string" ? price.trim() : "";
  if (!raw || !DECIMAL.test(raw)) return null;
  const amount = Number(raw);
  return Number.isFinite(amount) ? amount : null;
}

/**
 * "89.00" + "EUR" -> "89 €", "1290.5" -> "1.290,50 €" (it). Text that is not a plain decimal
 * ("da 10 €", "Gratis") is shown as the store wrote it; a decimal without a
 * known currency is shown as a localized number with no symbol. `decimals`
 * fixes the count for every price of one card (moneyDecimals).
 */
export function formatProductPrice(price: unknown, currency?: unknown, locale: string = widgetLocale(), decimals?: number): string {
  const raw = typeof price === "number" ? String(price) : typeof price === "string" ? price.trim() : "";
  if (!raw) return "";
  if (!DECIMAL.test(raw)) return raw;
  const amount = Number(raw);
  if (!Number.isFinite(amount)) return raw;
  const code = typeof currency === "string" && CURRENCY.test(currency.trim()) ? currency.trim().toUpperCase() : "";
  if (code) return formatMoney(amount, code, { locale, decimals });
  const digits = decimals ?? (Number.isInteger(amount) ? 0 : 2);
  return formatNumber(amount, { locale, minDecimals: digits, maxDecimals: digits });
}

export type ProductLink = { href: string; sameSite: boolean };

/**
 * A product link the card may open: http(s) only. A page of this site opens
 * in the same tab (the chat restores itself there, the cart stays in one
 * tab); another site opens in a new tab so the conversation is not lost.
 */
export function productLink(value: unknown): ProductLink | null {
  if (typeof value !== "string" || !value.trim() || typeof window === "undefined") return null;
  try {
    const url = new URL(value.trim(), window.location.href);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { href: url.href, sameSite: url.host === window.location.host };
  } catch {
    return null;
  }
}
