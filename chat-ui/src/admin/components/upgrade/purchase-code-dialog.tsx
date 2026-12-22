import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Loader2 } from "@/components/icons";
import { apiFetch, ApiRequestError } from "@/admin/lib/api";
import { interpolate } from "@/admin/lib/i18n";
import type { TFunction } from "@/admin/lib/i18n";

/**
 * The e-mail code before a site's first paid plan (app/purchase_approval.py, Italian legal
 * checklist): the address is the logged-in administrator's WordPress e-mail, prefilled and
 * editable; "Invia codice" sends a 6-digit code to it; the code typed is checked and the
 * approval it returns opens the checkout. "Invia di nuovo" after 60 seconds.
 */

export const RESEND_AFTER_SECONDS = 60;

/** What the checkout said after the approval: it went to Polar, it wants a new code, or it failed (toasted). */
export type CheckoutOutcome = "redirect" | "code_required" | "error";

type Step = "email" | "code";

type PurchaseCodeDialogProps = {
  open: boolean;
  plan: string;
  planName: string;
  interval: "month" | "year";
  defaultEmail: string;
  t: TFunction;
  onClose: () => void;
  /** Opens the checkout with the approval; the dialog stays open unless it redirected. */
  onApproved: (approvalId: number) => Promise<CheckoutOutcome>;
};

const ERROR_KEYS: Record<string, string> = {
  purchase_code_wrong: "wrong",
  purchase_code_expired: "expired",
  purchase_code_locked: "locked",
  purchase_code_rate_limited: "rateLimited",
  purchase_email_invalid: "emailInvalid",
  purchase_code_required: "approvalExpired",
};

/** The Italian (or English) sentence for a refusal of the flow, never the server's own text. */
export function purchaseCodeError(t: TFunction, error: unknown): string {
  const key = (k: string) => t(`upgradePage.purchaseCode.errors.${k}`);
  if (error instanceof ApiRequestError) {
    const name = ERROR_KEYS[error.code];
    if (name === "wrong") {
      const left = Number(error.body?.tries_left);
      return Number.isFinite(left) && left > 0 ? interpolate(key("wrongLeft"), { n: left }) : key("wrong");
    }
    if (name) return key(name);
  }
  return key("generic");
}

/** Whether a refusal spent the code, so the next step is asking a new one. */
function spentCode(error: unknown): boolean {
  return error instanceof ApiRequestError && ["purchase_code_expired", "purchase_code_locked"].includes(error.code);
}

export function PurchaseCodeDialog({ open, plan, planName, interval, defaultEmail, t, onClose, onApproved }: PurchaseCodeDialogProps) {
  const ids = useId();
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState(defaultEmail);
  const [sentTo, setSentTo] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "confirm" | null>(null);
  const [error, setError] = useState<{ field: "email" | "code"; text: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [wait, setWait] = useState(0);
  // The approval of the code typed: a failed checkout is retried with it, without a new code.
  const approval = useRef<number | null>(null);
  const emailField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const shownStep = useRef<Step>(step);
  const tk = (key: string) => t(`upgradePage.purchaseCode.${key}`);

  // The button pressed goes away or switches off with its step: the next step's field takes the focus.
  // Not at the opening, which is the dialog's own.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    (step === "code" ? codeField : emailField).current?.focus();
  }, [step]);

  // A dialog opened again (another plan, another time) starts from the address.
  useEffect(() => {
    if (!open) return;
    setStep("email");
    setEmail(defaultEmail);
    setSentTo("");
    setCode("");
    setError(null);
    setNotice("");
    setWait(0);
    approval.current = null;
  }, [open, plan, interval, defaultEmail]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const send = async (again = false) => {
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) {
      setError({ field: "email", text: tk("errors.emailInvalid") });
      return;
    }
    setBusy("send");
    setError(null);
    setNotice("");
    try {
      const result = await apiFetch<{ email?: string; resend_after?: number }>("/billing/purchase-code", {
        method: "POST",
        body: JSON.stringify({ email: address, plan, billing_interval: interval }),
      });
      approval.current = null;
      setSentTo(result?.email || address);
      setCode("");
      setStep("code");
      setWait(Number(result?.resend_after) > 0 ? Number(result.resend_after) : RESEND_AFTER_SECONDS);
      if (again) setNotice(tk("resent"));
    } catch (err) {
      setError({ field: step === "code" ? "code" : "email", text: purchaseCodeError(t, err) });
    } finally {
      setBusy(null);
    }
  };

  const openCheckout = async (approvalId: number) => {
    const outcome = await onApproved(approvalId);
    if (outcome === "code_required") {
      // The approval is no longer usable (older than 30 minutes, or used): a new code.
      approval.current = null;
      setCode("");
      setWait(0);
      setError({ field: "code", text: tk("errors.approvalExpired") });
    }
  };

  const confirm = async () => {
    setNotice("");
    if (approval.current !== null) {
      setBusy("confirm");
      try { await openCheckout(approval.current); } finally { setBusy(null); }
      return;
    }
    const digits = code.replace(/\D+/g, "");
    if (digits.length !== 6) {
      setError({ field: "code", text: tk("errors.codeFormat") });
      return;
    }
    setBusy("confirm");
    setError(null);
    try {
      const result = await apiFetch<{ approval_id: number }>("/billing/purchase-code/verify", {
        method: "POST",
        body: JSON.stringify({ email: sentTo, code: digits }),
      });
      if (!result || typeof result.approval_id !== "number") throw new Error("No approval");
      approval.current = result.approval_id;
      await openCheckout(result.approval_id);
    } catch (err) {
      setError({ field: "code", text: purchaseCodeError(t, err) });
      if (spentCode(err)) {
        setCode("");
        setWait(0);
      }
    } finally {
      setBusy(null);
    }
  };

  const emailError = error?.field === "email" ? error.text : "";
  const codeError = error?.field === "code" ? error.text : "";

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <DialogContent className="max-w-md" data-testid="purchase-code-dialog">
        <DialogHeader>
          <DialogTitle>{tk("title")}</DialogTitle>
          <DialogDescription>
            {step === "email" ? interpolate(tk("intro"), { plan: planName }) : interpolate(tk("sentTo"), { email: sentTo })}
          </DialogDescription>
        </DialogHeader>

        {step === "email" ? (
          <form
            noValidate
            className="grid gap-1.5"
            onSubmit={(event) => { event.preventDefault(); void send(); }}
            id={`${ids}-email-form`}
          >
            <Label htmlFor={`${ids}-email`}>{tk("emailLabel")}</Label>
            <Input
              ref={emailField}
              id={`${ids}-email`}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => { setEmail(event.target.value); if (emailError) setError(null); }}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? `${ids}-email-error` : `${ids}-email-help`}
              disabled={busy !== null}
            />
            {emailError
              ? <p id={`${ids}-email-error`} className="ar-field-error" role="alert">{emailError}</p>
              : <p id={`${ids}-email-help`} className="text-xs text-muted-foreground">{tk("emailHelp")}</p>}
          </form>
        ) : (
          <form
            noValidate
            className="grid gap-1.5"
            onSubmit={(event) => { event.preventDefault(); void confirm(); }}
            id={`${ids}-code-form`}
          >
            <Label htmlFor={`${ids}-code`}>{tk("codeLabel")}</Label>
            <Input
              ref={codeField}
              id={`${ids}-code`}
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(event) => { setCode(event.target.value.replace(/\D+/g, "").slice(0, 6)); if (codeError) setError(null); }}
              aria-invalid={codeError ? true : undefined}
              aria-describedby={codeError ? `${ids}-code-error` : undefined}
              disabled={busy !== null || approval.current !== null}
              className="tabular-nums tracking-[0.3em]"
            />
            {codeError && <p id={`${ids}-code-error`} className="ar-field-error" role="alert">{codeError}</p>}
            {notice && !codeError && <p className="text-xs text-muted-foreground" role="status">{notice}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void send(true)}
                disabled={wait > 0 || busy !== null}
              >
                {wait > 0 ? interpolate(tk("resendIn"), { seconds: wait }) : tk("resend")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => { setStep("email"); setError(null); setNotice(""); approval.current = null; }}
                disabled={busy !== null}
              >
                {tk("changeEmail")}
              </Button>
            </div>
          </form>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy !== null}>{t("common.cancel")}</Button>
          {step === "email" ? (
            <Button type="submit" form={`${ids}-email-form`} disabled={busy !== null}>
              {busy === "send" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {busy === "send" ? tk("sending") : tk("send")}
            </Button>
          ) : (
            <Button type="submit" form={`${ids}-code-form`} disabled={busy !== null || (approval.current === null && code.length !== 6)}>
              {busy === "confirm" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
              {busy === "confirm" ? tk("confirming") : tk("confirm")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
