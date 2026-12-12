import { memo, useEffect, useState } from "react";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { Status } from "@/admin/components/shared/kit";
import type { ChatMessage } from "@/admin/hooks/use-conversations";
import { ExternalLink } from "@/components/icons";
import { tf } from "./inbox-format";
import {
  hasOrderTurn, orderDay, orderMoney, orderStatusTone, requestLabelKey, webLink,
  type OrderPanelData, type RecentOrder, type StaffOrder,
} from "./order-model";

interface OrderPanelProps {
  threadId: number;
  messages: ChatMessage[];
}

/**
 * The orders of the conversation, in the right pane of Messaggi: the order a return or
 * parcel request is about, the ones the shopper was shown, and their other recent orders.
 * Read-only. The store is asked only when the assistant worked on an order in this chat,
 * and again when a new order turn arrives.
 */
export const OrderPanel = memo(OrderPanelView);

function OrderPanelView({ threadId, messages }: OrderPanelProps) {
  const { t, lang } = useApp();
  const wanted = hasOrderTurn(messages);
  // A new order turn (a second order, a request after a lookup) reads again.
  const turns = wanted ? messages.filter((m) => m.tool === "order_lookup" || m.tool === "order_request").length : 0;
  const [state, setState] = useState<{ threadId: number; data: OrderPanelData } | null>(null);

  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    apiFetch<OrderPanelData>(`/chat-threads/${threadId}/orders`, { cache: "reload" })
      .then((data) => { if (alive && data && Array.isArray(data.orders)) setState({ threadId, data }); })
      .catch(() => { /* the conversation reads fine without its orders */ });
    return () => { alive = false; };
  }, [threadId, wanted, turns]);

  const data = wanted && state?.threadId === threadId ? state.data : null;
  if (!data || data.orders.length === 0) return null;
  const recent = Array.isArray(data.recent) ? data.recent : [];
  const storeOff = !data.store?.available;
  // WooCommerce decides who reads orders: without its permission only the number and the request are sent.
  const restricted = !!data.store?.restricted;

  return (
    <>
      <section className="ar-ctx-section" aria-labelledby={`ctx-ord-${threadId}`}>
        <h4 id={`ctx-ord-${threadId}`} className="ark-lbl">{t(data.orders.length > 1 ? "inboxPage.orders.titleMany" : "inboxPage.orders.title")}</h4>
        {restricted
          ? <p className="ar-ord-note">{t(data.orders.length > 1 ? "inboxPage.orders.restrictedMany" : "inboxPage.orders.restricted")}</p>
          : storeOff && <p className="ar-ord-note">{t("inboxPage.orders.storeOff")}</p>}
        <ul className="ar-ctx-cards">
          {data.orders.map((order, index) => (
            <OrderCard key={order.order_id || `${order.order_number}-${index}`} order={order} storeOff={storeOff || restricted} storeTracks={!!data.store?.tracking} lang={lang} />
          ))}
        </ul>
      </section>
      {!restricted && recent.length > 0 && (
        <section className="ar-ctx-section" aria-labelledby={`ctx-ord-recent-${threadId}`}>
          <h4 id={`ctx-ord-recent-${threadId}`} className="ark-lbl">{t("inboxPage.orders.recent")}</h4>
          <ul className="ar-ord-recent">
            {recent.map((order) => <RecentRow key={String(order.order_id)} order={order} lang={lang} />)}
          </ul>
        </section>
      )}
    </>
  );
}

function OrderCard({ order, storeOff, storeTracks, lang }: { order: StaffOrder; storeOff: boolean; storeTracks: boolean; lang: string }) {
  const { t } = useApp();
  const requestKey = requestLabelKey(order.request_kind);
  const items = Array.isArray(order.items) ? order.items : [];
  const parcels = (Array.isArray(order.tracking) ? order.tracking : []).filter((p) => p && p.number);
  const editUrl = webLink(order.edit_url);
  const customer = order.customer;
  const how = order.verified_via === "account" ? t("inboxPage.orders.viaAccount") : t("inboxPage.orders.viaCode");

  return (
    <li className="ar-ctx-card ar-ord">
      <div className="ar-ctx-card-top">
        <b>{tf(t, "inboxPage.orders.number", { number: order.order_number || order.order_id || "" })}</b>
        {order.found && order.status_label ? <Status tone={orderStatusTone(order.status)}>{order.status_label}</Status> : null}
      </div>

      {requestKey && (
        <div className="ar-ord-request">
          <b>{t(requestKey)}</b>
          <span>{t("inboxPage.orders.request.pending")}</span>
          {order.request_note ? <q>{order.request_note}</q> : null}
        </div>
      )}

      {!order.found && !storeOff && <span className="ar-ctx-card-detail">{t("inboxPage.orders.gone")}</span>}

      {order.found && (
        <>
          <dl className="ar-ord-facts">
            {order.created_at ? <><dt>{t("inboxPage.orders.date")}</dt><dd>{orderDay(order.created_at, lang)}</dd></> : null}
            {order.pricing ? <><dt>{t("inboxPage.orders.total")}</dt><dd>{orderMoney(order.pricing.total, order.pricing.currency, lang)}</dd></> : null}
            {order.payment_method ? <><dt>{t("inboxPage.orders.payment")}</dt><dd>{order.payment_method}</dd></> : null}
            {order.shipping?.destination || order.shipping?.method ? (
              <><dt>{t("inboxPage.orders.shipTo")}</dt><dd>{[order.shipping?.destination, order.shipping?.method].filter(Boolean).join(" · ")}</dd></>
            ) : null}
          </dl>

          {items.length > 0 && (
            <ul className="ar-ord-items" aria-label={t("inboxPage.orders.items")}>
              {items.map((item) => (
                <li key={item.id}>{(item.quantity ?? 1) > 1 ? `${item.quantity} × ${item.name}` : item.name}</li>
              ))}
            </ul>
          )}

          <div className="ar-ord-ship">
            {parcels.length === 0 ? (
              <span className="ar-ord-quiet">{t(storeTracks ? "inboxPage.orders.noShipment" : "inboxPage.orders.noTracking")}</span>
            ) : parcels.map((parcel, index) => {
              const href = webLink(parcel.url);
              const day = orderDay(parcel.shipped_at, lang);
              return (
                <div key={`${parcel.number}-${index}`} className="ar-ord-parcel">
                  <span>{[parcel.provider, parcel.number].filter(Boolean).join(" · ")}</span>
                  {day ? <small>{tf(t, "inboxPage.orders.shipped", { date: day })}</small> : null}
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="ar-ctx-link ark-focus">
                      {t("inboxPage.orders.track")}<ExternalLink aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
              );
            })}
          </div>

          <div className="ar-ord-who">
            {customer?.name ? <span>{customer.name}</span> : null}
            {customer?.email ? <span>{customer.email}</span> : null}
            <small>{[customer?.registered ? t("inboxPage.orders.registered") : t("inboxPage.orders.guest"), how].join(", ")}</small>
          </div>

          {editUrl && (
            <a href={editUrl} target="_blank" rel="noopener noreferrer" className="ar-ctx-link ark-focus">
              {t("inboxPage.orders.open")}<ExternalLink aria-hidden="true" />
            </a>
          )}
        </>
      )}
    </li>
  );
}

function RecentRow({ order, lang }: { order: RecentOrder; lang: string }) {
  const { t } = useApp();
  const meta = [orderDay(order.created_at, lang, false), orderMoney(order.total, order.currency, lang)].filter(Boolean).join(" · ");
  return (
    <li className="ar-ord-recent-row">
      <span className="ar-ord-recent-main">
        <b>{tf(t, "inboxPage.orders.short", { number: order.order_number || String(order.order_id) })}</b>
        <small>{meta}</small>
      </span>
      {order.status_label ? <Status tone={orderStatusTone(order.status)}>{order.status_label}</Status> : null}
    </li>
  );
}
