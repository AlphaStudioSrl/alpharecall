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
import { useNavigate } from "@/admin/lib/nav-context";
import { ArrowRight, ExternalLink, Languages, Loader2, Pencil, RefreshCw, Sparkles } from "@/components/icons";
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

/** The handoff summary: read, edited in place, or asked again. */
export function CopilotSummaryBlock({ summary, busy, capReached, onWrite, onSave }: {
  summary: CopilotSummary; busy: CopilotBusy | null; capReached: boolean;
  onWrite: () => Promise<boolean>; onSave: (text: string) => Promise<boolean>;
}) {
  const { t } = useApp();
  const [editing, setEditing] = useState(false);
  // Folded to two lines until asked: on a phone the conversation needs the room.
  const [open, setOpen] = useState(false);
  const [folds, setFolds] = useState(false);
  const textRef = useRef<HTMLParagraphElement>(null);
  const [draft, setDraft] = useState(summary.text);
  const fieldId = useId();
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
        <h3>{t("inboxPage.copilot.summary.title")}</h3>
        <span className="ar-copilot-summary-by">{summaryBy(summary, t)}</span>
        {!editing && (
          <span className="ar-copilot-summary-actions">
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)} disabled={busy !== null}>
              <Pencil className="size-3.5" aria-hidden="true" />
              {t("inboxPage.copilot.summary.edit")}
            </Button>
            <Button
              type="button" variant="ghost" size="sm" disabled={busy !== null || capReached}
              title={capReached ? t("inboxPage.copilot.capReached") : undefined}
              aria-busy={busy === "summary" || undefined} onClick={() => void onWrite()}
            >
              {busy === "summary" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
              {t("inboxPage.copilot.summary.again")}
            </Button>
          </span>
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
        </>
      )}
    </section>
  );
}

/** Shown to an administrator on a plan without the copilot, when they ask for it. */
export function CopilotUpsell() {
  const { t } = useApp();
  const navigate = useNavigate();
  return (
    <div className="ars-upsell ar-copilot-upsell" data-testid="copilot-plan-note">
      <div>
        <b className="flex items-center gap-2">
          <Sparkles className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
          {t("inboxPage.copilot.upsellTitle")}
        </b>
        <p>{t("inboxPage.copilot.upsellBody")}</p>
      </div>
      <span>
        <Button size="sm" onClick={() => navigate("impostazioni/piano")}>
          {t("inboxPage.copilot.upsellCta")}
          <ArrowRight className="size-4" />
        </Button>
      </span>
    </div>
  );
}

/** The copilot's line at the top of the composer: what it is doing for this thread, and its two actions. */
export function CopilotBar({ state, busy, translating, canSuggest, showUpsellAction, onSuggest, onSummarise, onUpsell }: {
  state: CopilotState | null; busy: CopilotBusy | null; translating: boolean;
  /** The visitor wrote something a reply can be drafted for. */
  canSuggest: boolean;
  /** An administrator on a plan without the copilot: the action opens the plan note. */
  showUpsellAction: boolean;
  onSuggest: () => void; onSummarise: () => void; onUpsell: () => void;
}) {
  const { t } = useApp();
  if (!state) return null;
  if (!state.available) {
    if (!showUpsellAction) return null;
    return (
      <div className="ar-copilot-bar">
        <span className="ar-composer-spacer" />
        <Button type="button" variant="ghost" size="sm" onClick={onUpsell} data-testid="copilot-suggest">
          <Sparkles className="size-3.5" aria-hidden="true" />
          {t("inboxPage.copilot.suggest")}
        </Button>
      </div>
    );
  }
  const capReached = !!state.cap?.reached;
  const language = state.visitor_language_name || state.visitor_language || "";
  return (
    <div className="ar-copilot-bar" data-testid="copilot-bar">
      {capReached ? (
        <span className="ar-copilot-bar-note" role="status">{t("inboxPage.copilot.capReached")}</span>
      ) : state.translate ? (
        <span className="ar-copilot-bar-note" role="status" data-testid="copilot-translate-note">
          {translating ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Languages aria-hidden="true" />}
          <span>{translating ? t("inboxPage.copilot.translate.pending") : tf(t, "inboxPage.copilot.translate.note", { language })}</span>
        </span>
      ) : <span className="ar-composer-spacer" />}
      <span className="ar-copilot-bar-actions">
        {!state.summary && (
          <Button type="button" variant="ghost" size="sm" disabled={busy !== null || capReached} aria-busy={busy === "summary" || undefined} onClick={onSummarise} data-testid="copilot-summarise">
            {busy === "summary" && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            {busy === "summary" ? t("inboxPage.copilot.summary.writing") : t("inboxPage.copilot.summary.write")}
          </Button>
        )}
        <Button type="button" variant="ghost" size="sm" disabled={busy !== null || capReached || !canSuggest} aria-busy={busy === "suggest" || undefined} onClick={onSuggest} data-testid="copilot-suggest">
          {busy === "suggest" ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />}
          {busy === "suggest" ? t("inboxPage.copilot.suggesting") : t("inboxPage.copilot.suggest")}
        </Button>
      </span>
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
      {suggestion.sources.length > 0 && (
        <div className="ar-copilot-sources">
          <span>{t("inboxPage.copilot.sources")}</span>
          <ul>
            {suggestion.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title}
                  <ExternalLink aria-hidden="true" />
                </a>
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

export interface ReplyPreviewState { draft: string; text?: string; language?: string }

/** What the customer will receive, before it leaves. */
export function TranslationPreview({ preview, sending, onSend, onSendAsIs, onEdit }: {
  preview: ReplyPreviewState; sending: boolean; onSend: () => void; onSendAsIs: () => void; onEdit: () => void;
}) {
  const { t } = useApp();
  const ready = typeof preview.text === "string";
  return (
    <div className="ar-copilot-card" data-testid="copilot-reply-preview" aria-busy={!ready || undefined}>
      {ready ? (
        <>
          <div className="ar-copilot-card-head">
            <b>{tf(t, "inboxPage.copilot.translate.previewTitle", { language: preview.language ?? "" })}</b>
          </div>
          <p className="ar-copilot-card-text">{preview.text}</p>
        </>
      ) : (
        <div className="ar-copilot-card-text ar-copilot-card-wait" role="status">
          <Loader2 className="animate-spin" aria-hidden="true" />
          {t("inboxPage.copilot.translate.previewLoading")}
        </div>
      )}
      <div className="ar-copilot-actions">
        <Button type="button" variant="ghost" size="sm" onClick={onEdit} disabled={sending}>{t("inboxPage.copilot.translate.editReply")}</Button>
        <Button type="button" variant="ghost" size="sm" onClick={onSendAsIs} disabled={sending}>{t("inboxPage.copilot.translate.sendAsIs")}</Button>
        <Button type="button" size="sm" onClick={onSend} disabled={!ready || sending}>{t("inboxPage.copilot.translate.sendTranslated")}</Button>
      </div>
    </div>
  );
}
