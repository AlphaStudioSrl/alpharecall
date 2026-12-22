import * as React from "react";
import { Check, Copy } from "lucide-react";
import { cardCopy } from "@/lib/card-copy";

interface CouponResultProps {
  component: {
    status?: string;
    tool?: string;
    title?: string;
    description?: string;
    /** Why a code is not valid: expired, usage_limit_reached, not_found (newer backends); unavailable: the shop did not answer. */
    reason?: string;
    lines?: Array<{ label: string; value: string }>;
  };
  onSendMessage?: (text: string) => void;
  /** Only the newest card offers to try another code. */
  live?: boolean;
}

const PER_ITEM = /\s+(a prodotto|per product)$/i;

/** "10%" -> "−10%", "5,00 € a prodotto" -> ["−5,00 €", "a prodotto"]. */
function discountParts(value: string): { big: string; note: string } {
  const text = value.trim();
  if (!text) return { big: "", note: "" };
  const per = text.match(PER_ITEM);
  const amount = per ? text.slice(0, per.index).trim() : text;
  return { big: /^[-−]/.test(amount) ? amount.replace(/^-/, "−") : `−${amount}`, note: per ? per[1] : "" };
}

/**
 * A discount code checked by the shop, as a ticket (picker A, "Biglietto"):
 * the discount big on the left half, the code and "Copia" on the right, notches
 * where the halves meet. A code that cannot be used dims and offers another try;
 * one the shop could not check says so (the backend's title) and offers the same code again.
 */
export function CouponResult({ component, onSendMessage, live = false }: CouponResultProps) {
  const copy = cardCopy();
  const isValid = component.status === "valid";
  const unchecked = component.status === "unchecked";
  const code = String(component.lines?.find((l) => /^(code|codice)$/i.test(l.label))?.value || "").trim();
  const discount = discountParts(String(component.lines?.find((l) => /^(discount|sconto)$/i.test(l.label))?.value || ""));
  const description = String(component.description || "").trim();
  const expired = component.reason === "expired" || (!component.reason && /^(scadut|expired)/i.test(description));
  const [copied, setCopied] = React.useState(false);
  const [other, setOther] = React.useState(unchecked ? code : "");
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const doCopy = async () => {
    try { await navigator.clipboard?.writeText(code); } catch { /* not allowed here: the code is still on screen */ }
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  };

  const title = String(component.title || "").trim();
  const big = isValid
    ? discount.big || copy.couponValidShort
    : unchecked ? title : expired ? copy.couponExpired : component.reason === "usage_limit_reached" ? copy.couponUsedUp : copy.couponNotValid;
  const small = isValid ? (discount.big ? discount.note || copy.couponOff : "") : description;
  const label = isValid ? copy.couponValid : unchecked ? title : expired ? copy.couponExpiredTitle : copy.couponInvalid;
  const fine = isValid ? description : unchecked ? "" : copy.couponGone;

  return (
    <div className="ar-ticket-wrap ar-m-card">
      <section className="ar-ticket" data-valid={isValid ? "true" : "false"} role="status" aria-label={label}>
        <div className="ar-ticket-left">
          <b className="ar-ticket-big">{big}</b>
          {small ? <span>{small}</span> : null}
        </div>
        <div className="ar-ticket-right">
          {code ? (
            <>
              <span className="ar-ticket-label">{copy.couponCode}</span>
              <code>{code}</code>
            </>
          ) : null}
          {isValid && code ? (
            <button type="button" className="ar-ticket-copy" onClick={() => void doCopy()} aria-label={copied ? undefined : copy.couponCopyCode(code)}>
              {copied ? <><Check aria-hidden="true" className="ar-m-pop" />{copy.couponCopied}</> : <><Copy aria-hidden="true" />{copy.couponCopy}</>}
            </button>
          ) : null}
        </div>
      </section>
      {fine ? <p className="ar-ticket-fine">{fine}</p> : null}
      {!isValid && live && onSendMessage ? (
        <form className="ar-ticket-retry ar-m-in" onSubmit={(e) => {
          e.preventDefault();
          const next = other.trim().toUpperCase();
          if (!next) return;
          setOther("");
          onSendMessage(copy.couponTry(next));
        }}>
          <input value={other} placeholder={copy.couponOther} aria-label={copy.couponOtherLabel} autoCapitalize="characters"
            maxLength={60} onChange={(e) => setOther(e.target.value)} />
          <button type="submit" className="ar-btn ar-btn--secondary ar-btn--sm">{copy.couponCheck}</button>
        </form>
      ) : null}
    </div>
  );
}
