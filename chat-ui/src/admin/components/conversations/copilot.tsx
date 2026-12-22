/**
 * The staff copilot's pieces in Messaggi (rules: copilot-model.ts, requests: use-copilot.ts):
 * the line under a message that was translated, the summary block, the two actions of the
 * composer, the suggested reply and the preview of a reply about to go out translated.
 * Nothing here sends anything to the visitor: a suggestion is put in the composer, and a
 * translation leaves only when the person presses send.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/admin/app-context";
import { PlanLock } from "@/admin/components/shared/plan-lock";
import { ExternalLink, Languages, Loader2, MoreHorizontal, Pencil, RefreshCw, Sparkles } from "@/components/icons";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconButton } from "@/admin/components/shared/kit";
import { tf } from "./inbox-format";
import type { CopilotState, CopilotSummary, ShownMessage, Suggestion } from "./copilot-model";
import type { CopilotBusy } from "@/admin/hooks/use-copilot";
import "./copilot.css";

const SUMMARY_MAX = 4000;

/** Under a message with two texts: which one is on screen, and the tap to the other. */
export function CopilotMessageNote({ kind, side, language, onFlip }: {
  kind: ShownMessage["kind"]; side: "visitor" | "team"; language: string; onFlip: () => void;
}) {
  const { t } = useApp();
  if (kind === "plain") return null;
  const label = kind === "translated" ? tf(t, "inboxPage.copilot.translate.translated", { language })
    : kind === "original" ? t("inboxPage.copilot.translate.original")
      : kind === "yours" ? t("inboxPage.copilot.translate.yourText")
        : tf(t, "inboxPage.copilot.translate.sentText", { language });
  const action = kind === "translated" ? "showOriginal" : kind === "original" ? "showTranslation" : kind === "yours" ? "showSent" : "showYours";
  return (
    <div className="ar-copilot-msg-note" data-side={side} data-kind={kind} data-testid="copilot-message-note">
      <Languages aria-hidden="true" />
      <span>{label}</span>
      <button type="button" onClick={onFlip}>{t(`inboxPage.copilot.translate.${action}`)}</button>
    </div>
  );
}

function summaryBy(summary: CopilotSummary, t: (key: string) => string): string {
  if (summary.source === "handoff") return t("inboxPage.copilot.summary.byHandoff");
  if (summary.source === "model") return t("inboxPage.copilot.summary.byModel");
  return summary.author_name ? tf(t, "inboxPage.copilot.summary.byStaff", { name: summary.author_name }) : t("inboxPage.copilot.summary.byStaffUnnamed");
}

/** In a menu, under an action the month's allowance switched off: why. Visible, since a disabled item shows no tooltip. */
export function CopilotCapNote({ id }: { id: string }) {
  const { t } = useApp();
  return <p id={id} className="m-0 px-2 pb-1.5 text-xs leading-[18px] text-muted-foreground">{t("inboxPage.copilot.capReached")}</p>;
}

/** The handoff summary: read, edited in place, or asked again. */
export function CopilotSummaryBlock({ summary, busy, capReached, onWrite, onSave }: {
  summary: CopilotSummary; busy: CopilotBusy | null; capReached: boolean;
  onWrite: () => Promise<boolean>; onSave: (text: string) => Promise<boolean>;
}) {
  const { t } = useApp();
  const [editing, setEditing] = useState(false);
  // Folded to a few lines until asked: the details pane is narrow.
  const [open, setOpen] = useState(false);
  const [folds, setFolds] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [draft, setDraft] = useState(summary.text);
  const fieldId = useId();
  const capId = useId();
  // A summary written again while the editor is closed is the new starting text.
  useEffect(() => { if (!editing) setDraft(summary.text); }, [summary.text, editing]);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (el && !open) setFolds(el.scrollHeight > el.clientHeight + 1);
  }, [summary.text, open, editing]);
  const save = async () => {
    const text = draft.trim();
    if (!text || busy) return;
    if (text === summary.text.trim() || await onSave(text)) setEditing(false);
  };
  return (
    <section className="ar-copilot-summary" aria-label={t("inboxPage.copilot.summary.title")} data-testid="copilot-summary">
      <div className="ar-copilot-summary-head">
        <h4 className="ark-lbl">{t("inboxPage.copilot.summary.title")}</h4>
        {!editing && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                icon={busy === "summary" ? Loader2 : MoreHorizontal}
                size="sm"
                label={t("inboxPage.copilot.summary.actions")}
                className={busy === "summary" ? "ar-copilot-summary-menu ar-copilot-summary-busy" : "ar-copilot-summary-menu"}
                aria-busy={busy === "summary" || undefined}
                data-testid="copilot-summary-menu"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem disabled={busy !== null} onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4 mr-2" />
                {t("inboxPage.copilot.summary.edit")}
              </DropdownMenuItem>
              <DropdownMenuItem disabled={busy !== null || capReached} aria-describedby={capReached ? capId : undefined} onClick={() => void onWrite()}>
                <RefreshCw className="h-4 w-4 mr-2" />
                {t("inboxPage.copilot.summary.again")}
              </DropdownMenuItem>
              {capReached && <CopilotCapNote id={capId} />}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <label className="sr-only" htmlFor={fieldId}>{t("inboxPage.copilot.summary.label")}</label>
          <textarea id={fieldId} value={draft} maxLength={SUMMARY_MAX} autoFocus onChange={(e) => setDraft(e.target.value)} />
          <div className="ar-copilot-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => { setEditing(false); setDraft(summary.text); }}>{t("common.cancel")}</Button>
            <Button type="submit" variant="secondary" size="sm" disabled={!draft.trim() || busy === "saveSummary"}>
              {busy === "saveSummary" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("inboxPage.copilot.summary.save")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p ref={textRef} className="ar-copilot-summary-text" data-open={open || undefined}>{summary.text}</p>
          {(folds || open) && (
            <button type="button" className="ar-copilot-more" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
              {open ? t("inboxPage.copilot.summary.less") : t("inboxPage.copilot.summary.more")}
            </button>
          )}
          <span className="ar-copilot-summary-by">{summaryBy(summary, t)}</span>
        </>
      )}
    </section>
  );
}

/** Shown to an administrator on a plan without the copilot, when they ask for it. */
export function CopilotUpsell() {
  const { t } = useApp();
  return <PlanLock plan="business" text={t("planLock.copilot")} testId="copilot-plan-note" className="ar-copilot-upsell" />;
}

/** The copilot's line at the top of the composer: what it is doing for this thread, and its two actions. */
export function CopilotBar({ state, busy, translating, canSuggest, showUpsellAction, onSuggest, onSummarise, onUpsell, part }: {
  state: CopilotState | null; busy: CopilotBusy | null; translating: boolean;
  /** The visitor wrote something a reply can be drafted for. */
  canSuggest: boolean;
  /** An administrator on a plan without the copilot: the action opens the plan note. */
  showUpsellAction: boolean;
  onSuggest: () => void; onSummarise: () => void; onUpsell: () => void;
  /**
   * The composer draws the two halves apart: the note (the customer's language,
   * the allowance) above the box, the actions in its row of buttons. Without
   * it both come on one line.
   */
  part?: "note" | "actions";
}) {
  const { t } = useApp();
  if (!state) return null;
  if (!state.available) {
    if (!showUpsellAction || part === "note") return null;
    const action = (
      <Button type="button" variant="ghost" size="sm" onClick={onUpsell} data-testid="copilot-suggest">
        <Sparkles className="size-3.5" aria-hidden="true" />
        <span className="ar-copilot-label">{t("inboxPage.copilot.suggest")}</span>
      </Button>
    );
    if (part === "actions") return <span className="ar-copilot-bar-actions">{action}</span>;
    return (
      <div className="ar-copilot-bar">
        <span className="ar-composer-spacer" />
        {action}
      </div>
    );
  }
  const capReached = !!state.cap?.reached;
  const language = state.visitor_language_name || state.visitor_language || "";
  const note = capReached ? (
    <span className="ar-copilot-bar-note" role="status">
      <span>
        {t("inboxPage.copilot.capReached")}
        {state.translate && ` ${tf(t, "inboxPage.copilot.capReachedTranslate", { language })}`}
      </span>
    </span>
  ) : state.translate ? (
    <span className="ar-copilot-bar-note" role="status" data-testid="copilot-translate-note">
      {translating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Languages aria-hidden="true" />}
      <span>{translating ? t("inboxPage.copilot.translate.pending") : tf(t, "inboxPage.copilot.translate.note", { language })}</span>
    </span>
  ) : null;
  const actions = (
    <span className="ar-copilot-bar-actions" data-testid={part === "actions" ? "copilot-bar" : undefined}>
      {!state.summary && (
        <Button type="button" variant="ghost" size="sm" disabled={busy !== null || capReached} aria-busy={busy === "summary" || undefined} onClick={onSummarise} data-testid="copilot-summarise">
          {busy === "summary" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          {busy === "summary" ? t("inboxPage.copilot.summary.writing") : t("inboxPage.copilot.summary.write")}
        </Button>
      )}
      <Button type="button" variant="ghost" size="sm" disabled={busy !== null || capReached || !canSuggest} aria-busy={busy === "suggest" || undefined} onClick={onSuggest} data-testid="copilot-suggest">
        {busy === "suggest" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
        <span className="ar-copilot-label">{busy === "suggest" ? t("inboxPage.copilot.suggesting") : t("inboxPage.copilot.suggest")}</span>
      </Button>
    </span>
  );
  if (part === "actions") return actions;
  if (part === "note") return note && <div className="ar-copilot-bar ar-copilot-bar-noteonly">{note}</div>;
  return (
    <div className="ar-copilot-bar" data-testid="copilot-bar">
      {note || <span className="ar-composer-spacer" />}
      {actions}
    </div>
  );
}

/** A draft and the pages it was written from; it reaches the composer only on "Usa questa risposta". */
export function SuggestionCard({ suggestion, onUse, onDiscard }: { suggestion: Suggestion; onUse: () => void; onDiscard: () => void }) {
  const { t } = useApp();
  if (suggestion.no_answer || !suggestion.text) {
    return (
      <div className="ar-copilot-card" role="status" data-testid="copilot-suggestion" data-empty="true">
        <p className="ar-copilot-card-text">{t("inboxPage.copilot.noAnswer")}</p>
        <div className="ar-copilot-actions">
          <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>{t("common.close")}</Button>
        </div>
      </div>
    );
  }
  return (
    <div className="ar-copilot-card" data-testid="copilot-suggestion">
      <div className="ar-copilot-card-head">
        <b>{t("inboxPage.copilot.suggestionTitle")}</b>
        <span>{t("inboxPage.copilot.suggestionHint")}</span>
      </div>
      <p className="ar-copilot-card-text">{suggestion.text}</p>
      {suggestion.from_pages === false && (
        <p className="ar-copilot-card-note" data-testid="copilot-from-chat">
          {t("inboxPage.copilot.fromChat")}
          {/\[[^\]\n]+\]/.test(suggestion.text) && ` ${t("inboxPage.copilot.fillBlanks")}`}
        </p>
      )}
      {suggestion.sources.length > 0 && (
        <div className="ar-copilot-sources">
          <span>{t("inboxPage.copilot.sources")}</span>
          <ul>
            {suggestion.sources.map((source) => (
              <li key={source.url}>
                {/^https?:\/\//i.test(source.url) ? (
                  <a href={source.url} target="_blank" rel="noopener noreferrer">
                    {source.title}
                    <ExternalLink aria-hidden="true" />
                  </a>
                ) : source.title}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="ar-copilot-actions">
        <Button type="button" variant="ghost" size="sm" onClick={onDiscard}>{t("inboxPage.copilot.discard")}</Button>
        <Button type="button" size="sm" onClick={onUse}>{t("inboxPage.copilot.use")}</Button>
      </div>
    </div>
  );
}

export interface ReplyPreviewState { draft: string; text?: string; language?: string; /** The translation did not come back. */ failed?: boolean }

/** What the customer will receive, before it leaves. */
export function TranslationPreview({ preview, sending, onSend, onSendAsIs, onEdit, onRetry }: {
  preview: ReplyPreviewState; sending: boolean; onSend: () => void; onSendAsIs: () => void; onEdit: () => void;
  /** Ask for the translation again, after a failure (absent once translations are used up). */
  onRetry?: () => void;
}) {
  const { t } = useApp();
  const ready = typeof preview.text === "string";
  return (
    <div className="ar-copilot-card" data-testid="copilot-reply-preview" aria-busy={(!ready && !preview.failed) || undefined}>
      {ready ? (
        <>
          <div className="ar-copilot-card-head">
            <b>{tf(t, "inboxPage.copilot.translate.previewTitle", { language: preview.language ?? "" })}</b>
          </div>
          <p className="ar-copilot-card-text">{preview.text}</p>
        </>
      ) : preview.failed ? (
        <p className="ar-copilot-card-text" role="alert">{t("inboxPage.copilot.errors.translateReply")}</p>
      ) : (
        <div className="ar-copilot-card-text ar-copilot-card-wait" role="status">
          <Loader2 className="animate-spin" aria-hidden="true" />
          {t("inboxPage.copilot.translate.previewLoading")}
        </div>
      )}
      <div className="ar-copilot-actions">
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} disabled={sending}>{t("inboxPage.copilot.translate.editReply")}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onSendAsIs} disabled={sending}>{t("inboxPage.copilot.translate.sendAsIs")}</Button>
        {preview.failed
          ? onRetry && <Button type="button" size="sm" onClick={onRetry} disabled={sending}>{t("inboxPage.list.retry")}</Button>
          : <Button type="button" size="sm" onClick={onSend} disabled={!ready || sending}>{t("inboxPage.copilot.translate.sendTranslated")}</Button>}
      </div>
    </div>
  );
}
