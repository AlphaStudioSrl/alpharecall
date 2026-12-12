import { useState } from "react";
import { useApp } from "@/admin/app-context";
import { formatShortDate } from "@/admin/lib/datetime";
import { formatNumber } from "@/admin/lib/format";
import { interpolate, type TFunction } from "@/admin/lib/i18n";
import type { SupportIssue, SupportState } from "@/admin/lib/support-state";
import { ChatIdentity, ChatSuggestions, ChatWelcome } from "@/components/chat/presentation";
import { SupportActionCard, type SupportActionRunner } from "./support-action-card";

/** Where the owner is: the leaf id sent to the API and the name shown in the card. */
export interface SupportPlace {
  /** "assistente/contenuti" (lib/nav.ts leaf id). */
  id: string;
  /** "Addestramento, Contenuti". */
  label: string;
}

const SECTIONS = new Set(["oggi", "inbox", "richieste", "statistiche", "assistente", "widget", "impostazioni"]);
const ISSUE_QUESTION: Partial<Record<SupportIssue["id"], string>> = {
  sync_failed: "sync", never_synced: "sync", sync_stale: "sync",
  replies_low: "replies", replies_exhausted: "replies", trial_ended: "replies",
  calendar_disconnected: "calendar", widget_off: "widget", widget_test_mode: "widget",
};

/** The sentence for one problem, with its figures. */
export function issueText(t: TFunction, issue: SupportIssue): string {
  const params = issue.params || {};
  if (issue.id === "sync_failed") {
    const date = formatShortDate(params.last_ok_at, "");
    return date ? interpolate(t("support.issue.sync_failed"), { date }) : t("support.issue.sync_failed_first");
  }
  const vars: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) if (value !== null && value !== undefined) vars[key] = typeof value === "number" ? formatNumber(value) : value;
  return interpolate(t(`support.issue.${issue.id}`), vars);
}

/**
 * Up to four questions for the opening: first the ones about what is wrong on
 * this site now, then the ones that belong to the open section, and always the
 * way to a person.
 */
export function openingSuggestions(t: TFunction, placeId: string, state: SupportState | null): string[] {
  const out: string[] = [];
  const add = (text: string) => { if (text && !out.includes(text)) out.push(text); };
  for (const issue of state?.issues || []) {
    const key = ISSUE_QUESTION[issue.id];
    if (key && out.length < 2) add(t(`support.suggest.state.${key}`));
  }
  const section = placeId.split("/")[0];
  if (SECTIONS.has(section)) for (const n of [1, 2, 3]) if (out.length < 3) add(t(`support.suggest.${section}.${n}`));
  add(t("support.suggest.human"));
  return out;
}

function siteLine(t: TFunction, site: NonNullable<SupportState["site"]>): string {
  const parts: string[] = [];
  if (site.pages > 0) parts.push(interpolate(t("support.context.pages"), { n: formatNumber(site.pages) }));
  if (site.plan) parts.push(interpolate(t("support.context.plan"), { plan: site.plan }));
  if (site.replies_limit > 0) parts.push(interpolate(t("support.context.replies"), { used: formatNumber(site.replies_used), limit: formatNumber(site.replies_limit) }));
  return parts.join(" · ");
}

/**
 * The panel before the first message: what is wrong (with the card that fixes
 * it), where the owner is and what the site looks like, then the questions
 * that fit this page and this state.
 */
export function SupportOpening({ place, state, runner, onPick, disabled }: {
  place: SupportPlace; state: SupportState | null; runner: SupportActionRunner;
  onPick: (question: string) => void; disabled?: boolean;
}) {
  const { t } = useApp();
  // The worst first (the API sorts them); three at most, the rest is noise.
  const live = (state?.issues || []).slice(0, 3);
  const liveCarded = live.find((issue) => issue.action && runner.allowed.includes(issue.action));
  // Once the owner said yes, what they answered stays on screen: the fix
  // itself removes the problem from the state (and a running sync takes the
  // action off the offered list), and the progress and the receipt must not
  // disappear with it.
  const [acted, setActed] = useState<{ issues: SupportIssue[]; carded: SupportIssue } | null>(null);
  const issues = acted?.issues ?? live;
  const carded = acted?.carded ?? liveCarded;
  const facts = state?.site ? siteLine(t, state.site) : "";
  return (
    <div className="ar-support-opening">
      {issues.length > 0 && (
        <div className="ar-support-message ar-msg-group" data-support-issues>
          <ChatIdentity name={t("support.assistantName")} />
          <div className="ar-support-message-content text-sm">
            {issues.map((issue) => <p key={issue.id} data-severity={issue.severity}>{issueText(t, issue)}</p>)}
          </div>
          {carded?.action && <SupportActionCard key={carded.id} action={carded.action} runner={runner} onAskTeam={onPick}
            onConfirm={() => setActed({ issues, carded })} />}
        </div>
      )}
      {issues.length === 0 && <ChatWelcome title={t("support.emptyTitle")} subtitle={t("support.startChat")} />}
      {(place.id || facts) && (
        <div className="ar-support-context">
          {place.id && <b>{interpolate(t("support.context.title"), { section: place.label })}</b>}
          {facts && <span>{facts}</span>}
        </div>
      )}
      <ChatSuggestions questions={openingSuggestions(t, place.id, state)} onPick={onPick} disabled={!!disabled} />
    </div>
  );
}
