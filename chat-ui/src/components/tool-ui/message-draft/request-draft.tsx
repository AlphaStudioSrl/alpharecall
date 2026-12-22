"use client";

import * as React from "react";
import { ChevronDown, Pencil, Plus, Send } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";
import { useAutoHeight } from "@/lib/card-motion";
import { CardHead } from "@/components/generative-ui/card-head";

export type DraftField = {
  id: string;
  label: string;
  value: string;
  multiline?: boolean;
  /** Read-only rows (recipient) show no pencil. */
  readOnly?: boolean;
  inputType?: "text" | "email" | "tel";
  /** The request cannot be sent while it is empty: Invia opens it with a line saying what to add. */
  required?: boolean;
};

/** "cancelling": the undo window of Annulla, before the draft is cancelled for good. */
type DraftState = "review" | "sending" | "submitting" | "sent" | "cancelling" | "cancelled";

/**
 * What a send produced. Nothing (or a sent time) is a success; an error keeps
 * the card open with the message and a retry, unless it is final (the draft
 * can no longer be sent, e.g. a newer one replaced it).
 */
export type DraftSendOutcome =
  | void
  | { error: string; final?: boolean }
  | { sentAt?: string | null; repeated?: boolean };

export interface RequestDraftProps {
  id: string;
  fields: DraftField[];
  sendLabel: string;
  /** Who receives it (the business), shown on the "A" line of the preview. */
  to?: string;
  consentLine?: string;
  outcome?: "sent" | "cancelled";
  /** When the request was actually sent (ISO); a reloaded card shows this, never the reload time. */
  sentAt?: string | null;
  /** Heading of the sent state ("Richiesta inviata" by default). */
  sentTitle?: string;
  /** The time line under it; false when the send happened earlier (a repeated request). */
  showSentTime?: boolean;
  undoGracePeriod?: number;
  /** Called after the undo window with the fields the visitor changed (empty when none). */
  onSend?: (changes: Record<string, string>, values: Record<string, string>) => DraftSendOutcome | Promise<DraftSendOutcome>;
  onUndo?: () => void;
  /** Called after the undo window of Annulla. Without it the request was already stored: Annulla only closes the card. */
  onCancel?: () => void;
  className?: string;
}

const DEFAULT_GRACE_PERIOD = 5000;
const COLLAPSED_CHARS = 220;

const stateFromOutcome = (outcome: RequestDraftProps["outcome"]): DraftState =>
  outcome === "sent" ? "sent" : outcome === "cancelled" ? "cancelled" : "review";

function parseTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(date: Date) {
  const language = String((window as any).AlphaRecallChat?.language || document.documentElement.lang || "it");
  try {
    return date.toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" });
  } catch {
    return date.toLocaleTimeString("it-IT", { hour: "numeric", minute: "2-digit" });
  }
}

function FieldValue({ field, value }: { field: DraftField; value: string }) {
  const copy = cardCopy();
  const [expanded, setExpanded] = React.useState(false);
  const long = !!field.multiline && value.length > COLLAPSED_CHARS;
  return (
    <>
      <span className="ar-draft-value" data-clamped={long && !expanded ? "true" : undefined}>{value}</span>
      {long ? (
        <button type="button" className="ar-text-btn" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? copy.draftShowLess : copy.draftReadAll}
        </button>
      ) : null}
    </>
  );
}

/**
 * The request Sofia prepared, shown before it goes to the business: every
 * field can be corrected in place and nothing is sent without the explicit tap.
 */
export function RequestDraft({
  id,
  fields,
  sendLabel,
  to,
  consentLine,
  outcome,
  sentAt: sentAtProp,
  sentTitle,
  showSentTime = true,
  undoGracePeriod = DEFAULT_GRACE_PERIOD,
  onSend,
  onUndo,
  onCancel,
  className,
}: RequestDraftProps) {
  const copy = cardCopy();
  const initial = React.useMemo(() => Object.fromEntries(fields.map((f) => [f.id, f.value])), [fields]);
  const [values, setValues] = React.useState<Record<string, string>>(initial);
  // Picker A: one "Modifica" opens every field at once; the string names the field to focus.
  const [editing, setEditing] = React.useState<string | null>(null);
  const [peek, setPeek] = React.useState(false);
  const [outer, inner] = useAutoHeight<HTMLElement>();
  const [state, setState] = React.useState<DraftState>(() => stateFromOutcome(outcome));
  const [countdown, setCountdown] = React.useState(Math.ceil(undoGracePeriod / 1000));
  // A card that arrives already sent (a reload) knows its time only from the
  // stored confirm; without one it shows no time rather than the reload time.
  const [sentAt, setSentAt] = React.useState<Date | null>(() => (outcome === "sent" ? parseTime(sentAtProp) : null));
  const [repeated, setRepeated] = React.useState(false);
  const [error, setError] = React.useState<{ message: string; final: boolean } | null>(null);
  // The required fields still empty when the visitor tapped Invia (the assistant prepared the card before they gave them).
  const [needs, setNeeds] = React.useState<string[]>([]);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const ticker = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const undoRef = React.useRef<HTMLButtonElement>(null);
  const cancelledRef = React.useRef<HTMLSpanElement>(null);
  const previousOutcome = React.useRef(outcome);
  const titleId = `${id}-title`;

  // The send (or the cancel) waiting out the undo window: closing the chat (which
  // unmounts the card) or leaving the page (which does not) must not silently drop
  // what the visitor already tapped.
  const pendingSend = React.useRef<(() => void) | null>(null);
  const clearTimers = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    if (ticker.current) clearInterval(ticker.current);
    timer.current = null;
    ticker.current = null;
    pendingSend.current = null;
  }, []);
  React.useEffect(() => {
    const flush = () => {
      const send = pendingSend.current;
      clearTimers();
      send?.();
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [clearTimers]);

  React.useEffect(() => {
    if (previousOutcome.current === outcome) return;
    previousOutcome.current = outcome;
    clearTimers();
    const next = stateFromOutcome(outcome);
    setState(next);
    setSentAt(next === "sent" ? parseTime(sentAtProp) ?? new Date() : null);
  }, [outcome, sentAtProp, clearTimers]);

  const changes = React.useMemo(() => {
    const diff: Record<string, string> = {};
    for (const field of fields) {
      const value = (values[field.id] ?? "").trim();
      if (value !== field.value.trim()) diff[field.id] = value;
    }
    return diff;
  }, [fields, values]);

  const submit = async () => {
    setEditing(null);
    setError(null);
    setState("submitting");
    let result: DraftSendOutcome;
    try {
      result = await onSend?.(changes, values);
    } catch {
      result = { error: copy.draftSendError };
    }
    if (result && "error" in result) {
      setError({ message: result.error, final: !!result.final });
      setState("review");
      return;
    }
    const success = (result || {}) as { sentAt?: string | null; repeated?: boolean };
    setSentAt(parseTime(success.sentAt) ?? new Date());
    setRepeated(!!success.repeated);
    setState("sent");
  };

  const startSend = () => {
    const empty = fields.filter((f) => f.required && !(values[f.id] ?? "").trim());
    if (empty.length) {
      setError(null);
      setNeeds(empty.map((f) => f.id));
      setEditing(empty[0].id);
      return;
    }
    setNeeds([]);
    setEditing(null);
    setError(null);
    setState("sending");
    setCountdown(Math.ceil(undoGracePeriod / 1000));
    window.requestAnimationFrame(() => undoRef.current?.focus({ preventScroll: true }));
    ticker.current = setInterval(() => setCountdown((s) => Math.max(0, s - 1)), 1000);
    timer.current = setTimeout(() => {
      clearTimers();
      void submit();
    }, undoGracePeriod);
    // submit, not onSend: a page restored by the back button shows the outcome, not a stopped countdown.
    pendingSend.current = () => void submit();
  };

  const undo = () => {
    clearTimers();
    setState("review");
    onUndo?.();
  };

  const cancel = () => {
    clearTimers();
    if (!onCancel) {
      setState("cancelled");
      return;
    }
    setState("cancelling");
    window.requestAnimationFrame(() => undoRef.current?.focus({ preventScroll: true }));
    const finish = () => {
      // The undo button goes away: a focus still on it stays in the card.
      if (undoRef.current && document.activeElement === undoRef.current) cancelledRef.current?.focus({ preventScroll: true });
      setState("cancelled");
      onCancel?.();
    };
    timer.current = setTimeout(() => {
      clearTimers();
      finish();
    }, undoGracePeriod);
    pendingSend.current = finish;
  };

  const restore = () => {
    clearTimers();
    setState("review");
  };

  if (state === "cancelled" && !onCancel) return null;
  if (state === "cancelling" || state === "cancelled") {
    return (
      <article ref={outer} className={`ar-card ar-draft-card ar-m-card${className ? ` ${className}` : ""}`} data-slot="message-draft"
        data-tool-ui-id={id} data-state={state} aria-labelledby={titleId}>
        <div ref={inner} className="ar-draft-inner">
          <div className="ar-draft-sending ar-m-fade" role="status">
            <span ref={cancelledRef} id={titleId} tabIndex={-1}>{copy.draftCancelled}</span>
            {state === "cancelling" ? (
              <button ref={undoRef} type="button" className="ar-btn ar-btn--secondary ar-btn--sm" onClick={restore}>{copy.draftRestore}</button>
            ) : null}
          </div>
        </div>
      </article>
    );
  }

  const done = state === "sent";
  const closed = !!error?.final;
  const editable = state === "review" && !closed;
  const open = editable && editing !== null;
  const value = (fid: string) => values[fid] ?? "";
  const set = (fid: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setValues((v) => ({ ...v, [fid]: e.target.value }));
  const byId = (fid: string) => fields.find((f) => f.id === fid);
  const name = byId("name"), email = byId("email"), phone = byId("phone"), subject = byId("subject");
  const body = fields.find((f) => f.id === "body") || fields.find((f) => f.multiline);
  const known = new Set([name, email, phone, subject, body].filter(Boolean).map((f) => f!.id));
  const others = fields.filter((f) => !known.has(f.id));
  const closeKeys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); setEditing(null); }
  };
  const input = (field: DraftField, cls = "ar-draft-in") => (
    <input key={field.id} id={`${id}-${field.id}`} className={cls} type={field.inputType || "text"} value={value(field.id)}
      aria-label={field.label} placeholder={field.label} autoFocus={editing === field.id}
      autoComplete={field.inputType === "email" ? "email" : field.inputType === "tel" ? "tel" : field.id === "name" ? "name" : "off"}
      onChange={set(field.id)}
      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setEditing(null); } closeKeys(e); }} />
  );
  // An empty field the visitor may fill offers "Aggiungi ..." in its place while the card is editable. It names the
  // field, except on a line whose label already does (Tel.): name and e-mail share the "Da" line.
  const add = (field: DraftField, labelled = false) => (
    <button type="button" className="ar-text-btn ar-draft-add" aria-label={copy.draftAdd(field.label)} onClick={() => setEditing(field.id)}>
      <Plus aria-hidden="true" />{labelled ? copy.draftAddShort : copy.draftAdd(field.label)}
    </button>
  );
  const missing = (field?: DraftField) => !!field && editable && !value(field.id).trim();
  // A line starting with "+ Aggiungi" centres its label: a button reports no text baseline to align on.
  const line = (k: string, label: string, content: React.ReactNode, startsWithAdd = React.isValidElement(content) && content.type === "button") => (
    <div className="ar-draft-line" data-k={k} data-add={startsWithAdd ? "true" : undefined}>
      <span className="ar-draft-key">{label}</span>{content}
    </div>
  );

  if (done) {
    const replyTo = value(email?.id || "").trim();
    const peekTitle = value(subject?.id || "").trim() || copy.draftBody;
    const bodyText = value(body?.id || "").trim();
    return (
      <article ref={outer} className={`ar-card ar-draft-card ar-m-card${className ? ` ${className}` : ""}`} data-slot="message-draft"
        data-tool-ui-id={id} data-state={state} aria-labelledby={titleId}>
        <div ref={inner} className="ar-draft-inner">
          <CardHead role="status" icon={Send} titleId={titleId} tone="done"
            title={repeated ? copy.draftAlreadySent : sentTitle || copy.draftSent}
            status={repeated ? copy.statusAlreadySent : copy.statusSent}
            subProps={{ className: "ar-m-in", style: { "--i": 3 } as React.CSSProperties }}
            sub={(showSentTime && !repeated && sentAt) || replyTo ? (
              <>
                {showSentTime && !repeated && sentAt ? <span>{copy.draftSentAt(formatTime(sentAt))}</span> : null}
                {showSentTime && !repeated && sentAt && replyTo ? " · " : null}
                {replyTo ? <span>{copy.draftReplyTo(replyTo)}</span> : null}
              </>
            ) : null} />
          {bodyText ? (
            <>
              <button type="button" className="ar-draft-peek" aria-expanded={peek} onClick={() => setPeek((v) => !v)}>
                <span>{peekTitle}</span><ChevronDown aria-hidden="true" className="ar-chev" />
              </button>
              {peek ? <p className="ar-draft-body ar-draft-body--sent ar-m-fade">{bodyText}</p> : null}
            </>
          ) : null}
        </div>
      </article>
    );
  }

  return (
    <article
      ref={outer}
      className={`ar-card ar-draft-card ar-m-card${className ? ` ${className}` : ""}`}
      data-slot="message-draft"
      data-tool-ui-id={id}
      data-state={state}
      aria-labelledby={titleId}
    >
      <div ref={inner} className="ar-draft-inner">
        <h3 id={titleId} className="ar-sr-only">{copy.draftLabel}</h3>
        <div className="ar-draft-meta">
          {to ? line("to", copy.draftTo, <b>{to}</b>) : null}
          {name || email ? line("from", copy.draftFrom, open ? (
            <div className="ar-draft-ins ar-m-fade">
              {[name, email].filter((f) => f && !f.readOnly).map((f) => input(f!))}
            </div>
          ) : (
            <span className="ar-draft-from ar-m-fade" key="v" data-add={missing(name) || missing(email) ? "true" : undefined}>
              {name && value(name.id).trim() ? <b>{value(name.id)}</b> : name && editable ? add(name) : null}
              {email && value(email.id).trim() ? <em>{value(email.id)}</em> : email && editable ? add(email) : null}
            </span>
          ), !open && missing(name || email)) : null}
          {phone && (value(phone.id).trim() || editable) ? line("tel", copy.draftTel, open && !phone.readOnly ? (
            <div className="ar-draft-ins ar-m-fade">{input(phone)}</div>
          ) : value(phone.id).trim() ? <b>{value(phone.id)}</b> : add(phone, true)) : null}
          {others.filter((f) => value(f.id).trim() || (editable && !f.readOnly)).map((f) => (
            <React.Fragment key={f.id}>{line(f.id, f.label, open && !f.readOnly ? (
              <div className="ar-draft-ins ar-m-fade">{f.multiline
                ? <textarea className="ar-draft-in" rows={3} aria-label={f.label} value={value(f.id)} onChange={set(f.id)} onKeyDown={closeKeys} autoFocus={editing === f.id} />
                : input(f)}</div>
            ) : value(f.id).trim() ? <b><FieldValue field={f} value={value(f.id)} /></b> : add(f, true))}</React.Fragment>
          ))}
        </div>
        {subject || body ? (
          <div className="ar-draft-mail" data-edit={open ? "true" : "false"}>
            {subject ? (open && !subject.readOnly ? input(subject, "ar-draft-subj-in ar-m-fade") : value(subject.id).trim()
              ? <p className="ar-draft-subj ar-m-fade">{value(subject.id)}</p> : editable ? add(subject) : null) : null}
            {body ? (open && !body.readOnly ? (
              <textarea id={`${id}-${body.id}`} className="ar-draft-body-in ar-m-fade" rows={6} aria-label={body.label} placeholder={body.label}
                value={value(body.id)} onChange={set(body.id)} onKeyDown={closeKeys} autoFocus={editing === body.id} />
            ) : value(body.id).trim() ? (
              <div className="ar-draft-body ar-m-fade"><FieldValue field={body} value={value(body.id)} /></div>
            ) : editable ? add(body) : null) : null}
          </div>
        ) : null}

        {state === "review" && !error && needs.some((fid) => !value(fid).trim()) ? (
          <p className="ar-note ar-note--start ar-draft-error" role="alert" data-needs="true">
            {copy.draftNeeds(fields.filter((f) => needs.includes(f.id) && !value(f.id).trim())
              .map((f) => f.label.toLowerCase()))}
          </p>
        ) : null}
        {state === "review" && error ? (
          <p className="ar-note ar-note--start ar-draft-error" role="alert" data-error="true">{error.message}</p>
        ) : null}

        {editable ? (
          <>
            <div className="ar-draft-foot">
              <button type="button" className="ar-text-btn ar-draft-cancel" onClick={cancel}>{copy.draftCancel}</button>
              <div className="ar-draft-acts">
                {fields.some((f) => !f.readOnly) ? (
                  <button type="button" className="ar-btn ar-btn--secondary ar-btn--sm" aria-pressed={open}
                    onClick={() => setEditing(open ? null : "")}>
                    {open ? copy.draftDone : <><Pencil aria-hidden="true" />{copy.draftEditAll}</>}
                  </button>
                ) : null}
                {/* A retry sends right away: the visitor already waited out the undo window once. */}
                <button type="button" className="ar-btn ar-btn--primary ar-btn--sm ar-draft-send" aria-label={error ? undefined : sendLabel}
                  onClick={error ? () => void submit() : startSend}>
                  {error ? copy.draftRetry : <><Send aria-hidden="true" />{copy.draftSendShort}</>}
                </button>
              </div>
            </div>
            {consentLine ? <p className="ar-note ar-note--start ar-draft-consent">{consentLine}</p> : null}
          </>
        ) : null}

        {state === "submitting" ? (
          <div className="ar-draft-sending" aria-live="polite">
            <span>{copy.draftSubmitting}</span>
          </div>
        ) : null}

        {state === "sending" ? (
          <div className="ar-draft-sending ar-m-fade" aria-live="polite">
            <span>{copy.draftSendingIn(countdown)}</span>
            <button ref={undoRef} type="button" className="ar-btn ar-btn--secondary ar-btn--sm" onClick={undo}>{copy.draftUndo}</button>
          </div>
        ) : null}
      </div>
    </article>
  );
}
