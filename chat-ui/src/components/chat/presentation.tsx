import * as React from "react";
import {
  ArrowUp,
  BookOpen,
  Brain,
  CalendarDays,
  Clock,
  CreditCard,
  FileText,
  Globe,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Search,
  Send,
  Sparkle,
  Tag,
  Square,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { ChatSheet } from "./sheet";
import { AttachmentDraftList, AttachmentPicker, type AttachmentDraft } from "./attachments";
import { clampText, WELCOME_MESSAGE_MAX } from "@/lib/widget-limits";
import { useMessageLimit } from "@/lib/message-limit";

/** Transport-free widget primitives. Support and visitor chat own their state. */

function initialOf(name: string) {
  const letter = name.trim().match(/\p{L}|\p{N}/u)?.[0];
  return letter ? letter.toUpperCase() : "?";
}

/**
 * The assistant's face: the tenant logo/portrait when there is one, otherwise
 * its initial on the brand color. Initials keep their fill (they are not an
 * icon tile); there is never a tinted square behind an icon.
 */
export function AssistantAvatar({ name, imageUrl, size = "md", className }: {
  name: string; imageUrl?: string | null; size?: "sm" | "md" | "lg"; className?: string;
}) {
  const cls = `ar-avatar ar-avatar--${size}${className ? ` ${className}` : ""}`;
  if (imageUrl) return <img src={imageUrl} alt={name} className={`${cls} ar-avatar--image`} />;
  return <span className={`${cls} ar-avatar--initial`} aria-hidden="true">{initialOf(name)}</span>;
}

/** Who wrote a turn that is not the assistant (a person from the team). */
export function ChatIdentity({ name, human = false }: { name: string; human?: boolean }) {
  return (
    <div className="ar-message-identity">
      <span className="ar-message-avatar" aria-hidden="true">
        {human ? <UserRound /> : <Sparkle />}
      </span>
      <span>{name}</span>
    </div>
  );
}

export type StatusIconKind = "calendar" | "mail" | "send" | "phone" | "search" | "tag" | "person" | "spark" | "brain";

const STATUS_ICONS: Record<StatusIconKind, LucideIcon> = {
  calendar: CalendarDays, mail: Mail, send: Send, phone: Phone, search: Search, tag: Tag, person: UserRound, spark: Sparkle, brain: Brain,
};

/**
 * The icon of every tool the API can name in a `tool_start` (TOOL_DOCS in app/agent.py), by what it does for the
 * visitor. A new tool gets its line here: src/__tests__/widget-live-status.test.tsx fails until it has one.
 */
export const TOOL_STATUS_ICONS: Record<string, StatusIconKind> = {
  appointment_availability: "calendar",
  appointment: "calendar", appointment_get: "calendar", appointment_update: "calendar", appointment_delete: "calendar",
  event_list: "calendar", event_register: "calendar",
  email_lead: "mail", email_lead_get: "mail", email_lead_update: "mail", email_lead_delete: "mail",
  newsletter_subscribe: "mail",
  contact_form: "send", quote_request: "send", feedback: "send",
  callback_request: "phone",
  knowledge_search: "search", faq_search: "search", product_search: "search", order_lookup: "search",
  product_details: "search", shipping_quote: "search",
  business_info: "search",
  coupon_check: "tag", cart_link: "tag",
  escalate: "person", order_request: "person",
  clarify: "spark", display: "spark",
};

/** Which icon stands for the tool that is running: by what it does for the visitor, not by its name. */
export function statusIconKind(tool: string | null | undefined): StatusIconKind {
  const name = String(tool || "").toLowerCase().replace(/-/g, "_");
  // No tool: the assistant is thinking, with the brain (owner 2026-12-14: a plain loader was tried in 0.8.8 and reverted).
  if (!name) return "brain";
  const known = Object.prototype.hasOwnProperty.call(TOOL_STATUS_ICONS, name) ? TOOL_STATUS_ICONS[name] : null;
  if (known) return known;
  // A name this build does not know (a newer API, a card type): the nearest family.
  if (/^(appointment|event_)|availability/.test(name)) return "calendar";
  if (/^(email_lead|newsletter)/.test(name)) return "mail";
  if (/callback/.test(name)) return "phone";
  if (/search|lookup|^faq/.test(name)) return "search";
  if (/coupon|cart/.test(name)) return "tag";
  return "spark";
}

/**
 * "Controllo gli orari liberi...": what the assistant is doing while the turn runs. One light line, no bubble
 * (owner pick 2026-12-11, "Riga viva"): the icon of the action moves, the text shimmers, and the line goes
 * when the answer arrives.
 */
export function ChatWorking({ children, tool }: { children: React.ReactNode; tool?: string | null }) {
  const kind = statusIconKind(tool);
  const Icon = STATUS_ICONS[kind];
  return (
    <div className="ar-working" role="status" data-kind={kind}>
      <Icon className="ar-working-icon" aria-hidden="true" />
      {children}
    </div>
  );
}

export function ChatWelcome({ title, subtitle, intro, avatar }: {
  title?: string; subtitle?: string; intro?: string; avatar?: React.ReactNode;
}) {
  return (
    <div className="ar-welcome">
      {avatar}
      {/* The greeting reads as the assistant's first messages: one bubble per
          line, grouped under one avatar like any other answer. */}
      <div className="ar-welcome-bubbles">
        {/* The title is clamped (see .ar-welcome-clamp): a long one used to grow
            upward under the header. The full text stays in the tooltip. */}
        {intro || title ? (
          <h2 className="ar-welcome-title" title={title && title.length > 60 ? title : undefined}>
            {intro ? <span className="ar-welcome-intro">{intro}</span> : null}
            {intro && title ? " " : null}
            {title ? <span className="ar-welcome-clamp" data-plain={intro ? undefined : ""}>{title}</span> : null}
          </h2>
        ) : null}
        {/* Same cap as the editor and the PHP save; a longer text saved before it is cut on a word. */}
        {subtitle ? <p className="ar-welcome-text">{clampText(subtitle, WELCOME_MESSAGE_MAX)}</p> : null}
      </div>
    </div>
  );
}

const STARTER_ICONS: Array<[RegExp, LucideIcon]> = [
  [/prezz|cost|tariff|listino|pagament|rate\b|price|cost|pay/i, FileText],
  [/orari|apert|chius|quando|sabato|domenica|hours|open|close/i, Clock],
  [/prenot|appuntament|visita|disponib|book|appointment|slot/i, CalendarDays],
  [/dove|indirizz|parcheg|raggiung|where|address|parking/i, MapPin],
  [/telefon|chiam|contatt|phone|call|contact/i, Phone],
  [/carta|bancomat|fattur|card|invoice/i, CreditCard],
];

/** A quiet icon picked from what the question is about; never decorative noise. */
export function starterIcon(question: string): LucideIcon {
  for (const [pattern, icon] of STARTER_ICONS) if (pattern.test(question)) return icon;
  return MessageCircle;
}

export function ChatSuggestions({ questions, onPick, disabled }: {
  questions: string[]; onPick: (question: string) => void; disabled: boolean;
}) {
  return (
    <div className="ar-starter-chips">
      {questions.map((question, index) => {
        const Icon = starterIcon(question);
        return (
          <button key={question} type="button" className="ar-starter-chip"
            style={{ animationDelay: `${0.12 + index * 0.06}s` }}
            disabled={disabled} onClick={() => onPick(question)}>
            <Icon aria-hidden="true" /><span>{question}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Follow-up questions from the answer's <<FOLLOWUPS>> trailer. They sit at the
 * end of the thread, right after the last answer, and scroll with it (never
 * pinned on the composer); they wrap onto new lines (a chip is never cut at
 * the panel's edge). The caller hides them while the visitor is typing.
 */
export function ChatFollowups({ items, onPick, disabled, label, hidden = false }: {
  items: string[]; onPick: (question: string) => void; disabled?: boolean; label?: string;
  /** Out of sight and out of reach, but still holding its height (the visitor is typing). */
  hidden?: boolean;
}) {
  if (!items.length) return null;
  return (
    <div className="ar-followups" role="group" aria-label={label}
      {...(hidden ? { "aria-hidden": true, inert: true, "data-hidden": "", style: { visibility: "hidden" as const } } : {})}>
      {items.map((item) => (
        <button key={item} type="button" className="ar-followup" disabled={disabled} onClick={() => onPick(item)}>
          {item}
        </button>
      ))}
    </div>
  );
}

export type ChatSourceItem = { title: string; url: string | null };

/** "studiolumen.it/servizi/igiene/" from a full address; the bare host for the home page. */
function sourceAddress(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "");
    return parsed.pathname && parsed.pathname !== "/" ? host + decodeURI(parsed.pathname) : host;
  } catch {
    return url;
  }
}

/**
 * What an answer was based on: a "3 fonti" button in the answer's action row
 * that opens a sheet with the list, so several sources cost no height in the
 * thread (owner's pick A, 2026-12-08).
 */
export function ChatSources({ items, countLabel, title, documentLabel, newTabLabel, closeLabel }: {
  items: ChatSourceItem[];
  countLabel: string;
  title: string;
  documentLabel: string;
  newTabLabel: string;
  closeLabel?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const titleId = React.useId();
  if (!items.length) return null;
  return (
    <>
      <button type="button" className="ar-sources-button" aria-haspopup="dialog" aria-expanded={open}
        onClick={() => setOpen(true)}>
        <BookOpen aria-hidden="true" />{countLabel}
      </button>
      <ChatSheet open={open} onClose={() => setOpen(false)} labelledBy={titleId} closeLabel={closeLabel} className="ar-sources-sheet">
        <div className="ar-sheet-head">
          <h2 id={titleId} className="ar-sheet-title ar-sheet-title--sm">{title}</h2>
        </div>
        <ul className="ar-sources-list">
          {items.map((source) => (
            <li key={`${source.title}-${source.url || ""}`}>
              {source.url ? (
                <a className="ar-source-row" href={source.url} target="_blank" rel="noopener noreferrer"
                  aria-label={`${source.title}, ${newTabLabel}`}>
                  <Globe aria-hidden="true" />
                  <span><b>{source.title}</b><small>{sourceAddress(source.url)}</small></span>
                </a>
              ) : (
                <span className="ar-source-row">
                  <FileText aria-hidden="true" />
                  <span><b>{source.title}</b><small>{documentLabel}</small></span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </ChatSheet>
    </>
  );
}

/**
 * The visitor composer as a WebMCP tool (Chrome's declarative API): an AI agent browsing the site can
 * fill in a question for the site's assistant; the visitor still presses send. Only the visitor widget
 * declares it, never the admin's previews.
 */
export const COMPOSER_AGENT_TOOL = {
  name: "ask_site_assistant",
  description: "Ask this website's AI assistant a question about the business: products, services, prices, opening hours, availability or bookings. It answers from the site's own content in the chat panel. The visitor presses send.",
  param: "The question or message for the assistant, in the visitor's language.",
} as const;

type ModelContextEvents = { addEventListener?: (type: string, fn: (event: Event & { toolName?: string }) => void) => void;
  removeEventListener?: (type: string, fn: (event: Event & { toolName?: string }) => void) => void };

/**
 * The text a paste carries beside its files, "" for a paste of files only. Office programs put a picture of
 * the copied text on the clipboard next to the text; a file manager puts the files' own names there.
 */
function pastedText(data: DataTransfer): string {
  const text = (data.getData("text/plain") || "").trim();
  const names = Array.from(data.files, (file) => file.name);
  return text.split(/[\r\n]+/).every((line) => names.some((name) => line.trim().endsWith(name))) ? "" : text;
}

export function ChatComposer({ value, onChange, onSubmit, busy, disabled: unavailable = false, sending = false,
  onCancel, placeholder, inputLabel, sendLabel, stopLabel, attachments, limit, agentTool = false }: {
  value: string; onChange: (value: string) => void; onSubmit: () => void;
  busy: boolean; disabled?: boolean; onCancel?: () => void;
  /** The message is on its way out: nothing can be changed, but the field keeps its focus (a disabled one loses it). */
  sending?: boolean;
  placeholder: string; inputLabel: string; sendLabel: string; stopLabel?: string;
  attachments?: AttachmentDraft;
  /** The message length limit (CHAT_MESSAGE_MAX) with the notice for a paste it cut; none means no limit. */
  limit?: { max: number; truncated: string };
  /** Declare the composer as the ask_site_assistant WebMCP tool (visitor widget only). */
  agentTool?: boolean;
}) {
  const disabled = unavailable || sending;
  const length = useMessageLimit(value, limit?.max ?? Number.POSITIVE_INFINITY);
  const limitId = React.useId();
  const fieldRef = React.useRef<HTMLTextAreaElement | null>(null);
  const valueRef = React.useRef(value);
  valueRef.current = value;
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  // The browser fills the field for the agent without React seeing it: read it back so send turns on.
  React.useEffect(() => {
    if (!agentTool) return;
    const context = (document as Document & { modelContext?: ModelContextEvents }).modelContext;
    if (!context?.addEventListener) return;
    const sync = (event: Event & { toolName?: string }) => {
      if (event.toolName !== COMPOSER_AGENT_TOOL.name) return;
      const filled = fieldRef.current?.value ?? "";
      if (filled !== valueRef.current) onChangeRef.current(filled);
    };
    context.addEventListener("toolactivated", sync);
    return () => context.removeEventListener?.("toolactivated", sync);
  }, [agentTool]);
  // The field grows with its text up to 160px. Measured only when the text changes (not on every
  // render of the thread), and with the pill held at its height meanwhile: collapsing the field to
  // measure it would let the thread above grow for a moment and lose its place at the bottom.
  React.useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    const holder = field.parentElement;
    const held = holder?.style.height ?? "";
    if (holder) holder.style.height = getComputedStyle(holder).height;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 160)}px`;
    if (holder) holder.style.height = held;
  }, [value]);
  const toolAttrs = agentTool ? { toolname: COMPOSER_AGENT_TOOL.name, tooldescription: COMPOSER_AGENT_TOOL.description } : {};
  const canSend = !busy && !disabled && !attachments?.blocked && (!!value.trim() || !!attachments?.ready.length);
  return (
    <div className="ar-composer-shell" onDragOver={event => {
      if (attachments && event.dataTransfer.types.includes("Files")) event.preventDefault();
    }} onDrop={event => {
      if (attachments && event.dataTransfer.files.length) {
        event.preventDefault();
        if (!busy && !disabled && !attachments.busy) void attachments.add(Array.from(event.dataTransfer.files));
      }
    }} onPaste={event => {
      if (attachments && event.clipboardData.files.length && !pastedText(event.clipboardData)) {
        event.preventDefault();
        if (!busy && !disabled && !attachments.busy) void attachments.add(Array.from(event.clipboardData.files));
      }
    }}>
      {attachments && <AttachmentDraftList draft={attachments} disabled={busy || disabled} />}
      <form className="ar-chat-composer" {...toolAttrs} noValidate onSubmit={(event) => { event.preventDefault(); if (canSend) onSubmit(); }}>
        {attachments && <AttachmentPicker draft={attachments} disabled={busy || disabled} />}
        {/* The field and its send button share one pill; attach sits outside it, as in a phone messenger. */}
        <div className="ar-composer-field">
        <textarea
          ref={fieldRef}
          name="message" {...(agentTool ? { toolparamdescription: COMPOSER_AGENT_TOOL.param, required: true } : {})}
          placeholder={placeholder} aria-label={inputLabel} rows={1} value={value} disabled={unavailable} readOnly={sending}
          maxLength={limit?.max} onPaste={limit ? length.onPaste : undefined}
          aria-describedby={limit && (length.showCount || length.cut) ? limitId : undefined}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
              event.preventDefault();
              if (canSend) onSubmit();
            }
          }}
        />
        {busy && onCancel ? (
          <button type="button" className="ar-send" data-state="stop" onClick={onCancel} aria-label={stopLabel}>
            <Square aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" className="ar-send" data-state={canSend ? "ready" : "idle"} aria-label={sendLabel} disabled={!canSend}>
            <ArrowUp aria-hidden="true" />
          </button>
        )}
        </div>
      </form>
      {/* Card fgcgu1tr9ee0: no height while empty, always there so a change is announced. */}
      {limit && (
        <div id={limitId} className="ar-composer-limit" aria-live="polite">
          {length.cut && <span>{limit.truncated}</span>}
          {/* Changes at every key: read with the field (aria-describedby), not announced over the typing. */}
          {length.showCount && <small aria-live="off" data-full={length.count >= limit.max ? "" : undefined}>{length.count}/{limit.max}</small>}
        </div>
      )}
    </div>
  );
}
