"use client";

import * as React from "react";
import { useState } from "react";
import { Search, ShoppingBag, type LucideIcon } from "lucide-react";
import { CardHead } from "@/components/generative-ui/card-head";
import { DrawnCheck } from "@/lib/card-motion";
import {
  EventCards,
  CouponResult,
  AppointmentSlots,
} from "@/components/generative-ui";
import { CardCarousel, type CarouselCard } from "@/components/generative-ui/card-carousel";
import { TableCard } from "@/components/generative-ui/table-card";
import { HandoffCard } from "@/components/generative-ui/handoff-card";
import { AppointmentConfirmation, isBookedAppointment } from "@/components/generative-ui/appointment-confirmation";
import { FeedbackReceipt } from "@/components/generative-ui/feedback-sheet";
import { InfoCard, type BusinessInfo } from "@/components/generative-ui/info-card";
import { FaqListCard, faqListItems } from "@/components/generative-ui/faq-list-card";
import { GeoMap } from "@/components/tool-ui/geo-map";
import { RequestDraft, type DraftField, type DraftSendOutcome } from "@/components/tool-ui/message-draft";
import { OrderSummary } from "@/components/tool-ui/order-summary";
import { QuestionFlow } from "@/components/tool-ui/question-flow";
import { Chart } from "@/components/tool-ui/chart";
import { chartFromModel } from "@/components/tool-ui/chart/from-model";
import { StatsDisplay } from "@/components/tool-ui/stats-display";
import { ConsentCard, type ConsentRequiredComponent } from "@/components/consent-card";
import { widgetCopy } from "@/lib/widget-copy";
import { cardCopy, widgetNames } from "@/lib/card-copy";
import { sendRequestDraftDecision, type DraftDecisionResult } from "@/lib/request-draft-sender";
import { formatProductPrice, priceAmount, productLink } from "@/lib/product-format";
import { moneyDecimals, widgetLocale } from "@/lib/number-format";
import "@/widget-cards.css";

type ToolComponent = {
  id?: string;
  type?: string;
  tool?: string;
  title?: string;
  description?: string;
  status?: string;
  message?: string;
  items?: any[];
  fields?: any[];
};

type ToolPayload = {
  components?: unknown;
  tool_output?: unknown;
};

type Product = {
  id: string;
  title: string;
  description: string;
  price: string;
  /** The store's currency for price ("EUR"), when the source sent one. */
  currency: string;
  image: string;
  url: string;
  badge: string;
  ctaLabel: string;
  /** A room for a stay: the nights and the price of one (price is then the stay total). */
  nights: number;
  pricePerNight: string;
};

type FormField = {
  id: string;
  type: "text" | "textarea" | "email" | "tel" | "number" | "select";
  label: string;
  placeholder?: string;
  required?: boolean;
  description?: string;
  options?: string[];
  autoComplete?: string;
};

export interface GenerativeToolRendererParams {
  toolName?: string | null;
  result?: unknown;
  onSendMessage: (message: string) => void;
  /** The newest answer in the thread, just streamed: pickers may open their sheet by themselves. */
  isLatest?: boolean;
  /** The message the card belongs to: the same question asked again is a new card. */
  messageId?: string;
  /**
   * A newer answer follows this one: its question and booking cards are a record,
   * not a way to send a stale answer (the pick itself is not stored, so a reloaded
   * card could not tell answered from ignored).
   */
  stale?: boolean;
  /**
   * Charts draw their bars in: only for the newest answer, written in this session (defaults to
   * isLatest). A chart in the history, or the last answer of a reloaded thread, is drawn still.
   */
  animate?: boolean;
}

const DEFAULT_MAX_PRODUCTS = 12;
const CHECKOUT_COMPONENT_TYPES = new Set(["fast_checkout", "checkout_form"]);
const PRODUCT_COMPONENT_TYPES = new Set(["product_list", "product_carousel", "product_suggestions", "products"]);
// English subjects the backend generates for its own records, never the visitor's words.
const GENERATED_SUBJECT = /^((quote|callback) request from|richiesta di (preventivo|richiamata) da)\b/i;

const isRecord = (value: unknown): value is Record<string, any> => {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
};

const asArray = (value: unknown): any[] => {
  return Array.isArray(value) ? value : [];
};

const toText = (value: unknown) => {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
};

/** Which question of a guided choice a clarify card is (app/agent.py _clarify_step); 1 when unknown. */
const clarifyStep = (value: unknown): number => {
  const step = Number(value);
  return Number.isInteger(step) && step >= 1 && step <= 50 ? step : 1;
};

/** A clarify option as the model sends it: a string, or an object with a label, value or text. */
const optionLabel = (option: unknown): string => {
  if (isRecord(option)) return toText(option.label ?? option.value ?? option.text).trim();
  return toText(option).trim();
};

const hasToolPrefix = (tool: string, prefix: string) => {
  return tool === prefix || tool.startsWith(`${prefix}_`);
};

const isEcommerceTool = (tool: string) => {
  // Product help answers with a table built by the server (variants, comparison), not product cards.
  if (tool === "product_details") return false;
  return (
    hasToolPrefix(tool, "product_search") ||
    tool.includes("product") ||
    tool.includes("checkout")
  );
};

const isCheckoutComponentType = (type: string) => {
  return CHECKOUT_COMPONENT_TYPES.has(type) || type.includes("checkout");
};

export const extractToolNarrative = (result: unknown, toolName?: string | null) => {
  if (!isRecord(result)) return "";
  const components = asArray(result.components).filter(isRecord) as ToolComponent[];
  const toolOutput = isRecord(result.tool_output) ? result.tool_output : null;
  const tool = toText(toolName).trim().toLowerCase();

  for (const component of components) {
    const candidate = toText(component.message).trim();
    if (candidate) return candidate;
  }

  const outputMessage = toText(toolOutput?.message || toolOutput?.response || toolOutput?.summary).trim();
  if (outputMessage) return outputMessage;

  for (const component of components) {
    const description = toText(component.description).trim();
    if (description) return description;
  }

  if (tool === "product_search") {
    return widgetCopy().foundProducts;
  }
  if (hasToolPrefix(tool, "email_lead")) {
    return widgetCopy().savedContact;
  }
  if (hasToolPrefix(tool, "appointment")) {
    return widgetCopy().updatedAppointment;
  }
  if (tool === "escalate") {
    return widgetCopy().escalated;
  }

  return "";
};

const slug = (value: string, fallback: string) => {
  const normalized = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 32);
  return normalized || fallback;
};

/** The first product image (Store API `images`), thumbnail size when given. */
const firstImage = (value: unknown) => {
  for (const image of asArray(value)) {
    if (typeof image === "string" && image) return image;
    if (isRecord(image)) {
      const src = toText(image.thumbnail) || toText(image.src) || toText(image.url);
      if (src) return src;
    }
  }
  return "";
};

/** A store blurb without its HTML ("<p>Tre modalit&agrave;...</p>"). */
const plainText = (value: string) => {
  if (!/[<&]/.test(value)) return value;
  if (typeof DOMParser === "undefined") return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const doc = new DOMParser().parseFromString(value, "text/html");
  return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
};

const normalizeProduct = (item: unknown): Product => {
  const source = isRecord(item) ? item : {};
  return {
    id: toText(source.id) || toText(source.product_id) || "",
    title: toText(source.title) || toText(source.name) || toText(source.id) || widgetCopy().product,
    description: plainText(toText(source.description) || toText(source.summary) || toText(source.short_description)),
    price: toText(source.price) || toText(source.price_text) || toText(source.amount),
    currency: toText(source.currency) || toText(source.currency_code),
    image: toText(source.image) || toText(source.thumbnail) || firstImage(source.images),
    // A product result links its page on the store (`permalink`).
    url: toText(source.url) || toText(source.link) || toText(source.permalink),
    badge: toText(source.badge),
    ctaLabel: toText(source.cta_label) || toText(source.cta),
    nights: Number.isInteger(Number(source.nights)) && Number(source.nights) > 0 ? Number(source.nights) : 0,
    pricePerNight: toText(source.price_per_night),
  };
};

const normalizeProductItems = (components: ToolComponent[], toolOutput: Record<string, any> | null) => {
  for (const component of components) {
    const type = toText(component.type).trim().toLowerCase();
    if (!PRODUCT_COMPONENT_TYPES.has(type)) continue;
    if (Array.isArray(component.items) && component.items.length > 0) {
      return component.items.slice(0, DEFAULT_MAX_PRODUCTS).map(normalizeProduct);
    }
  }

  if (toolOutput) {
    const fromProducts = asArray(toolOutput.products);
    if (fromProducts.length > 0) {
      return fromProducts.slice(0, DEFAULT_MAX_PRODUCTS).map(normalizeProduct);
    }
    const fromResults = asArray(toolOutput.results);
    if (fromResults.length > 0) {
      return fromResults.slice(0, DEFAULT_MAX_PRODUCTS).map(normalizeProduct);
    }
  }

  return [] as Product[];
};

const normalizeFormFields = (value: unknown): FormField[] => {
  // Two labels that read the same once accents go ("Città", "Cittá") must not
  // share one id: the inputs would share one value.
  const seen = new Set<string>();
  return asArray(value)
    .map((raw, idx): FormField | null => {
      if (!isRecord(raw)) return null;
      const label = toText(raw.label || raw.name || raw.id || widgetCopy().formField(idx + 1)).trim();
      if (!label) return null;
      const sourceType = toText(raw.type || "text").toLowerCase();
      let id = slug(toText(raw.id) || label, `field-${idx + 1}`);
      if (seen.has(id)) id = `${id}-${idx + 1}`;
      seen.add(id);

      const field: FormField = {
        id,
        type:
          sourceType === "textarea" ||
          sourceType === "email" ||
          sourceType === "tel" ||
          sourceType === "number" ||
          sourceType === "select"
            ? (sourceType as FormField["type"])
            : "text",
        label,
      };

      const placeholder = toText(raw.placeholder || raw.hint || "").trim();
      if (placeholder) field.placeholder = placeholder;
      if (typeof raw.required === "boolean") field.required = raw.required;
      const description = toText(raw.description || "").trim();
      if (description) field.description = description;
      const options = asArray(raw.options).map((item) => toText(item)).filter(Boolean);
      if (options.length > 0 && field.type === "select") {
        field.options = options;
      }
      const submitAutocomplete = toText(raw.autoComplete || raw.autocomplete).trim();
      if (submitAutocomplete) field.autoComplete = submitAutocomplete;

      return field;
    })
    .filter((field): field is FormField => Boolean(field));
};

const toToolComponents = (payload: ToolPayload | null): ToolComponent[] => {
  if (!payload) return [];
  return asArray(payload.components).filter(isRecord) as ToolComponent[];
};

const resolveTool = (toolName: string | null | undefined, components: ToolComponent[]) => {
  const fromProps = toText(toolName).trim();
  if (fromProps) return fromProps;
  for (const component of components) {
    const candidate = toText(component.tool).trim();
    if (candidate) return candidate;
  }
  return "tool";
};

const composeFastCheckoutMessage = (values: Record<string, string>, labels: Record<string, string> = {}) => {
  const entries = Object.entries(values)
    .map(([key, value]) => [key, toText(value).trim()] as const)
    .filter(([, value]) => Boolean(value));

  if (entries.length === 0) return null;

  if (entries.length === 1 && entries[0][0].toLowerCase() === "query") {
    return widgetCopy().searchFor(entries[0][1]);
  }

  // The visitor's labels ("Città: Milano"), not the field ids ("citta").
  const lines = entries.map(([key, value]) => `${labels[key] || key}: ${value}`);
  return widgetCopy().checkoutWith(lines.join("\n- "));
};

/** A short form on the card fill (product search refinement, quick checkout). */
function CardForm({ title, description, fields, submitText, icon, onSubmit }: {
  title?: string;
  description?: string;
  fields: FormField[];
  submitText: string;
  icon?: LucideIcon;
  /** False when nothing was sent (every field empty): the form stays usable. */
  onSubmit: (values: Record<string, string>) => boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);
  const baseId = React.useId();
  return (
    <form
      className="ar-card ar-form-card"
      onSubmit={(event) => {
        event.preventDefault();
        if (onSubmit(values)) setSent(true);
      }}
    >
      {title || description ? (
        <CardHead icon={icon} title={title} sub={description} />
      ) : null}
      {fields.map((field) => {
        const id = `${baseId}-${field.id}`;
        const common = {
          id,
          name: field.id,
          required: field.required,
          placeholder: field.placeholder,
          autoComplete: field.autoComplete,
          value: values[field.id] || "",
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
            setValues((v) => ({ ...v, [field.id]: event.target.value })),
        };
        return (
          <label key={field.id} className="ar-field" htmlFor={id}>
            <span className="ar-field-label">{field.label}</span>
            {field.type === "textarea" ? (
              <textarea rows={3} {...common} />
            ) : field.type === "select" ? (
              <select {...common}>
                <option value="" />
                {(field.options || []).map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            ) : (
              <input type={field.type} {...common} />
            )}
            {field.description ? <small className="ar-field-hint">{field.description}</small> : null}
          </label>
        );
      })}
      <button type="submit" className="ar-btn ar-btn--primary" disabled={sent && fields.length > 1}>{submitText}</button>
    </form>
  );
}

/** The products a search or a booking engine returned, as swipeable cards. */
/** "19-21 dic · 2 notti · 2 ospiti" (or "30 dic - 2 gen") from the stay a rooms card carries; "" when unreadable. */
function stayLine(stay: unknown): string {
  if (!isRecord(stay)) return "";
  const day = (value: unknown) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(toText(value));
    return match ? new Date(Date.UTC(+match[1], +match[2] - 1, +match[3])) : null;
  };
  const from = day(stay.check_in);
  const to = day(stay.check_out);
  if (!from || !to || to <= from) return "";
  const copy = cardCopy();
  const locale = widgetLocale();
  const write = (date: Date, parts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { ...parts, timeZone: "UTC" }).format(date).replace(/\.$/, "");
  const sameMonth = from.getUTCMonth() === to.getUTCMonth() && from.getUTCFullYear() === to.getUTCFullYear();
  const dates = sameMonth
    ? `${from.getUTCDate()}-${write(to, { day: "numeric", month: "short" })}`
    : `${write(from, { day: "numeric", month: "short" })} - ${write(to, { day: "numeric", month: "short" })}`;
  const nights = Math.round((to.getTime() - from.getTime()) / 86_400_000);
  const guests = typeof stay.guests === "number" && stay.guests > 0 ? copy.stayGuests(stay.guests) : "";
  return [dates, copy.stayNights(nights), guests].filter(Boolean).join(" · ");
}

function productCards(items: Product[]): CarouselCard[] {
  const copy = cardCopy();
  const locale = widgetLocale();
  // One way of writing money across the carousel: if one price has cents,
  // every price, per night and total shows them ("89,90 €" next to "20,00 €").
  const amounts = items.flatMap((p) => [priceAmount(p.price), p.nights ? priceAmount(p.pricePerNight) : null])
    .filter((v): v is number => v != null);
  const decimals = moneyDecimals(amounts);
  return items.map((p, i) => {
    let price = formatProductPrice(p.price, p.currency, locale, decimals);
    let priceNote = "";
    let priceUnit = "";
    // A room: "86 € a notte", and under it "258 € per 3 notti" for more than one night.
    const night = p.nights && priceAmount(p.pricePerNight) != null ? formatProductPrice(p.pricePerNight, p.currency, locale, decimals) : "";
    if (night) {
      if (p.nights > 1 && price) priceNote = copy.stayTotal(price, p.nights);
      price = night;
      priceUnit = copy.perNight;
    }
    const link = productLink(p.url);
    const label = p.ctaLabel && p.ctaLabel.length <= 18 ? p.ctaLabel : copy.open;
    return {
      id: `${p.id || i}-${p.title}`,
      title: p.title,
      sub: p.description || undefined,
      price: price || undefined,
      priceUnit: priceUnit || undefined,
      priceNote: priceNote || undefined,
      // "1 camera disponibile": the last one left reads as such.
      low: /^1\s/.test(p.badge) || undefined,
      image: /^https?:\/\//i.test(p.image) ? p.image : undefined,
      badge: p.badge || undefined,
      // The whole card opens the product page; the chip says so. The link's
      // name starts with the chip's visible text ("Vedi ...") so a voice
      // command that reads the chip still finds the link (WCAG 2.5.3).
      action: link ? { label } : undefined,
      link: link
        ? { href: link.href, sameSite: link.sameSite, ariaLabel: [`${label} ${p.title}`, [price, priceUnit].filter(Boolean).join(" "), priceNote].filter(Boolean).join(", ") }
        : undefined,
    };
  });
}

/** A request that already went out (after the consent card): only its outcome. */
function SentRequest({ tool, repeated }: { tool: string; repeated: boolean }) {
  const copy = cardCopy();
  const uid = React.useId();
  return (
    <RequestDraft
      id={`sent-${tool}-${uid}`}
      fields={[]}
      sendLabel=""
      outcome="sent"
      sentTitle={repeated ? copy.draftAlreadySent : copy.draftSent}
      showSentTime={!repeated}
    />
  );
}

/** Why a confirm failed, in the visitor's words; final when retrying cannot help. */
function draftFailure(result: Extract<DraftDecisionResult, { ok: false }>): { error: string; final?: boolean } {
  const copy = cardCopy();
  if (result.status === 409) return { error: copy.draftReplaced, final: true };
  if (result.status === 404) return { error: copy.draftMissing, final: true };
  if (result.status === 403) return { error: copy.draftSessionExpired };
  if (result.status === 400 || result.status === 422) return { error: copy.draftInvalid };
  return { error: copy.draftSendError };
}

/**
 * Contact, quote and call-back requests: the visitor reviews what goes to the
 * business and confirms with one tap. With a draft id the tap is what stores
 * and sends the request, corrections typed in the card included; nothing
 * reaches the business before it. Older cards (no draft id) were stored when
 * the assistant called the tool: their corrections go back to the assistant.
 */
function ConfirmableRequest({ tool, data, draft, onSendMessage }: {
  tool: string;
  data: Record<string, any>;
  draft?: { id: string; state: string; confirmedAt: string | null; repeated: boolean };
  onSendMessage: (message: string) => void;
}) {
  const copy = cardCopy();
  // A correction brings a second card for the same tool: ids must not repeat.
  const uid = React.useId();
  const subject = toText(data.subject).trim();
  const body = toText(data.body).trim();
  // The contact a sent request needs (app/request_drafts.py CONTACT_FIELDS): the assistant may prepare the card
  // before the visitor gave it, and the card asks for it before Invia.
  const needs = draft ? (tool === "callback_request" ? ["name", "phone"] : ["name", "email"]) : [];
  const fields: DraftField[] = [
    { id: "name", label: copy.draftName, value: toText(data.name).trim(), required: needs.includes("name") },
    { id: "phone", label: copy.draftPhone, value: toText(data.phone).trim(), inputType: "tel", required: needs.includes("phone") },
    { id: "email", label: copy.draftEmail, value: toText(data.email).trim(), inputType: "email", required: needs.includes("email") },
    ...(subject && !GENERATED_SUBJECT.test(subject) ? [{ id: "subject", label: copy.draftSubject, value: subject }] : []),
    { id: "body", label: copy.draftBody, value: body, multiline: true },
  ];
  const business = widgetNames().business;
  if (draft) {
    // A cancelled draft, or one a newer card replaced, is gone after a reload too.
    if (draft.state === "cancelled" || draft.state === "superseded") return null;
    const sent = draft.state === "confirmed";
    return (
      <RequestDraft
        id={`draft-${tool}-${uid}`}
        fields={fields}
        sendLabel={copy.draftSend(business.length <= 22 ? business : "")}
        to={business || undefined}
        consentLine={copy.draftConsent}
        outcome={sent ? "sent" : undefined}
        sentAt={draft.confirmedAt}
        sentTitle={sent && draft.repeated ? copy.draftAlreadySent : undefined}
        showSentTime={!(sent && draft.repeated)}
        onSend={async (changes): Promise<DraftSendOutcome> => {
          const result = await sendRequestDraftDecision(draft.id, "confirm", changes);
          if ("status" in result) return draftFailure(result);
          if (result.state !== "confirmed") return { error: copy.draftReplaced, final: true };
          return { sentAt: result.confirmedAt, repeated: result.deduped };
        }}
        onCancel={() => void sendRequestDraftDecision(draft.id, "cancel")}
      />
    );
  }
  return (
    <RequestDraft
      id={`draft-${tool}-${uid}`}
      fields={fields}
      sendLabel={copy.draftSend(business.length <= 22 ? business : "")}
      to={business || undefined}
      consentLine={copy.draftConsent}
      onSend={(changes) => {
        const lines = fields
          .filter((f) => f.id in changes && changes[f.id])
          .map((f) => `${f.label}: ${changes[f.id]}`);
        if (lines.length) onSendMessage(copy.draftCorrection(lines.join("\n")));
      }}
    />
  );
}

const infoFromLines = (component: Record<string, any>): BusinessInfo => {
  const info: BusinessInfo = {};
  for (const line of asArray(component.lines)) {
    const label = toText(line?.label).toLowerCase();
    const value = toText(line?.value).trim();
    if (!value) continue;
    if (label === "address" || label === "indirizzo") info.address = value;
    else if (label === "phone" || label === "telefono") info.phone = value;
    else if (label === "email") info.email = value;
    else if (label === "hours" || label === "orari") info.hours = value;
    else if (label === "map" || label === "mappa") info.map_url = value;
  }
  // The status card also carries the structured fields (per-day hours, timezone): prefer them.
  for (const key of ["address", "phone", "email", "map_url", "timezone"] as const) {
    if (toText(component[key]).trim()) (info as Record<string, unknown>)[key] = toText(component[key]).trim();
  }
  if (isRecord(component.hours)) info.hours = component.hours as BusinessInfo["hours"];
  if (typeof component.focus_day === "string" || typeof component.focus_day === "number") info.focus_day = component.focus_day;
  return info;
};

function businessInfoCard(info: Record<string, any>) {
  const place = String(info.name || widgetNames().business || cardCopy().infoPlace);
  if (info.lat && info.lng && Number.isFinite(Number(info.lat)) && Number.isFinite(Number(info.lng))) {
    return (
      <GeoMap
        id="geo-business_info"
        title={place}
        markers={[{
          id: "main",
          lat: Number(info.lat),
          lng: Number(info.lng),
          label: place,
          description: String(info.address || ""),
        }]}
        address={info.address ? String(info.address) : undefined}
        phone={info.phone ? String(info.phone) : undefined}
        hours={isRecord(info.hours) ? info.hours : undefined}
        timezone={info.timezone ? String(info.timezone) : undefined}
        mapUrl={info.map_url || info.mapUrl ? String(info.map_url || info.mapUrl) : undefined}
      />
    );
  }
  return <InfoCard info={info as BusinessInfo} />;
}

/** Actions that end in a line, not a card: the result is one fact ("Email registrata · mario@rossi.it"). */
const RECEIPT_TOOLS = new Set([
  "email_lead", "email_lead_update", "email_lead_delete", "newsletter_subscribe", "event_register",
  "appointment_update", "appointment_delete", "job_application", "property_inquiry",
]);

function ReceiptLine({ component }: { component: Record<string, any> }) {
  const title = toText(component.title).trim();
  if (!title) return null;
  const detail = toText(asArray(component.lines).filter(isRecord).map((line) => toText(line.value).trim()).find(Boolean));
  return (
    <p className="ar-receipt">
      <span className="ar-receipt-check" aria-hidden="true"><DrawnCheck /></span>
      <span><b>{title}</b>{detail ? <> · {detail}</> : null}</span>
    </p>
  );
}

function ErrorFallback() {
  return <p className="ar-note ar-note--start">{cardCopy().toolError}</p>;
}

export function buildGenerativeToolComponent({
  toolName,
  result,
  onSendMessage,
  isLatest = false,
  messageId,
  stale = false,
  animate = isLatest,
}: GenerativeToolRendererParams): React.ReactNode | null {
  try {
  const payload = isRecord(result) ? (result as ToolPayload) : null;
  if (!payload) return null;

  const components = toToolComponents(payload);
  const toolOutput = isRecord(payload.tool_output) ? payload.tool_output : null;
  const tool = resolveTool(toolName, components).toLowerCase().replace(/-/g, "_");

  // One card per answer: the visitor's pending step (consent, then a request
  // to confirm) wins over a table or chart the same answer also carried,
  // otherwise the request could never be sent.
  const pending = (c: ToolComponent) =>
    toText(c.type).trim().toLowerCase() === "consent_required" ? 0 : toText((c as Record<string, any>).draft_id) ? 1 : 2;
  // Among drafts the newest wins: a later call in the same answer replaced the earlier one.
  const ordered = components
    .map((component, index) => ({ component, index }))
    .sort((a, b) => pending(a.component) - pending(b.component)
      || (pending(a.component) === 1 ? b.index - a.index : a.index - b.index))
    .map(({ component }) => component);

  // ── Generative UI: component-type routing ──
  for (const component of ordered) {
    const type = toText(component.type).trim().toLowerCase();

    if (type === "consent_required") {
      return (
        <ConsentCard
          component={component as ConsentRequiredComponent}
          onSendMessage={onSendMessage}
        />
      );
    }
    if (type === "clarify" || type === "question_flow") {
      const opts = asArray(component.items || (component as any).options)
        .map((option) => ({ label: optionLabel(option), description: isRecord(option) ? toText(option.description ?? option.detail).trim() : "" }))
        .filter((option) => option.label);
      if (opts.length) {
        return (
          <QuestionFlow
            id={messageId ? `qf-${tool}-${messageId}` : `qf-${tool}`}
            step={clarifyStep((component as any).step)}
            showProgress={(component as any).guided === true}
            title={toText((component as any).question || component.message || component.title) || widgetCopy().chooseOption}
            options={opts.map((option, i) => ({ id: `opt-${i}`, label: option.label, description: option.description || undefined }))}
            autoOpen={isLatest}
            stale={stale}
            onAnswer={onSendMessage}
          />
        );
      }
    }
    if (type === "appointment_slots") {
      return <AppointmentSlots component={component as any} onSendMessage={onSendMessage} autoOpen={isLatest} stale={stale} />;
    }
    if (type === "event_list") {
      return <EventCards component={component as any} onSendMessage={onSendMessage} />;
    }
    if (type === "faq_list") {
      // faq_search's entries: nothing to show when none has a question and an answer.
      if (faqListItems((component as any).items).length === 0) continue;
      return <FaqListCard component={component as any} />;
    }
    if (type === "geo_map" || type === "map" || type === "locations") {
      // business_info names an unnamed place "Location" / "Our Location" in English.
      const place = widgetNames().business || cardCopy().infoPlace;
      const local = (value: unknown) => (/^(our )?location$/i.test(toText(value).trim()) ? place : value);
      // Coordinates sometimes arrive as numeric strings ("45.46").
      const coord = (value: unknown) => (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : value);
      const markers = asArray((component as any).markers)
        .map((m) => (isRecord(m) ? { ...m, lat: coord(m.lat), lng: coord(m.lng), label: local(m.label) } : m));
      return <GeoMap {...(component as any)} title={local((component as any).title)} markers={markers} />;
    }
    if (type === "order_summary" || type === "cart") {
      return <OrderSummary {...(component as any)} />;
    }
    if (type === "data_table" || type === "table") {
      const rows = asArray((component as any).data);
      // Empty generated tables are renderer metadata, not useful chat content.
      // Continue so a later component or the narrative can represent the result.
      if (rows.length === 0) continue;
      // A store search that found products shows them as product cards (link
      // to the product page, store currency) below, not as the table the
      // model may have written from the same results: that table has no links.
      if (isEcommerceTool(tool) && normalizeProductItems(components, toolOutput).length > 0) continue;
      return <TableCard component={{ ...(component as any), data: rows }} onSendMessage={onSendMessage} />;
    }
    if (type === "chart" || type === "bar_chart" || type === "line_chart" || type === "area_chart") {
      // Chart component's `type` prop is "bar"|"line", different from the routing type
      const chartType = (component as any).chart_type || (type === "bar_chart" ? "bar" : type === "line_chart" ? "line" : "bar");
      // The model's arguments as written: numbers as strings, series as keys or missing, no data.
      const plot = chartFromModel(component as Record<string, unknown>);
      if (!plot) continue;
      return <Chart {...(component as any)} {...plot} type={chartType} animate={animate} />;
    }
    if (type === "stats" || type === "stats_display") {
      const language = String((typeof window !== "undefined" && (window as any).AlphaRecallChat?.language) || "it");
      return <StatsDisplay locale={language.startsWith("it") ? "it-IT" : language} {...(component as any)} />;
    }
    if (PRODUCT_COMPONENT_TYPES.has(type) && !isEcommerceTool(tool)) {
      // Booking engines (restaurant tables, rooms) send their options as a product list.
      // A turn that searched and then made a cart link shows the cart card: the
      // search results are the step before what the visitor asked for.
      const cartCard = components.find((c) => toText(c.id).startsWith("cart-link-"));
      if (cartCard && cartCard !== component) continue;
      const items = asArray(component.items).slice(0, DEFAULT_MAX_PRODUCTS).map(normalizeProduct);
      if (items.length) {
        const label = toText(component.title) || undefined;
        return <CardCarousel items={productCards(items)} label={label} meta={stayLine((component as any).stay) || label} />;
      }
    }
    if (type === "tool_status" && toText(component.tool).toLowerCase() === "coupon_check") {
      return <CouponResult component={component as any} onSendMessage={onSendMessage} live={isLatest} />;
    }
    // tool_status for known tools → render via tool-name routing using toolOutput data
    if (type === "tool_status") {
      const ctool = toText(component.tool).toLowerCase().replace(/-/g, "_");
      const cData = component as Record<string, any>;
      if (toText(cData.status).toLowerCase() === "error") return null;
      // contact/quote/callback → review card (user confirms before "sending")
      if (ctool === "contact_form" || ctool === "quote_request" || ctool === "callback_request") {
        // Merge component data (always present) with toolOutput (may be null)
        const tOut = (toolOutput || {}) as Record<string, any>;
        const draftId = toText(cData.draft_id).trim();
        if (draftId) {
          return (
            <ConfirmableRequest
              tool={ctool}
              onSendMessage={onSendMessage}
              draft={{
                id: draftId,
                state: toText(cData.draft_state).trim() || "draft",
                confirmedAt: toText(cData.confirmed_at).trim() || null,
                repeated: !!cData.deduped,
              }}
              data={{
                name: cData.name || "",
                email: cData.email || "",
                phone: cData.phone || "",
                subject: cData.subject || "",
                body: cData.body || "",
              }}
            />
          );
        }
        const email = tOut.email || cData.email || "";
        // After a consent gate the request has already gone out and the
        // status carries no contact data: show what happened, not a draft.
        const status = toText(cData.status).toLowerCase();
        if (!email && (status === "submitted" || status === "saved" || toolOutput?.submission_id != null)) {
          const repeated = !!toolOutput?.deduped || /gia|già|already/i.test(toText(cData.title));
          return <SentRequest tool={ctool} repeated={repeated} />;
        }
        if (email) {
          return (
            <ConfirmableRequest
              tool={ctool}
              onSendMessage={onSendMessage}
              data={{
                name: tOut.name || cData.name || "",
                email,
                phone: tOut.phone || cData.phone || "",
                subject: tOut.subject || cData.subject || "",
                body: tOut.message || tOut.service_description || tOut.reason || cData.body || tOut.summary || tOut.response || "",
              }}
            />
          );
        }
      }
      if (ctool === "feedback") {
        return <FeedbackReceipt component={cData} />;
      }
      if (ctool === "escalate") {
        return <HandoffCard component={cData} onSendMessage={onSendMessage} live={isLatest} />;
      }
      if (ctool === "business_info") {
        // "Mostrameli in una tabella": the table the model built (display) from
        // these details is what the visitor asked for; it renders below.
        if (ordered.some((c) => ["data_table", "table"].includes(toText(c.type).trim().toLowerCase()) && asArray((c as any).data).length > 0)) continue;
        const info = { ...(isRecord(toolOutput?.info) ? toolOutput.info : {}), ...infoFromLines(cData) };
        return businessInfoCard(info);
      }
      // A booked or requested appointment: the confirmation card. A taken slot
      // ("error") was filtered above; a calendar clash arrives as appointment_slots.
      if (ctool === "appointment" && isBookedAppointment(cData)) {
        return <AppointmentConfirmation component={cData} />;
      }
      // An action with no card of its own: one line that says what was done (owner pick 2026-12-11,
      // "Riga con spunta"). A lookup, a miss or a failure is no receipt.
      if (RECEIPT_TOOLS.has(ctool) && !["not_found", "failed"].includes(toText(cData.status).toLowerCase())) {
        return <ReceiptLine component={cData} />;
      }
      return null;
    }
  }

  const out = toolOutput as Record<string, any> | null;

  if (tool === "event_list" || tool === "event-list") {
    const events = asArray(out?.events).filter(isRecord);
    if (events.length > 0) {
      return <EventCards component={{ events: events as any }} onSendMessage={onSendMessage} />;
    }
    return null;
  }
  if (tool === "clarify") {
    const opts = asArray(out?.options).map(optionLabel).filter(Boolean);
    if (opts.length) {
      return (
        <QuestionFlow
          id={messageId ? `qf-clarify-${messageId}` : "qf-clarify"}
          step={1}
          title={toText(out?.question || out?.message) || widgetCopy().chooseOption}
          options={opts.map((label, i) => ({ id: `opt-${i}`, label }))}
          autoOpen={isLatest}
          stale={stale}
          onAnswer={onSendMessage}
        />
      );
    }
    // No usable option: the answer's text carries the question.
    return null;
  }
  if (tool === "coupon_check") {
    return <CouponResult component={(out || {}) as any} onSendMessage={onSendMessage} live={isLatest} />;
  }

  // Business info → map card when the profile has coordinates, details card otherwise
  if (tool === "business_info" || tool === "business-info") {
    const info = out?.info || out;
    if (isRecord(info)) return businessInfoCard(info);
  }

  // Contact form / Quote / Callback → review card
  if (tool === "contact_form" || tool === "quote_request" || tool === "callback_request") {
    const email = out?.email || "";
    if (email) {
      return (
        <ConfirmableRequest
          tool={tool}
          onSendMessage={onSendMessage}
          data={{
            name: out?.name || "",
            email,
            phone: out?.phone || "",
            subject: out?.subject || "",
            body: out?.message || out?.summary || out?.response || out?.service_description || out?.reason || "",
          }}
        />
      );
    }
  }

  if (tool === "escalate" && out && toText(out.status).toLowerCase() !== "error" && !out.error) {
    return <HandoffCard component={{ status: out.status, channel: out.channel }} onSendMessage={onSendMessage} live={isLatest} />;
  }

  // Tools that don't need a rich component — agent's text response is sufficient:
  // appointment, email_lead, feedback, newsletter_subscribe (faq_search shows its
  // faq_list component above when it found entries)
  // These return null so only the AI text shows (no component card).

  if (!isEcommerceTool(tool)) {
    return null;
  }

  const productItems = normalizeProductItems(components, toolOutput);
  const blocks: React.ReactNode[] = [];

  if (productItems.length > 0) {
    blocks.push(
      <CardCarousel key="tool-product-search" items={productCards(productItems)} label={widgetCopy().productResults} />,
      <CardForm
        key="tool-product-refine"
        icon={Search}
        title={widgetCopy().refineSearch}
        fields={[{ id: "query", type: "text", label: widgetCopy().search, placeholder: toText(toolOutput?.query) || widgetCopy().searchAnother }]}
        submitText={widgetCopy().search}
        onSubmit={(values) => {
          const query = toText(values.query).trim();
          if (!query) return false;
          onSendMessage(widgetCopy().searchFor(query));
          return true;
        }}
      />,
    );
  }

  components.forEach((component, idx) => {
    const type = toText(component.type).trim().toLowerCase();
    if (!type || !isCheckoutComponentType(type)) return;
    const fields = normalizeFormFields(component.fields);
    if (fields.length === 0) return;

    blocks.push(
      <CardForm
        key={`fast-checkout-${idx}`}
        icon={ShoppingBag}
        title={toText(component.title) || widgetCopy().quickCheckout}
        description={toText(component.description) || widgetCopy().quickCheckoutHint}
        fields={fields}
        submitText={toText((component as any).submitText || (component as any).submit_text) || widgetCopy().continue}
        onSubmit={(values) => {
          const message = composeFastCheckoutMessage(values, Object.fromEntries(fields.map((field) => [field.id, field.label])));
          if (!message) return false;
          onSendMessage(message);
          return true;
        }}
      />,
    );
  });

  if (blocks.length === 0) return null;

  return <>{blocks}</>;
  } catch (err) {
    if (typeof console !== "undefined") console.warn("GenUI render error:", err);
    return <ErrorFallback />;
  }
}
