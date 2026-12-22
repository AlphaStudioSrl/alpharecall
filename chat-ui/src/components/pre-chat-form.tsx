import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ShieldCheck, XIcon } from "lucide-react";
import type { ChatStrings } from "@/strings";

interface ConsentPayload {
  chatProcessing: boolean;
}

interface PreChatFormProps {
  strings: ChatStrings;
  onSubmit: (
    name: string,
    email: string,
    notifyOptIn: boolean,
    consent?: ConsentPayload,
    policyVersion?: string
  ) => Promise<void> | void;
  onDismiss?: () => void;
  /** The sheet closed and what had focus before it cannot take it back: the panel picks a place. */
  onFocusLost?: () => void;
  isSubmitting: boolean;
  privacyNoticeUrl?: string;
  policyVersion?: string;
  initialName?: string;
  initialEmail?: string;
}

type FormField = "name" | "email" | "consent";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function PreChatForm({
  strings,
  onSubmit,
  onDismiss,
  onFocusLost,
  isSubmitting,
  privacyNoticeUrl,
  policyVersion,
  initialName = "",
  initialEmail = "",
}: PreChatFormProps) {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [chatConsent, setChatConsent] = useState(false);
  const [error, setError] = useState("");
  /** The field the error is about; null when it is about the whole form (the save failed). */
  const [errorField, setErrorField] = useState<FormField | null>(null);
  const submittingRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);
  // Read while rendering, before the thread behind the sheet turns inert and drops its focus.
  const [returnTo] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));
  const focusLostRef = useRef(onFocusLost);
  focusLostRef.current = onFocusLost;
  const titleId = useId();
  const descriptionId = useId();
  const errorId = useId();
  const nameId = useId();
  const emailId = useId();
  const consentId = useId();

  // The name field takes focus once the sheet has risen (ar-sheet-up): on a phone the keyboard
  // then opens on a still sheet instead of resizing the screen mid-animation. preventScroll: in a
  // page slot the panel is part of the page, which must not jump to the field.
  useEffect(() => {
    const sheet = dialogRef.current;
    let done = false;
    let frame = 0;
    let timer = 0;
    const focusName = () => {
      if (done) return;
      done = true;
      nameRef.current?.focus({ preventScroll: true });
    };
    const onEnd = (event: AnimationEvent) => {
      if (event.target === sheet) focusName();
    };
    const animation = sheet ? window.getComputedStyle(sheet).animationName : "";
    if (sheet && animation && animation !== "none") {
      sheet.addEventListener("animationend", onEnd);
      // Longer than any --ar-duration: focus still lands if the animation never reports its end.
      timer = window.setTimeout(focusName, 700);
    } else {
      frame = window.requestAnimationFrame(focusName);
    }
    return () => {
      done = true;
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      sheet?.removeEventListener("animationend", onEnd);
    };
  }, []);

  // However the sheet closes (saved, dismissed), focus goes back to where the visitor was. One frame later: by then
  // the send button is on again after a dismissal, and a tapped question is gone after a save. A visitor who has
  // moved on to something else in the meantime keeps their place.
  useEffect(() => () => {
    window.requestAnimationFrame(() => {
      const nowhere = () => !document.activeElement || document.activeElement === document.body;
      if (!nowhere()) return;
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      if (nowhere()) focusLostRef.current?.();
    });
  }, [returnTo]);

  const validate = (): { field: FormField; message: string } | null => {
    if (!name.trim()) return { field: "name", message: strings.nameRequired || "Inserisci il tuo nome." };
    if (!email.trim()) return { field: "email", message: strings.emailRequired || "Inserisci la tua email." };
    if (!EMAIL_PATTERN.test(email.trim())) return { field: "email", message: strings.emailInvalid || "Inserisci un indirizzo email valido." };
    if (!chatConsent) return { field: "consent", message: strings.consentRequired || "Ci serve il tuo consenso per inviare il messaggio." };
    return null;
  };

  const clearError = () => {
    setError("");
    setErrorField(null);
  };

  /** Marks the field the error is about, and names the message for a screen reader. */
  const invalidProps = (field: FormField) =>
    error && errorField === field ? { "aria-invalid": true, "aria-describedby": errorId } : {};

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmitting || submittingRef.current) return;
    const invalid = validate();
    if (invalid) {
      setError(invalid.message);
      setErrorField(invalid.field);
      ({ name: nameRef, email: emailRef, consent: consentRef })[invalid.field].current?.focus();
      return;
    }

    clearError();
    submittingRef.current = true;
    try {
      await onSubmit(
        name.trim(),
        email.trim().toLowerCase(),
        false,
        {
          chatProcessing: true,
        },
        policyVersion || "widget-v3"
      );
    } catch {
      setError(strings.registrationError || "Non siamo riusciti a salvare i tuoi dati. Riprova.");
    } finally {
      submittingRef.current = false;
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && !isSubmitting && onDismiss) {
      event.preventDefault();
      onDismiss();
      return;
    }
    if (event.key !== "Tab") return;

    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    );
    if (!focusable?.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="ar-sheet-layer ar-prechat-layer">
      <div className="ar-sheet-scrim" aria-hidden="true" onClick={!isSubmitting ? onDismiss : undefined} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={`${descriptionId}${error ? ` ${errorId}` : ""}`}
        onKeyDown={handleKeyDown}
        className="ar-sheet ar-prechat"
      >
        <span className="ar-sheet-handle" aria-hidden="true" />
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            disabled={isSubmitting}
            aria-label={strings.consentDismissLabel || strings.dismissLabel}
            className="ar-sheet-close"
          >
            <XIcon aria-hidden="true" />
          </button>
        ) : null}

        <ShieldCheck aria-hidden="true" className="ar-sheet-icon" />
        <div className="ar-sheet-head">
          <h3 id={titleId} className="ar-sheet-title">
            {strings.preChatTitle || "Un ultimo passaggio"}
          </h3>
          <p id={descriptionId} className="ar-sheet-text">
            {strings.preChatSubtitle || "Lascia i tuoi dati per inviare il messaggio."}
          </p>
        </div>

        <form onSubmit={handleSubmit} noValidate className="ar-sheet-form">
          <label htmlFor={nameId} className="ar-field">
            <span className="ar-field-label">{strings.nameLabel || "Nome"}</span>
            <input
              ref={nameRef}
              type="text"
              id={nameId}
              autoComplete="name"
              required
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (error) clearError();
              }}
              {...invalidProps("name")}
              placeholder={strings.namePlaceholder || "Come ti chiami?"}
            />
          </label>

          <label htmlFor={emailId} className="ar-field">
            <span className="ar-field-label">{strings.emailLabel || "Email"}</span>
            <input
              ref={emailRef}
              type="email"
              id={emailId}
              inputMode="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                if (error) clearError();
              }}
              {...invalidProps("email")}
              placeholder={strings.emailPlaceholder || "nome@azienda.it"}
            />
          </label>

          <label htmlFor={consentId} className="ar-check">
            <input
              ref={consentRef}
              type="checkbox"
              id={consentId}
              required
              checked={chatConsent}
              onChange={(event) => {
                setChatConsent(event.target.checked);
                if (error) clearError();
              }}
              {...invalidProps("consent")}
            />
            <span>
              {privacyNoticeUrl ? (
                <>
                  {strings.privacyConsentText || "Ho letto e accetto l'"}
                  <a
                    href={privacyNoticeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(event) => event.stopPropagation()}
                  >
                    {strings.privacyNoticeLinkLabel || "informativa sulla privacy"}
                  </a>
                </>
              ) : (
                strings.chatConsentLabel || "Acconsento al trattamento dei dati necessari per usare questa chat."
              )}
            </span>
          </label>

          {error ? (
            <p id={errorId} role="alert" className="ar-form-error">
              {error}
            </p>
          ) : null}

          <button type="submit" disabled={isSubmitting} className="ar-btn ar-btn--primary ar-btn--lg">
            {isSubmitting ? (strings.savingConsent || "Un attimo...") : (strings.startChat || "Invia il messaggio")}
          </button>
        </form>
      </div>
    </div>
  );
}
