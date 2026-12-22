import * as React from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";
import { NumberTicker } from "@/lib/card-motion";
import { PRODUCT_LINK_EVENT } from "@/lib/product-format";
import {
  addToCart, chosenVariation, firstChoice, lineOf, lookUpProduct, priceOf, setLineQuantity, shopCartConfig, termState, useCart, withPicked,
  type CartResult, type Choice, type StoreProduct,
} from "@/lib/shop-cart";
import { moveRadioFocus, radioTabIndex } from "./radio-keys";

export type BuyableProduct = {
  id: number;
  /** How many the visitor asked for. */
  quantity: number;
  /** The visitor asked for this one and it has options: they are on screen at once. */
  choose: boolean;
  title: string;
  price?: string;
  /** The product's page, on this site. */
  href: string;
};

/** Another page of this site, in this tab: the chat of a phone comes back closed. Cancelable (tests). */
function openPage(href: string) {
  window.dispatchEvent(new CustomEvent(PRODUCT_LINK_EVENT, { detail: { href } }));
  if (window.dispatchEvent(new CustomEvent("alpharecall:open-product", { detail: { href }, cancelable: true }))) window.location.assign(href);
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** The foot of a product card that sells: price, options when there are some, add, then the quantity. */
export function ProductBuy({ product, onUse }: { product: BuyableProduct; onUse: () => void }) {
  const copy = cardCopy();
  const cart = useCart();
  const uid = React.useId();
  const groups = React.useRef<HTMLDivElement>(null);
  const [store, setStore] = React.useState<StoreProduct | null>(null);
  const [soldOut, setSoldOut] = React.useState(false);
  const [choice, setChoice] = React.useState<Choice>({});
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<{ text: string; page: boolean } | null>(null);
  const working = React.useRef(false);

  const variation = store?.options.length ? chosenVariation(store, choice) : null;
  const complete = !store?.options.length || !!variation;
  // Before the lookup a simple product is known by its own id; one with options is not.
  const line = complete ? lineOf(cart, store ?? product, variation, choice) : undefined;

  /** One change at a time from this card; a second tap while it runs is not a second product. */
  const run = async (work: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setNote(null);
    try { await work(); } finally { working.current = false; setBusy(false); }
  };
  const settle = (result: CartResult) => {
    if (result.ok) onUse();
    else setNote({ text: result.message || copy.cartFailed, page: !result.message });
  };
  const put = async (item: StoreProduct, chosen: Choice) => {
    const picked = item.options.length ? chosenVariation(item, chosen) : null;
    const { min, max } = picked ?? item;
    settle(await addToCart(item.id, clamp(product.quantity, min, max), item.options.map((option) => ({ attribute: option.key, value: chosen[option.key] }))));
  };
  const find = async (): Promise<StoreProduct | null> => {
    if (store) return store;
    const found = await lookUpProduct(product.id);
    if (found === "soldout") setSoldOut(true);
    if (typeof found === "string") return found === "page" ? (openPage(product.href), null) : null;
    setStore(found);
    setChoice(firstChoice(found));
    return found;
  };

  const add = () => run(async () => {
    const known = store;
    const item = await find();
    if (!item) return;
    // The first tap on a product with options shows them; nothing is chosen for the visitor.
    if (!known && item.options.length) return;
    const missing = item.options.find((option) => !choice[option.key]);
    if (missing) {
      setNote({ text: copy.cartChoose(missing.label), page: false });
      groups.current?.querySelector<HTMLElement>(`[data-option="${CSS.escape(missing.key)}"] [role="radio"]:not([disabled])`)?.focus();
      return;
    }
    await put(item, choice);
  });

  React.useEffect(() => {
    if (!product.choose) return;
    let alive = true;
    // Asked for by name: the options are the next thing to answer. A store that is silent waits for the tap.
    void lookUpProduct(product.id).then((found) => {
      if (!alive) return;
      if (found === "soldout") setSoldOut(true);
      if (typeof found === "string") return;
      setStore(found);
      setChoice(firstChoice(found));
    });
    return () => { alive = false; };
  }, [product.choose, product.id]);

  const pick = (key: string, value: string) => {
    if (!store) return;
    setNote(null);
    setChoice((current) => withPicked(store, current, key, value));
  };

  const current = store?.options.length ? priceOf(store, choice) : null;
  const price = current?.price || product.price;
  const named = (action: string) => `${action}: ${product.title}`;
  const label = product.quantity > 1 && !line ? copy.cartAddMany(product.quantity) : copy.cartAdd;
  const step = line?.step ?? 1;

  return (
    <div className="ar-buy">
      {store?.options.length ? (
        <div className="ar-buy-options" ref={groups}>
          {store.options.map((option) => {
            const labelId = `${uid}-${option.key}`;
            return (
              <div key={option.key} className="ar-buy-option" data-option={option.key}>
                <span id={labelId} className="ar-buy-label">{option.label}</span>
                <div className="ar-buy-terms" role="radiogroup" aria-labelledby={labelId}
                  onKeyDown={(event) => { event.stopPropagation(); moveRadioFocus(event, (el) => pick(option.key, el.dataset.value || "")); }}>
                  {option.terms.map((term, index) => {
                    const state = termState(store, choice, option.key, term.value);
                    const checked = choice[option.key] === term.value;
                    return (
                      <button key={term.value} type="button" role="radio" className="ar-buy-term" data-value={term.value}
                        data-state={state === "ok" ? undefined : state} aria-checked={checked} disabled={state !== "ok"}
                        aria-label={state === "soldout" ? `${term.name}, ${copy.soldOut.toLowerCase()}` : undefined}
                        title={state === "soldout" ? copy.soldOut : undefined}
                        tabIndex={radioTabIndex(checked, index, !!choice[option.key])}
                        onClick={() => pick(option.key, term.value)}>
                        {term.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : null}
      <span className="ar-carousel-foot">
        {price ? <span className="ar-carousel-price">{current?.from ? `${copy.cartFrom} ` : null}<b>{price}</b></span> : <span />}
        {line ? (
          <span className="ar-ticket-step">
            <button type="button" aria-label={named(line.quantity - step < line.min ? copy.cartRemove : copy.cartLess)} disabled={busy || !line.editable}
              onClick={() => run(async () => settle(await setLineQuantity(line.key, line.quantity - step < line.min ? 0 : line.quantity - step)))}>
              {line.quantity - step < line.min ? <Trash2 aria-hidden="true" /> : <Minus aria-hidden="true" />}
            </button>
            <b className="ar-ticket-qty" aria-live="polite" aria-label={copy.cartQuantity(line.quantity)}><NumberTicker value={String(line.quantity)} /></b>
            <button type="button" aria-label={named(copy.cartMore)} disabled={busy || !line.editable || line.quantity + step > line.max}
              onClick={() => run(async () => settle(await setLineQuantity(line.key, line.quantity + step)))}>
              <Plus aria-hidden="true" />
            </button>
          </span>
        ) : soldOut ? (
          <span className="ar-buy-out">{copy.soldOut}</span>
        ) : (
          <button type="button" className="ar-carousel-cta" aria-label={named(label)} aria-busy={busy || undefined} onClick={add}>{label}</button>
        )}
      </span>
      <p className="ar-buy-note" role="status">
        {note ? <>{note.text}{note.page ? <> <a href={product.href}>{copy.cartOpenProduct}</a></> : null}</> : null}
      </p>
    </div>
  );
}

/* One total in the conversation: under the newest products, or the ones last used. */
let holder = "";
const holderListeners = new Set<() => void>();
const hold = (id: string) => {
  if (holder === id) return;
  holder = id;
  holderListeners.forEach((listener) => listener());
};
const watchHolder = (listener: () => void) => { holderListeners.add(listener); return () => { holderListeners.delete(listener); }; };

/** Whether this row of cards carries the total, and how it takes it. */
export function useCartBar(sells: boolean): { shown: boolean; take: () => void } {
  const id = React.useId();
  const current = React.useSyncExternalStore(watchHolder, () => holder, () => "");
  React.useEffect(() => { if (sells) hold(id); }, [id, sells]);
  return { shown: sells && current === id, take: React.useCallback(() => hold(id), [id]) };
}

/** What is in the cart and the way to pay for it, on the shop's own checkout. */
export function CartBar() {
  const copy = cardCopy();
  const cart = useCart();
  const shop = shopCartConfig();
  if (!shop || !cart.count) return null;
  const leaving = (href: string) => () => { window.dispatchEvent(new CustomEvent(PRODUCT_LINK_EVENT, { detail: { href } })); };
  return (
    <div className="ar-cart-bar">
      <span className="ar-cart-bar-text">
        <b aria-live="polite">{copy.cartTotal(cart.count, cart.total)}</b>
        <a href={shop.cart} onClick={leaving(shop.cart)}>{copy.cartView}</a>
      </span>
      <a className="ar-btn ar-btn--primary ar-btn--sm" href={shop.checkout} onClick={leaving(shop.checkout)}>{copy.cartCheckout}</a>
    </div>
  );
}
