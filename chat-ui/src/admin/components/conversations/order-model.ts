/**
 * The orders of a Messaggi conversation, as the plugin answers
 * `GET /chat-threads/{id}/orders` (class-ar-rest.php get_conversation_orders):
 * the API says which orders the shopper was shown or asked about, WooCommerce on
 * this site says what they are. Read-only: nothing here changes an order.
 */
import type { Tone } from "@/admin/components/shared/kit";
import type { ChatMessage } from "@/admin/hooks/use-conversations";

export type OrderRequestKind = "return" | "missing" | "damaged";

export interface StaffShipment { provider?: string; number: string; url?: string; shipped_at?: string }
export interface StaffOrderItem { id: string; name: string; quantity?: number; unitPrice?: number }

export interface StaffOrder {
  /** Absent for a user who may not read orders in WooCommerce (`restricted`). */
  order_id?: string;
  order_number: string;
  /** "account": signed in to the shop; "code": the one-time code sent to the billing e-mail. */
  verified_via: "account" | "code" | string;
  request_kind: OrderRequestKind | string | null;
  request_note: string | null;
  case_id: number | null;
  /** When the order joined this conversation. */
  attached_at?: string | null;
  /** False: the store no longer has it (or WooCommerce is off). Only the fields above are set. */
  found: boolean;
  /** This user may not read orders in WooCommerce: only the number and the kind of request are sent. */
  restricted?: boolean;
  status?: string;
  status_label?: string;
  /** The order's own date. */
  created_at?: string | null;
  items?: StaffOrderItem[];
  pricing?: { subtotal?: number; shipping?: number; discount?: number; tax?: number; total: number; currency?: string };
  tracking?: StaffShipment[];
  tracking_available?: boolean;
  customer?: { name?: string; email?: string; registered?: boolean };
  shipping?: { destination?: string; method?: string };
  payment_method?: string;
  /** Only for a user who may open orders in WooCommerce. */
  edit_url?: string | null;
}

export interface RecentOrder {
  order_id: number | string;
  order_number: string;
  status?: string;
  status_label?: string;
  created_at?: string | null;
  total?: number;
  currency?: string;
  item_count?: number;
  has_tracking?: boolean;
}

export interface OrderPanelData {
  /** `restricted`: the user lacks WooCommerce's permission to read orders; nothing was read from the store. */
  store: { available: boolean; tracking: boolean; restricted?: boolean };
  orders: StaffOrder[];
  recent: RecentOrder[];
}

const ORDER_TOOLS = new Set(["order_lookup", "order_request"]);

/** Only a chat where the assistant worked on an order asks the store for it. */
export function hasOrderTurn(messages: ChatMessage[]): boolean {
  return messages.some((message) => message.role === "assistant" && !!message.tool && ORDER_TOOLS.has(message.tool));
}

const REQUEST_KEYS: Record<string, string> = {
  return: "inboxPage.orders.request.return",
  missing: "inboxPage.orders.request.missing",
  damaged: "inboxPage.orders.request.damaged",
};

export function requestLabelKey(kind: string | null | undefined): string | null {
  return (kind && REQUEST_KEYS[kind]) || null;
}

/** WooCommerce's own states; a custom one stays neutral. */
export function orderStatusTone(status: string | undefined): Tone {
  switch (status) {
    case "completed": return "accent";
    case "processing": return "info";
    case "on-hold":
    case "pending": return "warn";
    case "cancelled":
    case "failed":
    case "refunded": return "red";
    default: return "mute";
  }
}

const locale = (lang: string) => (lang === "en" ? "en-GB" : "it-IT");

export function orderMoney(amount: number | undefined, currency: string | undefined, lang: string): string {
  if (typeof amount !== "number" || !isFinite(amount)) return "";
  try {
    return new Intl.NumberFormat(locale(lang), { style: "currency", currency: currency || "EUR" }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || ""}`.trim();
  }
}

/** "1 dic 2026" ("9 dic" when `year` is false). A date without time is the day the store wrote. */
export function orderDay(value: string | null | undefined, lang: string, year = true): string {
  if (!value) return "";
  const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dayOnly ? new Date(Date.UTC(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]))) : new Date(value);
  if (isNaN(date.getTime())) return "";
  return date.toLocaleDateString(locale(lang), {
    day: "numeric", month: "short", ...(year ? { year: "numeric" as const } : {}), ...(dayOnly ? { timeZone: "UTC" } : {}),
  });
}

/** A link is shown only when it is a web address. */
export function webLink(url: string | null | undefined): string | undefined {
  return url && /^https?:\/\//i.test(url) ? url : undefined;
}
