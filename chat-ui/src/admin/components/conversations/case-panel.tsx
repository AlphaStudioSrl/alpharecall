/**
 * The support case inside a Messaggi thread: the strip under the head
 * (reference, state, owner, e-mail), the internal-note form, a note in the
 * transcript and how a message's e-mail went.
 *
 * A note is never a reply: it has its own form (not the reply composer), its
 * own colour and label, and its own endpoint; nothing here can send one.
 */
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ArrowRight, Loader2, Lock, Mail, Users } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { useNavigate } from "@/admin/lib/nav-context";
import { formatTime } from "@/admin/lib/datetime";
import { SelectPill, Tag } from "@/admin/components/shared/kit";
import type { CaseAction, CaseAssignee } from "@/admin/hooks/use-case";
import { tf } from "./inbox-format";
import type { CaseEmail, CaseNote as Note, CaseState, SupportCase } from "./case-model";
import "../settings/impostazioni.css"; // .ars-upsell
import { CaseTeamRow } from "@/admin/components/team/case-targets";
import "./case.css";

const STATE_TONE: Record<CaseState, "warn" | "info" | "mute" | "accent"> = {
  new: "warn", open: "info", waiting_customer: "mute", resolved: "accent",
};
const NOBODY = "none";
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

export interface CaseBarProps {
  data: SupportCase;
  /** The site's plan lets a case have an owner. */
  ownership: boolean;
  assignees: CaseAssignee[];
  busy: CaseAction | null;
  onAssign: (wpUserId: number | null, self?: boolean) => Promise<boolean>;
  onAddNote: (body: string) => Promise<boolean>;
  /** Business: the conversation, and how to read the case again after its topic changed. */
  conversationId?: number;
  onTeamChanged?: () => void | Promise<void>;
}

export function CaseBar({ data, ownership, assignees, busy, onAssign, onAddNote, conversationId, onTeamChanged }: CaseBarProps) {
  const { t, currentUser } = useApp();
  const [noteOpen, setNoteOpen] = useState(false);
  const [upsellOpen, setUpsellOpen] = useState(false);
  const [note, setNote] = useState("");
  const noteId = useId();
  const hintId = useId();

  const owner = data.assignee;
  // The owner may have left the team: they stay in the list under the name the case kept.
  const people = owner && !assignees.some((p) => p.id === owner.wp_user_id)
    ? [...assignees, { id: owner.wp_user_id, name: owner.name || `#${owner.wp_user_id}` }]
    : assignees;
  const me = Number(currentUser?.id) || 0;
  const mailOk = data.email_status === "ok" && !!data.visitor_email;

  const saveNote = async () => {
    const body = note.trim();
    if (!body || busy) return;
    if (await onAddNote(body)) {
      setNote("");
      setNoteOpen(false);
    }
  };

  return (
    <section className="ar-case" aria-label={tf(t, "inboxPage.case.label", { reference: data.reference })} data-testid="case-bar">
      <div className="ar-case-row">
        <span className="ar-case-ref">{t("inboxPage.case.name")} <b>{data.reference}</b></span>
        <Tag tone={STATE_TONE[data.state] ?? "mute"}>{t(`inboxPage.case.state.${data.state}`)}</Tag>
        <span className={mailOk ? "ar-case-mail" : "ar-case-mail ar-case-mail-off"} data-testid="case-mail">
          <Mail aria-hidden="true" />
          <span>
            {mailOk ? data.visitor_email
              : data.email_status === "bounced" && data.visitor_email
                ? tf(t, "inboxPage.case.mailBounced", { email: data.visitor_email })
                : t("inboxPage.case.mailMissing")}
          </span>
        </span>
        <span className="ar-case-spacer" />
        {ownership ? (
          <SelectPill
            className="ar-case-owner"
            aria-label={t("inboxPage.case.owner")}
            value={owner ? String(owner.wp_user_id) : NOBODY}
            disabled={busy === "assign"}
            onValueChange={(value) => {
              if (value === NOBODY) void onAssign(null);
              else void onAssign(Number(value), Number(value) === me);
            }}
            options={[
              { value: NOBODY, label: t("inboxPage.case.ownerNone") },
              ...people.map((p) => ({
                value: String(p.id),
                label: p.id === me ? tf(t, "inboxPage.case.ownerMe", { name: p.name }) : tf(t, "inboxPage.case.ownerIs", { name: p.name }),
              })),
            ]}
          />
        ) : (
          <button type="button" className="ar-case-btn ark-focus" aria-expanded={upsellOpen} onClick={() => setUpsellOpen((v) => !v)}>
            <Users aria-hidden="true" />
            {t("inboxPage.case.assign")}
          </button>
        )}
        <button
          type="button"
          className="ar-case-btn ar-case-note-btn ark-focus"
          aria-expanded={noteOpen}
          aria-controls={noteOpen ? noteId : undefined}
          onClick={() => setNoteOpen((v) => !v)}
        >
          <Lock aria-hidden="true" />
          <span className="ar-case-note-long">{t("inboxPage.case.noteAdd")}</span>
          {/* A phone shows the short word; the button's name stays the long one. */}
          <span className="ar-case-note-short" aria-hidden="true">{t("inboxPage.case.noteAddShort")}</span>
        </button>
      </div>
      {data.team && conversationId != null && (
        <CaseTeamRow team={data.team} caseId={data.id} conversationId={conversationId} resolved={data.state === "resolved"}
          onChanged={onTeamChanged ?? (() => undefined)} />
      )}
      {!ownership && upsellOpen && <CaseOwnershipUpsell />}
      {noteOpen && (
        <form
          className="ar-case-note-form"
          data-testid="case-note-form"
          onSubmit={(e) => { e.preventDefault(); void saveNote(); }}
        >
          <div className="ar-case-note-title"><Lock aria-hidden="true" /><label htmlFor={noteId}>{t("inboxPage.case.noteTitle")}</label></div>
          <p id={hintId}>{t("inboxPage.case.noteHint")}</p>
          <textarea
            id={noteId}
            aria-describedby={hintId}
            value={note}
            maxLength={NOTE_MAX}
            autoFocus
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("inboxPage.case.notePlaceholder")}
          />
          <div className="ar-case-note-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => setNoteOpen(false)}>{t("common.cancel")}</Button>
            <Button type="submit" variant="secondary" size="sm" disabled={!note.trim() || busy === "note"}>
              {busy === "note" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("inboxPage.case.noteSave")}
            </Button>
          </div>
        </form>
      )}
    </section>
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
