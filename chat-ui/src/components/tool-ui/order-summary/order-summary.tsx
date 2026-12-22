import { Package } from "@/components/icons";
import * as React from "react";
import type { ReactElement } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";
import { NumberTicker, useAutoHeight } from "@/lib/card-motion";
import { CardHead } from "@/components/generative-ui/card-head";
import { cn } from "./_adapter";
import "../shared/tool-cards.css";
import type {
  OrderSummaryProps,
  OrderItem,
  Pricing,
  OrderDecision,
  OrderShipment,
  OrderSummaryVariant,
} from "./schema";
import { widgetCopy } from "@/lib/widget-copy";
import { formatMoney, moneyDecimals, widgetLocale } from "@/lib/number-format";

// The site's language, like the product cards: an Italian site shows 74,90 €
// whatever the visitor's browser is set to (src/lib/number-format.ts).
// `decimals` is the same for the whole card: "94,90 €" next to "5,00 €".
function formatCurrency(amount: number, currency: string, decimals: number): string {
  return formatMoney(amount, currency, { decimals });
}

/**
 * What the store charges beside the products and the shipping (cash on
 * delivery), each with the name the store gives it.
 */
type OrderFee = { name: string; amount: number };

function orderFees(pricing: Pricing & { fees?: OrderFee[] }): OrderFee[] {
  return (Array.isArray(pricing.fees) ? pricing.fees : []).filter((fee) => fee && fee.name && Number.isFinite(fee.amount) && fee.amount !== 0);
}

/** Every amount the card shows, to write them all with the same decimals. */
function orderDecimals(items: OrderItem[], pricing: Pricing): number {
  const lines = items.map((item) => item.unitPrice * (item.quantity ?? 1));
  const extra = [pricing.discount, pricing.shipping, pricing.tax].filter((v): v is number => typeof v === "number" && v > 0);
  return moneyDecimals([...lines, pricing.subtotal, pricing.total, ...extra, ...orderFees(pricing).map((fee) => fee.amount)]);
}

/** A product photo, or a neutral package tile when there is none or it fails to load. */
function Thumb({ src, className }: { src?: string; className: string }) {
  const [broken, setBroken] = React.useState(false);
  const ok = !!src && /^https?:\/\//i.test(src) && !broken;
  return (
    <span className={className} aria-hidden="true">
      {ok ? <img src={src} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /> : <Package focusable="false" />}
    </span>
  );
}

function OrderItemRow({
  item,
  currency,
  decimals,
}: {
  item: OrderItem;
  currency: string;
  decimals: number;
}) {
  const quantity = item.quantity ?? 1;
  const each = quantity > 1 ? `${quantity} × ${formatCurrency(item.unitPrice, currency, decimals)}` : "";
  const sub = [item.description, each].filter(Boolean).join(" · ");
  const lineTotal = item.unitPrice * quantity;

  return (
    <li className="ar-order-row">
      <Thumb src={item.imageUrl} className="ar-order-row-thumb" />
      <span className="ar-order-row-text">
        <b>{item.name}</b>
        {sub ? <small>{sub}</small> : null}
      </span>
      <span className="ar-order-row-price">{formatCurrency(lineTotal, currency, decimals)}</span>
    </li>
  );
}

function PricingBreakdown({
  pricing,
  decimals,
  className,
}: {
  pricing: Pricing;
  decimals: number;
  className?: string;
}) {
  const currency = pricing.currency || "EUR";

  return (
    <dl className={cn("ar-order-totals", className)}>
      <div>
        <dt>{widgetCopy().subtotal}</dt>
        <dd>{formatCurrency(pricing.subtotal, currency, decimals)}</dd>
      </div>

      {pricing.discount !== undefined && pricing.discount > 0 && (
        <div data-tone="good">
          <dt>{pricing.discountLabel || widgetCopy().discount}</dt>
          <dd>-{formatCurrency(pricing.discount, currency, decimals)}</dd>
        </div>
      )}

      {pricing.shipping !== undefined && (
        <div>
          <dt>{widgetCopy().shipping}</dt>
          <dd>
            {pricing.shipping === 0
              ? widgetCopy().free
              : formatCurrency(pricing.shipping, currency, decimals)}
          </dd>
        </div>
      )}

      {orderFees(pricing).map((fee, index) => (
        <div key={`${fee.name}-${index}`}>
          <dt>{fee.name}</dt>
          <dd>{formatCurrency(fee.amount, currency, decimals)}</dd>
        </div>
      ))}

      {/* A shop without taxes reports 0: a "0,00 €" tax row only adds noise. */}
      {pricing.tax !== undefined && pricing.tax > 0 && (
        <div>
          <dt>{pricing.taxLabel || widgetCopy().tax}</dt>
          <dd>{formatCurrency(pricing.tax, currency, decimals)}</dd>
        </div>
      )}

      <div className="ar-order-total">
        <dt>{widgetCopy().total}</dt>
        <dd>{formatCurrency(pricing.total, currency, decimals)}</dd>
      </div>
    </dl>
  );
}

function formatDate(isoString: string): string | undefined {
  try {
    const date = new Date(isoString);
    if (isNaN(date.getTime())) return undefined;
    return date.toLocaleDateString(widgetLocale(), {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return undefined;
  }
}


function OrderSummaryRoot({
  id,
  title = widgetCopy().orderSummary,
  variant,
  items,
  pricing,
  choice,
  tracking,
  className,
}: OrderSummaryProps) {
  const titleId = `${id}-title`;
  const resolvedVariant: OrderSummaryVariant =
    variant ?? (choice === undefined ? "summary" : "receipt");
  const isReceipt = resolvedVariant === "receipt";
  const isMalformedPayload =
    !Array.isArray(items) ||
    items.length === 0 ||
    pricing == null ||
    (isReceipt && choice === undefined);

  if (isMalformedPayload) {
    return (
      <section
        data-slot="order-summary"
        data-tool-ui-id={id}
        aria-labelledby={titleId}
        className={cn("ar-card ar-order-card", className)}
      >
        <CardHead icon={Package} titleId={titleId} title={title} sub={widgetCopy().orderSummaryError} />
      </section>
    );
  }

  return <OrderCard id={id} title={title} variant={resolvedVariant} items={items} pricing={pricing} choice={isReceipt ? choice : undefined} tracking={tracking} className={className} />;
}

/** "2026-12-02" as the day the store wrote, whatever the visitor's time zone. */
function formatDay(day: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(day);
  if (!match) return undefined;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (isNaN(date.getTime())) return undefined;
  return date.toLocaleDateString(widgetLocale(), { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * The parcels the store saved for this order: carrier, number, the day it left and the
 * store's own tracking link. Nothing here is worked out: no saved shipment, no block.
 */
function Shipments({ tracking }: { tracking?: OrderShipment[] }) {
  const copy = cardCopy();
  const parcels = (Array.isArray(tracking) ? tracking : []).filter((p) => p && typeof p.number === "string" && p.number.trim());
  if (parcels.length === 0) return null;
  return (
    <div className="ar-order-ship">
      <small className="ar-order-ship-label">{parcels.length > 1 ? copy.orderShipments : copy.orderShipment}</small>
      <ul className="ar-order-ship-rows">
        {parcels.map((parcel, index) => {
          const day = parcel.shippedAt ? formatDay(parcel.shippedAt) : undefined;
          const href = parcel.url && /^https?:\/\//i.test(parcel.url) ? parcel.url : undefined;
          return (
            <li key={`${parcel.number}-${index}`} className="ar-order-ship-row">
              <span className="ar-order-ship-text">
                <b>{[parcel.provider, parcel.number].filter(Boolean).join(" · ")}</b>
                {day ? <small>{copy.orderShipped(day)}</small> : null}
              </span>
              {href ? (
                <a className="ar-order-ship-link" href={href} target="_blank" rel="noopener noreferrer">
                  {copy.orderTrack}<ArrowUpRight aria-hidden="true" />
                </a>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Picker B, "Miniature e totale": the products' photos stacked and the total
 * big, so the order is recognised without reading; "Vedi dettagli" opens the
 * list and the sums (kept in the page, hidden, so nothing is fetched twice).
 */
function OrderCard({ id, title, variant, items, pricing, choice, tracking, className }: OrderSummaryProps & { variant: OrderSummaryVariant }) {
  const copy = cardCopy();
  const [open, setOpen] = React.useState(false);
  const [outer, inner] = useAutoHeight<HTMLElement>();
  const titleId = `${id}-title`;
  const detailsId = `${id}-details`;
  const currency = pricing.currency || "EUR";
  const decimals = orderDecimals(items, pricing);
  const sub = [choice?.orderId ? `#${choice.orderId}` : "", title, choice?.confirmedAt ? formatDate(choice.confirmedAt) : ""]
    .filter(Boolean).join(" · ");
  const shown = items.slice(0, 3);
  const name = items.length > 1 ? `${items[0].name} ${copy.orderMore(items.length - 1)}` : items[0].name;

  return (
    <section ref={outer} data-slot="order-summary" data-tool-ui-id={id} data-variant={variant} aria-labelledby={titleId}
      className={cn("ar-card ar-order-card ar-order-b ar-m-card", className)}>
      <div ref={inner} className="ar-order-b-inner">
        <div className="ar-order-b-top">
          <div className="ar-order-b-thumbs" data-open={open ? "true" : "false"} data-stagger>
            {shown.map((item) => <Thumb key={item.id} src={item.imageUrl} className="ar-order-b-thumb" />)}
            {items.length > 3 ? <span className="ar-order-b-more" aria-hidden="true">+{items.length - 3}</span> : null}
          </div>
          <div className="ar-order-b-total">
            <small>{copy.orderTotal}</small>
            <b><NumberTicker value={formatCurrency(pricing.total, currency, decimals)} rollIn /></b>
          </div>
        </div>
        <div className="ar-order-b-title">
          <h3 id={titleId} className="ar-order-b-name">{name}</h3>
          {sub ? <p className="ar-order-b-sub">{sub}</p> : null}
        </div>
        <Shipments tracking={tracking} />
        <div id={detailsId} className="ar-order-b-details" hidden={!open}>
          <ul className="ar-order-rows" data-stagger>
            {items.map((item) => <OrderItemRow key={item.id} item={item} currency={currency} decimals={decimals} />)}
          </ul>
          <PricingBreakdown pricing={pricing} decimals={decimals} className="ar-order-break" />
        </div>
        <button type="button" className="ar-text-btn ar-order-b-toggle" aria-expanded={open} aria-controls={detailsId}
          onClick={() => setOpen((v) => !v)}>
          {open ? copy.orderHide : copy.orderShow}<ChevronDown aria-hidden="true" className="ar-chev" />
        </button>
      </div>
    </section>
  );
}

export type OrderSummaryDisplayProps = OrderSummaryProps;

function OrderSummaryDisplay(props: OrderSummaryDisplayProps) {
  return <OrderSummaryRoot {...props} variant="summary" />;
}

export interface OrderSummaryReceiptProps extends Omit<
  OrderSummaryProps,
  "choice"
> {
  choice: OrderDecision;
}

function OrderSummaryReceipt(props: OrderSummaryReceiptProps) {
  return <OrderSummaryRoot {...props} variant="receipt" />;
}

export interface OrderSummaryCompoundComponent {
  (props: OrderSummaryProps): ReactElement;
  Display: (props: OrderSummaryDisplayProps) => ReactElement;
  Receipt: (props: OrderSummaryReceiptProps) => ReactElement;
}

export const OrderSummary: OrderSummaryCompoundComponent = Object.assign(
  OrderSummaryRoot,
  {
    Display: OrderSummaryDisplay,
    Receipt: OrderSummaryReceipt,
  },
);
