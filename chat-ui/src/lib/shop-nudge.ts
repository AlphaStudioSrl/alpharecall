import { proactiveQuiet } from "@/lib/invite-gate";

/**
 * Shop nudges (0.5.0): a proactive message next to the launcher on a product page ("Stai guardando
 * {prodotto}...") or when the visitor has products in the cart ("Hai ancora {carrello} nel carrello..."),
 * each off until the owner switches it on (Personalizzazione > Invito). The texts are the owner's fixed
 * sentences with the product or the cart named: no model call writes them.
 *
 * The page says what it can show in `config.shopNudge` (class-ar-chat.php: only on a WooCommerce site with
 * a nudge on, never on the checkout or an order page). The product's name is in the page; the cart is the
 * visitor's own, read from WooCommerce's Store API with their cookie when the nudge is due, and only when
 * WooCommerce's "items in cart" cookie says there is one.
 *
 * A nudge takes the invite's place on its page and shares its limits (lib/invite-gate `proactiveQuiet`):
 * one proactive message per visit, none for 24 hours after the last, never over an open chat or a page
 * slot (the app checks those two). No React: the launcher asks `shopNudgeDelaySeconds` to decide whether
 * to load the app before the delay runs out.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Config = Record<string, any>;

export type ShopNudgeConfig = {
  /** Seconds on the page before the nudge shows. */
  delay: number;
  cart?: { text: string; url: string };
  product?: { text: string; name: string };
};

export type ShopNudge = { kind: "cart" | "product"; text: string; replies: string[] };
export type CartLine = { name: string; quantity: number };
type Fetcher = (url: string, init: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

export const NUDGE_DELAY = { min: 10, max: 120, fallback: 30 };
/** The sentences used while the owner has written none (the same as class-ar-shop-nudge.php). */
export const NUDGE_DEFAULT_TEXT = {
  cart: "Hai ancora {carrello} nel carrello. Posso aiutarti a completare l'ordine?",
  product: "Stai guardando {prodotto}. Hai domande su varianti, disponibilità o spedizione?",
};
const CART_COOKIE = "woocommerce_items_in_cart";

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** The page's nudge settings, or null when no nudge can show here. */
export function shopNudgeConfig(config: Config): ShopNudgeConfig | null {
  const raw = config?.shopNudge;
  if (!raw || typeof raw !== "object") return null;
  const number = Number(raw.delay);
  const delay = Number.isFinite(number) && number > 0
    ? Math.min(NUDGE_DELAY.max, Math.max(NUDGE_DELAY.min, Math.round(number)))
    : NUDGE_DELAY.fallback;
  const nudge: ShopNudgeConfig = { delay };
  if (raw.cart && text(raw.cart.text) && /^https?:\/\//.test(text(raw.cart.url))) {
    nudge.cart = { text: text(raw.cart.text), url: text(raw.cart.url) };
  }
  if (raw.product && text(raw.product.text) && text(raw.product.name)) {
    nudge.product = { text: text(raw.product.text), name: text(raw.product.name) };
  }
  return nudge.cart || nudge.product ? nudge : null;
}

/** WooCommerce's own cookie: set while the visitor's cart has something in it. */
export function hasCartCookie(cookie: string = typeof document === "undefined" ? "" : document.cookie): boolean {
  return cookie.split(";").some((part) => part.trim().startsWith(`${CART_COOKIE}=`));
}

/** The nudge this page view could show, before the cart is read: a left cart first, then the product. */
export function shopNudgeKind(config: Config, now = Date.now()): "cart" | "product" | null {
  const nudge = shopNudgeConfig(config);
  if (!nudge || proactiveQuiet(config, now)) return null;
  if (nudge.cart && hasCartCookie()) return "cart";
  return nudge.product ? "product" : null;
}

/** Seconds until this page's nudge is due, 0 when none can show. */
export function shopNudgeDelaySeconds(config: Config, now = Date.now()): number {
  return shopNudgeKind(config, now) ? shopNudgeConfig(config)!.delay : 0;
}

/** A product name from the store as plain text ("Filo &amp; ago" is "Filo & ago"). */
function plainName(value: unknown): string {
  const raw = text(value);
  if (!raw || typeof document === "undefined") return raw;
  const holder = document.createElement("textarea");
  holder.innerHTML = raw.replace(/<[^>]*>/g, "");
  return holder.value.replace(/\s+/g, " ").trim();
}

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));

/** The cart in a few words: its first product, and how many more lines it has. */
export function cartSummary(lines: CartLine[], strings: Record<string, string>): string {
  const names = lines.map((line) => plainName(line.name)).filter(Boolean);
  if (!names.length) return "";
  if (names.length === 1) return names[0];
  if (names.length === 2) return fill(strings.nudgeCartTwo || "{name} e un altro articolo", { name: names[0] });
  return fill(strings.nudgeCartMore || "{name} e altri {n} articoli", { name: names[0], n: names.length - 1 });
}

/** The owner's sentence with the product or the cart named ({prodotto}, {carrello}). */
export function nudgeText(template: string, name: string): string {
  return fill(template, { prodotto: name, carrello: name }).replace(/\s+/g, " ").trim();
}

async function cartLines(url: string, fetcher: Fetcher): Promise<CartLine[]> {
  try {
    const response = await fetcher(url, { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!response.ok) return [];
    const body = (await response.json()) as { items?: unknown };
    const items = Array.isArray(body?.items) ? body.items : [];
    return items
      .filter((item): item is { name: unknown; quantity: unknown } => !!item && typeof item === "object")
      .map((item) => ({ name: text(item.name), quantity: Number(item.quantity) || 1 }))
      .filter((line) => line.name);
  } catch {
    return [];
  }
}

/**
 * The nudge to show now, or null: the cart's when the visitor has one (read from the store), else the
 * product's. A cart that turns out empty or cannot be read leaves the product nudge, if the page has one.
 */
export async function resolveShopNudge(
  config: Config,
  strings: Record<string, string>,
  fetcher: Fetcher = (url, init) => fetch(url, init),
): Promise<ShopNudge | null> {
  const nudge = shopNudgeConfig(config);
  const kind = shopNudgeKind(config);
  if (!nudge || !kind) return null;
  const shipping = strings.nudgeShippingReply || "";
  if (kind === "cart" && nudge.cart) {
    const summary = cartSummary(await cartLines(nudge.cart.url, fetcher), strings);
    if (summary) {
      return { kind: "cart", text: nudgeText(nudge.cart.text, summary), replies: [shipping].filter(Boolean) };
    }
  }
  if (!nudge.product) return null;
  const name = plainName(nudge.product.name);
  const variants = strings.nudgeProductReply ? nudgeText(strings.nudgeProductReply, name) : "";
  return { kind: "product", text: nudgeText(nudge.product.text, name), replies: [variants, shipping].filter(Boolean) };
}
