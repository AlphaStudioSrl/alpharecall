/**
 * The support case inside a Messaggi thread: its line in the thread head
 * (reference, state, who has it), the internal-note form, a note in the
 * transcript and how a message's e-mail went.
 *
 * A note is never a reply: it is a mode of the composer with its own field,
 * colour, label and endpoint; nothing here can send one.
 */
import { useEffect, useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { ArrowRight, Loader2, Lock, Mail, Users } from "@/components/icons";
import { isSendShortcut } from "@/admin/lib/platform";
import { useApp } from "@/admin/app-context";
import { useNavigate } from "@/admin/lib/nav-context";
import { formatTime } from "@/admin/lib/datetime";
import type { CaseAction, CaseAssignee } from "@/admin/hooks/use-case";
import { tf } from "./inbox-format";
import type { CaseEmail, CaseNote as Note, CaseState, SupportCase } from "./case-model";
import "../settings/impostazioni.css"; // .ars-upsell
import "./case.css";

const STATE_TONE: Record<CaseState, "warn" | "info" | "mute" | "accent"> = {
  new: "warn", open: "info", waiting_customer: "mute", resolved: "accent",
};
export const NOTE_MAX = 5000;

/** The plan note where the owner control would be (Business: Feature.support_team). */
export function CaseOwnershipUpsell({ testId = "case-ownership-plan-note" }: { testId?: string }) {
  const { t } = useApp();
  const navigate = useNavigate();
  return (
    <div className="ars-upsell" data-testid={testId}>
      <div>
        <b className="flex items-center gap-2">
          <Users className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
          {t("inboxPage.case.upsellTitle")}
        </b>
        <p>{t("inboxPage.case.upsellBody")}</p>
      </div>
      <span>
        <Button size="sm" onClick={() => navigate("impostazioni/piano")}>
          {t("inboxPage.case.upsellCta")}
          <ArrowRight className="size-4" />
        </Button>
      </span>
    </div>
  );
}

/** The people a case can go to: the team, plus an owner who has since left it (under the name the case kept). */
export function caseOwnerPeople(data: SupportCase, assignees: CaseAssignee[]): CaseAssignee[] {
  const owner = data.assignee;
  return owner && !assignees.some((p) => p.id === owner.wp_user_id)
    ? [...assignees, { id: owner.wp_user_id, name: owner.name || `#${owner.wp_user_id}` }]
    : assignees;
}

/**
 * The case on the thread head's second line: reference, state, who has it, and the address only
 * when it does not work (a working one is in the details pane and in the composer's channel line).
 * Text segments, to sit among the line's other ones.
 */
export function CaseLine({ data, holder }: { data: SupportCase; /** Who has the conversation, when the case has no owner. */ holder: string }) {
  const { t, currentUser } = useApp();
  const owner = data.assignee;
  const me = Number(currentUser?.id) || 0;
  const mailOk = data.email_status === "ok" && !!data.visitor_email;
  const who = owner
    ? tf(t, owner.wp_user_id === me ? "inboxPage.case.ownerMe" : "inboxPage.case.ownerIs", { name: owner.name || `#${owner.wp_user_id}` })
    : holder;
  return (
    <span className="ar-case-line" role="group" aria-label={tf(t, "inboxPage.case.label", { reference: data.reference })} data-testid="case-bar">
      <span className="ar-case-ref">{t("inboxPage.case.name")} <b>{data.reference}</b></span>
      <span className="ar-case-state" data-testid="case-state"><i className="ar-dot" data-tone={STATE_TONE[data.state] ?? "mute"} aria-hidden="true" />{t(`inboxPage.case.state.${data.state}`)}</span>
      {who && <span data-testid="case-holder">{who}</span>}
      {!mailOk && (
        <span className="ar-case-mail-off" data-testid="case-mail">
          <i className="ar-dot" data-tone="warn" aria-hidden="true" />
          {data.email_status === "bounced" && data.visitor_email
            ? tf(t, "inboxPage.case.mailBounced", { email: data.visitor_email })
            : t("inboxPage.case.mailMissing")}
        </span>
      )}
    </span>
  );
}

/**
 * The composer in "Nota interna" mode: the same place as the reply box, in the notes' colour,
 * with its own field, button and endpoint. Nothing typed here can reach the visitor.
 */
export function CaseNoteForm({ value, onChange, busy, onSave }: {
  value: string;
  onChange: (value: string) => void;
  busy: CaseAction | null;
  onSave: () => void | Promise<void>;
}) {
  const { t } = useApp();
  const noteId = useId();
  const hintId = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  // Grows with its text, as the reply box does.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`;
  }, [value]);
  return (
    <form
      className="ar-composer ar-composer-notemode ar-case-note-form"
      data-testid="case-note-form"
      onSubmit={(e) => { e.preventDefault(); void onSave(); }}
    >
      <label className="sr-only" htmlFor={noteId}>{t("inboxPage.case.noteTitle")}</label>
      <textarea
        ref={ref}
        id={noteId}
        rows={1}
        className="ar-composer-input"
        aria-describedby={hintId}
        value={value}
        maxLength={NOTE_MAX}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (isSendShortcut(e)) { e.preventDefault(); void onSave(); } }}
        placeholder={t("inboxPage.case.notePlaceholder")}
      />
      <div className="ar-composer-row">
        <span className="ar-composer-where" id={hintId}><Lock aria-hidden="true" /><span>{t("inboxPage.case.noteHint")}</span></span>
        <span className="ar-composer-tools">
          <Button type="submit" variant="secondary" size="sm" disabled={!value.trim() || busy === "note"}>
            {busy === "note" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {t("inboxPage.case.noteSave")}
          </Button>
        </span>
      </div>
    </form>
  );
}

/** An internal note in the transcript: a labelled block, never a message bubble. */
export function CaseNoteBlock({ note }: { note: Note }) {
  const { t } = useApp();
  return (
    <aside className="ar-case-note" aria-label={t("inboxPage.case.noteTitle")} data-testid="case-note">
      <div className="ar-case-note-head">
        <Lock aria-hidden="true" />
        <b>{t("inboxPage.case.noteTitle")}</b>
        <span>{t("inboxPage.case.noteOnlyTeam")}</span>
        <span aria-hidden="true">·</span>
        <span>{[note.author, formatTime(note.created_at)].filter(Boolean).join(" · ")}</span>
      </div>
      <p className="ar-case-note-body">{note.content}</p>
    </aside>
  );
}

/** Under a message (or for the receipt, on its own line): how its e-mail went, with resend when it failed. */
export function CaseMailState({ email, side, busy, onResend }: {
  email: CaseEmail;
  side: "team" | "visitor" | "center";
  busy: CaseAction | null;
  onResend?: (emailId: number) => Promise<boolean>;
}) {
  const { t } = useApp();
  const receipt = email.kind === "receipt";
  const address = email.address || "";
  let text: string;
  let state: "sent" | "pending" | "failed" | "received" = "sent";
  if (email.direction === "inbound") {
    state = "received";
    text = t(email.other_address ? "inboxPage.case.mail.receivedOther" : "inboxPage.case.mail.received");
  } else if (email.status === "sent") {
    text = tf(t, receipt ? "inboxPage.case.mail.receiptSent" : "inboxPage.case.mail.sent", { email: address });
  } else if (email.status === "failed") {
    state = "failed";
    text = tf(t, receipt ? "inboxPage.case.mail.receiptFailed" : "inboxPage.case.mail.failed", { email: address });
  } else if (email.status === "pending") {
    state = "pending";
    text = tf(t, receipt ? "inboxPage.case.mail.receiptPending" : "inboxPage.case.mail.pending", { email: address });
  } else {
    return null;
  }
  const resending = busy === `resend:${email.id}`;
  return (
    <div className="ar-case-mailstate" data-side={side} data-state={state} data-testid="case-mail-state">
      {state === "pending" ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Mail aria-hidden="true" />}
      <span>{text}</span>
      {state === "failed" && onResend && (
        <button type="button" className="ark-focus" disabled={resending} onClick={() => void onResend(email.id)}>
          {t(resending ? "inboxPage.case.mail.resending" : "inboxPage.case.mail.resend")}
        </button>
      )}
    </div>
  );
}
