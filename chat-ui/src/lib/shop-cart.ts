import * as React from "react";
import { formatProductPrice } from "./product-format";
import { restEndpoint } from "./rest-url";
import { hasCartCookie } from "./shop-nudge";

/**
 * The visitor's WooCommerce cart, filled from the chat (0.8.19).
 *
 * The page says where the store is (`config.shopCart`, class-ar-shop-cart.php: only on a shop with the cart
 * tool on, never on the checkout) and everything goes through WooCommerce's Store API on the same site with
 * the visitor's own cookie: the prices, the options, the limits and the refusals are the store's, and nothing
 * of the purchase passes through AlphaRecall. The visitor pays on the store's own checkout.
 *
 * One cart for the page: every card and the total read the same state. Changes go one at a time, in order.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

export type ShopCartConfig = { api: string; cart: string; checkout: string };
export type CartLine = {
  key: string;
  /** The product's id, or the variation's. */
  id: number;
  quantity: number;
  min: number;
  max: number;
  step: number;
  editable: boolean;
  /** The chosen options as the store names them, lower case ("blu notte", "s"). */
  options: string[];
};
export type CartState = { count: number; total: string; lines: CartLine[] };
export type ProductOption = { key: string; label: string; terms: { value: string; name: string }[] };
export type Variation = { id: number; price: string; amount: number; inStock: boolean; min: number; max: number; values: Record<string, string | null> };
export type StoreProduct = { id: number; min: number; max: number; options: ProductOption[]; variations: Variation[] };
/** "page": only the product page can sell it (a type with its own form, or a store that does not answer). */
export type ProductLookup = StoreProduct | "page" | "soldout";
/** `message`: the store's own words for a refusal, empty for a technical failure. */
export type CartResult = { ok: boolean; message?: string };

/** The Store API answers at most this many variations a page; a product with more is chosen on its own page. */
const MAX_VARIATIONS = 100;
const NO_LIMIT = 9999;

const isUrl = (value: unknown): value is string => typeof value === "string" && /^https?:\/\//i.test(value);

/** The store of this page, or null where the chat cannot fill a cart. */
export function shopCartConfig(): ShopCartConfig | null {
  const raw = typeof window === "undefined" ? null : (window as unknown as { AlphaRecallChat?: Json }).AlphaRecallChat?.config?.shopCart;
  return raw && isUrl(raw.api) && isUrl(raw.cart) && isUrl(raw.checkout) ? { api: raw.api, cart: raw.cart, checkout: raw.checkout } : null;
}

/** The store's text without its HTML ("Non puoi aggiungere &quot;Grembiule&quot;"). */
function plain(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.replace(/<[^>]*>/g, " ");
  if (!text.includes("&") || typeof document === "undefined") return text.replace(/\s+/g, " ").trim();
  const holder = document.createElement("textarea");
  holder.innerHTML = text;
  return holder.value.replace(/\s+/g, " ").trim();
}

const list = (value: unknown): Json[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);
const count = (value: unknown, fallback: number) => (Number(value) > 0 ? Number(value) : fallback);

/** "5900" in cents of EUR -> "59 €". */
function money(minor: number, prices: Json): string {
  const digits = Number(prices?.currency_minor_unit ?? 2);
  return formatProductPrice((minor / 10 ** digits).toFixed(digits), prices?.currency_code);
}

/* ---------- the store's answers ---------- */

let nonce = "";

async function call(method: "GET" | "POST", path: string, body?: Json): Promise<{ status: number; data: Json | Json[] | null }> {
  const config = shopCartConfig();
  if (!config) return { status: 0, data: null };
  try {
    const response = await fetch(restEndpoint(config.api, path), {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json", Nonce: nonce } : {}),
        // Counted in the shop's own Statistiche as added from the chat (class-ar-shop-cart.php).
        ...(path === "/cart/add-item" ? { "X-AlphaRecall-Cart": "1" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    nonce = response.headers.get("Nonce") || nonce;
    return { status: response.status, data: await response.json().catch(() => null) };
  } catch {
    return { status: 0, data: null };
  }
}

const succeeded = (status: number) => status >= 200 && status < 300;

/* ---------- the cart ---------- */

const EMPTY: CartState = { count: 0, total: "", lines: [] };
let state: CartState = EMPTY;
const listeners = new Set<() => void>();

function readCart(data: Json): CartState {
  const items = list(data.items);
  const lines = items.map((item): CartLine => ({
    key: String(item.key || ""),
    id: Number(item.id) || 0,
    quantity: Number(item.quantity) || 0,
    min: count(item.quantity_limits?.minimum, 1),
    max: count(item.quantity_limits?.maximum, NO_LIMIT),
    step: count(item.quantity_limits?.multiple_of, 1),
    editable: item.quantity_limits?.editable !== false,
    options: list(item.variation).map((option) => plain(option.value).toLowerCase()),
  }));
  // The prices as the store shows them (with or without tax), before shipping and discounts.
  const sum = items.reduce((total, item) => total + (Number(item.prices?.price) || 0) * (Number(item.quantity) || 0), 0);
  return { count: lines.reduce((total, line) => total + line.quantity, 0), total: items.length ? money(sum, items[0].prices) : "", lines };
}

function keep(data: Json | Json[] | null): boolean {
  if (!data || Array.isArray(data) || !Array.isArray(data.items)) return false;
  state = readCart(data);
  listeners.forEach((listener) => listener());
  return true;
}

let queue: Promise<unknown> = Promise.resolve();
function inOrder<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work);
  queue = next.catch(() => undefined);
  return next;
}

export const loadCart = () => inOrder(async () => { keep((await call("GET", "/cart")).data); });

async function change(path: string, body: Json, removed = false): Promise<CartResult> {
  return inOrder(async () => {
    if (!nonce) keep((await call("GET", "/cart")).data);
    let answer = await call("POST", path, body);
    if (answer.status === 401 || answer.status === 403) {
      // The store's token has expired (a page left open): read the cart again for a new one, once.
      nonce = "";
      keep((await call("GET", "/cart")).data);
      if (nonce) answer = await call("POST", path, body);
    }
    if (succeeded(answer.status) && keep(answer.data)) {
      tellShop(removed);
      return { ok: true };
    }
    const data = answer.data && !Array.isArray(answer.data) ? answer.data : {};
    // Only a refusal is the store speaking to the customer ("ne restano 2"); a token or server error is not.
    return { ok: false, message: answer.status >= 400 && answer.status < 500 && ![401, 403, 404].includes(answer.status) ? plain(data.message) : "" };
  });
}

export const addToCart = (id: number, quantity: number, variation: { attribute: string; value: string }[] = []) =>
  change("/cart/add-item", { id, quantity, ...(variation.length ? { variation } : {}) });

export const setLineQuantity = (key: string, quantity: number) =>
  quantity > 0 ? change("/cart/update-item", { key, quantity }) : change("/cart/remove-item", { key }, true);

let telling = false;
/** The shop's own mini cart follows: the classic one (jQuery) and the blocks one. */
function tellShop(removed: boolean): void {
  telling = true;
  try {
    const jquery = (window as unknown as { jQuery?: (target: Element) => { trigger: (name: string) => void } }).jQuery;
    jquery?.(document.body).trigger("wc_fragment_refresh");
    document.body.dispatchEvent(new CustomEvent(removed ? "wc-blocks_removed_from_cart" : "wc-blocks_added_to_cart", {
      bubbles: true, cancelable: true, detail: { preserveCartData: false },
    }));
  } catch {
    // The shop's own script broke: the cart itself is changed all the same.
  } finally {
    telling = false;
  }
}

/** Something else may have changed the cart: the shop's own buttons, another tab. */
function changedElsewhere(): void {
  if (!telling && document.visibilityState !== "hidden" && (hasCartCookie() || state.count > 0)) void loadCart();
}

function subscribe(listener: () => void): () => void {
  if (!listeners.size) {
    document.addEventListener("visibilitychange", changedElsewhere);
    document.body.addEventListener("wc-blocks_added_to_cart", changedElsewhere);
    if (shopCartConfig() && hasCartCookie()) void loadCart();
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    document.removeEventListener("visibilitychange", changedElsewhere);
    document.body.removeEventListener("wc-blocks_added_to_cart", changedElsewhere);
  };
}

export const useCart = (): CartState => React.useSyncExternalStore(subscribe, () => state, () => EMPTY);

/** Tests only: a page just opened. */
export function resetShopCart(): void {
  state = EMPTY;
  nonce = "";
  queue = Promise.resolve();
}

/* ---------- a product and its options ---------- */

const limits = (product: Json) => ({ min: count(product.add_to_cart?.minimum, 1), max: count(product.add_to_cart?.maximum, NO_LIMIT) });

/** What the store says about a product when the visitor wants it: today's price, options and stock. */
export async function lookUpProduct(id: number): Promise<ProductLookup> {
  const { status, data } = await call("GET", `/products/${id}`);
  if (!succeeded(status) || !data || Array.isArray(data)) return "page";
  if (!data.is_in_stock) return "soldout";
  if (!data.is_purchasable) return "page";
  if (data.type === "simple" || data.type === "variation") return { id, ...limits(data), options: [], variations: [] };
  const known = list(data.variations);
  if (data.type !== "variable" || !known.length || known.length > MAX_VARIATIONS) return "page";
  const answer = await call("GET", `/products?type=variation&parent=${id}&per_page=${MAX_VARIATIONS}`);
  if (!succeeded(answer.status)) return "page";
  const live = new Map(list(answer.data).map((item) => [Number(item.id), item]));
  const attributes = list(data.attributes).filter((attribute) => attribute.has_variations);
  const keyOf = new Map(attributes.map((attribute) => [String(attribute.name), String(attribute.taxonomy || attribute.name)]));
  const variations = known.flatMap((item): Variation[] => {
    const now = live.get(Number(item.id));
    // Not in the live list: not published, or hidden while sold out.
    if (!now) return [];
    const values: Variation["values"] = {};
    for (const attribute of list(item.attributes)) {
      const key = keyOf.get(String(attribute.name));
      if (key) values[key] = attribute.value ? String(attribute.value) : null;
    }
    return [{ id: Number(item.id), price: money(Number(now.prices?.price) || 0, now.prices), amount: Number(now.prices?.price) || 0, inStock: !!now.is_in_stock && !!now.is_purchasable, ...limits(now), values }];
  });
  const options = attributes.map((attribute): ProductOption => {
    const key = String(attribute.taxonomy || attribute.name);
    return {
      key,
      label: plain(attribute.name),
      terms: list(attribute.terms)
        .map((term) => ({ value: String(term.slug), name: plain(term.name) }))
        // A value no variation sells is not a choice (null: the variation takes any value).
        .filter((term) => variations.some((variation) => variation.values[key] == null || variation.values[key] === term.value)),
    };
  });
  if (!variations.length || options.some((option) => !option.terms.length)) return "page";
  return variations.some((variation) => variation.inStock) ? { id, ...limits(data), options, variations } : "soldout";
}

export type Choice = Record<string, string>;

const fits = (variation: Variation, choice: Choice) =>
  Object.entries(choice).every(([key, value]) => variation.values[key] == null || variation.values[key] === value);

/**
 * Whether a value can be bought with the options above it as chosen now. Only those above: with "Panna, M"
 * chosen the visitor can still go back to "Blu notte", which has no M (the size is then asked again).
 */
export function termState(product: StoreProduct, choice: Choice, key: string, value: string): "ok" | "soldout" | "missing" {
  const above: Choice = {};
  for (const option of product.options) {
    if (option.key === key) break;
    if (choice[option.key]) above[option.key] = choice[option.key];
  }
  const matching = product.variations.filter((variation) => fits(variation, { ...above, [key]: value }));
  if (!matching.length) return "missing";
  return matching.some((variation) => variation.inStock) ? "ok" : "soldout";
}

/** The options that have one value only are already chosen. */
export const firstChoice = (product: StoreProduct): Choice =>
  Object.fromEntries(product.options.filter((option) => option.terms.length === 1).map((option) => [option.key, option.terms[0].value]));

/** The choice with one value picked: what it cannot be sold with is asked again. */
export function withPicked(product: StoreProduct, choice: Choice, key: string, value: string): Choice {
  const next: Choice = { ...choice, [key]: value };
  for (const option of product.options) {
    if (next[option.key] && termState(product, next, option.key, next[option.key]) !== "ok") delete next[option.key];
  }
  return next;
}

/** The variation of a complete choice: the one that names every value before one that takes any. */
export function chosenVariation(product: StoreProduct, choice: Choice): Variation | null {
  if (product.options.some((option) => !choice[option.key])) return null;
  const matching = product.variations.filter((variation) => fits(variation, choice));
  const open = (variation: Variation) => Object.values(variation.values).filter((value) => value == null).length;
  return matching.sort((a, b) => open(a) - open(b))[0] ?? null;
}

/** The price of the choice so far: one, or the lowest of those still possible (`from`). */
export function priceOf(product: StoreProduct, choice: Choice): { price: string; from: boolean } | null {
  const chosen = chosenVariation(product, choice);
  if (chosen) return { price: chosen.price, from: false };
  const open = product.variations.filter((variation) => variation.inStock && fits(variation, choice)).sort((a, b) => a.amount - b.amount);
  return open.length ? { price: open[0].price, from: open[open.length - 1].amount !== open[0].amount } : null;
}

/** The cart line of a product as chosen on its card, if it is in the cart. */
export function lineOf(cart: CartState, product: { id: number; options?: ProductOption[] }, variation?: Variation | null, choice: Choice = {}): CartLine | undefined {
  const names = (product.options ?? []).map((option) => option.terms.find((term) => term.value === choice[option.key])?.name.toLowerCase());
  return cart.lines.find((line) => line.id === (variation ? variation.id : product.id)
    // A variation that takes any size is one id for every size: the names tell the lines apart.
    && names.every((name) => name === undefined || line.options.includes(name)));
}
