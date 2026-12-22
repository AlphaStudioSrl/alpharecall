import * as React from "react";
import { ArrowUp, Users } from "lucide-react";
import { cardCopy, cardLocale, widgetNames } from "@/lib/card-copy";
import { DrawnCheck, useSharedLayout } from "@/lib/card-motion";
import { canLeaveHandoffContact, sendHandoffContact, startNewChatFromHandoff, type HandoffContactStage } from "@/lib/handoff-contact";

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

interface HandoffCardProps {
  component: {
    status?: string;
    lines?: Array<{ label?: string; value?: unknown }>;
    channel?: string;
  };
  onSendMessage?: (text: string) => void;
  /** Only the newest hand-off follows the chat; older ones are a static record. */
  live?: boolean;
}

/**
 * True once a person from the team wrote after this card: a team message
 * (.ar-turn--human) that follows it, so an operator from an earlier hand-off
 * never marks a new one. The status alone is no proof: "escalated" is still
 * waiting and "handoff" is also set when the visitor writes into a closed
 * thread. A closed chat never counts. Reading the DOM keeps the card free of
 * the chat runtime, so it also renders in tests and in the dashboard preview.
 */
function usePersonJoined(ref: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const [joined, setJoined] = React.useState(false);
  React.useEffect(() => {
    const card = ref.current;
    const panel = card?.closest(".ar-chat-panel");
    if (!enabled || !card || !panel) {
      setJoined(false);
      return;
    }
    const read = () => {
      if (panel.getAttribute("data-chat-status") === "closed") {
        setJoined(false);
        return;
      }
      // data-human-joined (app.tsx) is a cheap "nobody yet" check, never proof on its own.
      if (panel.getAttribute("data-human-joined") === "false") {
        setJoined(false);
        return;
      }
      const after = Array.from(panel.querySelectorAll(".ar-turn--human"))
        .some((el) => card.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
      setJoined(after);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(panel, { attributes: true, attributeFilter: ["data-chat-status", "data-human-joined"], childList: true, subtree: true });
    return () => observer.disconnect();
  }, [ref, enabled]);
  return joined;
}

/** How far the visitor got, as the server knows it: it survives a reload of the page. */
function usePanelContactStage(ref: React.RefObject<HTMLElement | null>, enabled: boolean) {
  const [stage, setStage] = React.useState<HandoffContactStage | null>(null);
  React.useEffect(() => {
    const panel = ref.current?.closest(".ar-chat-panel");
    if (!enabled || !panel) return;
    const read = () => {
      const value = panel.getAttribute("data-handoff-contact");
      setStage(value === "details" || value === "sent" ? value : null);
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(panel, { attributes: true, attributeFilter: ["data-handoff-contact"] });
    return () => observer.disconnect();
  }, [ref, enabled]);
  return stage;
}

/** Said over the optional details: the address is already with the team. */
const emailSavedLine = () => (cardLocale() === "it-IT" ? "Email salvata. Vuoi aggiungere qualcosa?" : "Email saved. Anything to add?");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The visitor does not want to wait: an e-mail first, so the request is stored
 * even if they leave right after, then optional details. The field looks like
 * the composer (a pill with a round send button) and grows out of the link.
 */
function HandoffContactForm({ step, takeFocus, morphId, onStage }: { step: "email" | "details"; takeFocus: boolean; morphId: string; onStage: (stage: HandoffContactStage, email?: string) => void }) {
  const copy = cardCopy();
  const id = React.useId();
  const [value, setValue] = React.useState("");
  const [error, setError] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [shake, setShake] = React.useState(0);
  const fieldRef = React.useRef<HTMLInputElement>(null);
  const formRef = useSharedLayout<HTMLFormElement>(morphId);
  // After the visitor's click the keyboard follows, without moving the chat. A step
  // restored from the server (reload, another tab) leaves the focus where it is.
  React.useEffect(() => { if (takeFocus) fieldRef.current?.focus({ preventScroll: true }); }, [step, takeFocus]);
  const isEmail = step === "email";
  const label = isEmail ? copy.handoffEmailLabel : copy.handoffDetailsLabel;
  const ready = isEmail ? EMAIL_PATTERN.test(value.trim()) : true;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const text = value.trim();
    if (isEmail && !EMAIL_PATTERN.test(text)) {
      setError(copy.handoffEmailInvalid);
      setShake((n) => n + 1);
      return;
    }
    setBusy(true);
    setError("");
    const result = await sendHandoffContact(isEmail ? { email: text } : text ? { details: text } : { finish: true });
    setBusy(false);
    if ("stage" in result) {
      setValue("");
      onStage(result.stage, isEmail ? text : undefined);
    } else {
      setError(result.status === 422 ? copy.handoffEmailInvalid : copy.handoffError);
      setShake((n) => n + 1);
    }
  };

  return (
    <>
      {isEmail ? null : <p className="ar-handoff-note ar-m-fade">{emailSavedLine()}</p>}
      <form ref={formRef} className="ar-handoff-mail" onSubmit={submit} noValidate data-shake={shake ? shake % 2 : undefined}>
        <input ref={fieldRef} id={id} type={isEmail ? "email" : "text"} autoComplete={isEmail ? "email" : "off"} inputMode={isEmail ? "email" : undefined}
          maxLength={isEmail ? 254 : 2000} value={value} placeholder={label} aria-label={label}
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => { setValue(e.target.value); setError(""); }} />
        <button type="submit" className="ar-handoff-send" data-ready={ready ? "true" : "false"} disabled={busy}
          aria-busy={busy || undefined} aria-label={copy.handoffSend}>
          <ArrowUp aria-hidden="true" />
        </button>
      </form>
      {error ? <p id={`${id}-error`} className="ar-handoff-note ar-handoff-error ar-m-fade" role="alert">{error}</p>
        : isEmail ? <p className="ar-handoff-note">{copy.draftConsent}</p> : null}
    </>
  );
}

/**
 * Hand-off as a system line (picker A): no card, a centred line says the chat
 * passes to the team, under it who is coming with typing dots, and a quiet link
 * for whoever would rather get the answer by e-mail. It follows the chat: the
 * line changes when a person joins, and an older hand-off is only the line.
 */
export function HandoffCard({ component, onSendMessage, live = false }: HandoffCardProps) {
  const copy = cardCopy();
  const rootRef = React.useRef<HTMLElement>(null);
  const uid = React.useId();
  const human = usePersonJoined(rootRef, live);
  const serverStage = usePanelContactStage(rootRef, live);
  const [asked, setAsked] = React.useState(false);
  const [localStage, setLocalStage] = React.useState<HandoffContactStage | null>(null);
  const [email, setEmail] = React.useState("");
  const channelLine = component.lines?.find((line) => /^(channel|canale)$/i.test(String(line?.label || "")));
  const channel = String(component.channel || channelLine?.value || "").toLowerCase();
  const byEmail = channel === "email";
  const stage = localStage === "sent" || serverStage === "sent" ? "sent" : localStage || serverStage;
  const sent = live && !human && stage === "sent";
  const canContact = live && !human && !sent && !!onSendMessage && canLeaveHandoffContact();
  const step = stage === "details" ? "details" : asked ? "email" : null;
  const linkRef = useSharedLayout<HTMLButtonElement>(canContact && !step ? `ho-mail-${uid}` : null);
  const waiting = live && !human;

  return (
    <section ref={rootRef} className="ar-handoff-line" data-state={!live ? "past" : human ? "joined" : sent ? "sent" : "waiting"}
      aria-live={live ? "polite" : undefined}>
      <h3 className="ar-sys ar-handoff-sys">
        {human ? <span className="ar-live-dot" aria-hidden="true" /> : null}
        {human ? copy.handoffJoined : copy.handoffLine(widgetNames().business)}
      </h3>
      {waiting ? (
        <div className="ar-handoff-wait">
          <span className="ar-handoff-av" aria-hidden="true">
            {sent ? <DrawnCheck /> : <Users />}
          </span>
          <div className="ar-handoff-text">
            <b className="ar-m-fade" key={sent ? "s" : "w"}>{sent ? copy.handoffByEmail : copy.handoffArriving}</b>
            {sent ? (
              <span className="ar-m-in">{email ? `${email} · ${copy.handoffCanClose}` : capital(copy.handoffCanClose)}</span>
            ) : byEmail ? <span>{copy.handoffEmail}</span> : null}
            {sent ? null : <span className="ar-typing" aria-hidden="true"><i /><i /><i /></span>}
          </div>
        </div>
      ) : null}
      {canContact && !step ? (
        <button ref={linkRef} type="button" className="ar-handoff-link" onClick={() => setAsked(true)}>{copy.handoffAskEmail}</button>
      ) : null}
      {canContact && step ? (
        <HandoffContactForm key={step} step={step} takeFocus={asked} morphId={`ho-mail-${uid}`}
          onStage={(next, typed) => { if (typed) setEmail(typed); setLocalStage(next); }} />
      ) : null}
      {sent ? (
        <button type="button" className="ar-text-btn ar-text-btn--brand ar-handoff-new" onClick={startNewChatFromHandoff}>{copy.handoffNewChat}</button>
      ) : null}
      {live && byEmail && !human && !sent && !step ? <p className="ar-handoff-note">{copy.handoffEmailNote}</p> : null}
    </section>
  );
}
