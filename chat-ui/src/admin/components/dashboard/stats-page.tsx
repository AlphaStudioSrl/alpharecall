/**
 * Statistiche: the week (or 30 / 90 days) as a written report that fits one
 * screen. On the left the article: the headline, a lead, a few short
 * sections, what to do about the period and who gets it by e-mail. On the
 * right one panel with the period's figures (conversations by day, results,
 * satisfaction, when visitors write). Under both, the questions and, on
 * Business, the team person by person. A part with nothing to show is left
 * out. "Dati" is the same period as a data sheet (stats-data.tsx).
 *
 * Numbers come from the server's performance report when the proxy has it,
 * otherwise from the /dashboard payload (see use-period-report.ts). The
 * questions (asked most, left unanswered) come from questions.ts.
 */
import React, { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertCircle } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useApp } from "@/admin/app-context";
import { apiFetch } from "@/admin/lib/api";
import { interpolate, numberArticle } from "@/admin/lib/i18n";
import { formatNumber, toNumber } from "@/admin/lib/format";
import { formatDateKey, formatShortDate, getLocale, toZonedDateKey } from "@/admin/lib/datetime";
import { NavLink, useNavigate, type NavTarget } from "@/admin/lib/nav-context";
import { saveNotificationPreferences, useNotificationPreferences } from "@/admin/lib/notification-preferences";
import { useDashboard, type DashboardData } from "@/admin/hooks/use-dashboard";
import { useCartStats, type CartStats } from "@/admin/hooks/use-cart-stats";
import { useCsatStats } from "@/admin/hooks/use-inbox-tools";
import { Bones } from "@/admin/components/shared/bones";
import { HelpTooltip } from "@/admin/components/shared/help-tooltip";
import { Empty, PageHead, Segmented, Toggle } from "@/admin/components/shared/kit";
import { OpenSiteButton } from "@/admin/components/shared/open-site";
import { cn } from "@/admin/lib/utils";
import {
  DAY_MS, MIN_PERCENT_BASE, afterHoursBookings, contacts, hoursSummary, openingGrid,
  partialThreadCount, percentChange, timeOf, visitorThreads, withoutYouShare,
  type HoursGrid, type HoursSummary, type OpeningGrid, type PeriodDays, type PeriodReport,
} from "./metrics";
import { usePeriodReport } from "./use-period-report";
import { useWaitingThreads, waitingNow } from "./use-waiting-threads";
import { useTeamParts } from "@/admin/components/team/team-report";
import { gapFilteredOnly, useKnowledgeGaps, useTopQuestions, type GapList, type TopQuestions } from "./questions";
import { duration, rich } from "./text";
import { ColumnsChart, chartRows } from "./stats-chart";
import { FigHead, HeatMap, Ledger, More, clock, type LedgerRow } from "./stats-parts";
import { ShareReportCard } from "./share-report-card";
import { SatisfactionFigure, hasSatisfaction } from "./satisfaction-box";
import { StatsData } from "./stats-data";
import "./stats.css";

type T = (key: string) => string;
type View = "report" | "data";

/* ────────── headline ────────── */

function plural(t: T, one: string, many: string, count: number): string {
  return count === 1 ? t(one) : interpolate(t(many), { count: formatNumber(count) });
}

/**
 * The report's opening sentence: what the assistant brought in (or handled),
 * then the same number for the period before.
 *
 * "Luca ha gestito 32 conversazioni, rispetto alle 6 gestite nella settimana
 * precedente." Conversations always compare by count; results switch to a
 * percentage once the period before is a meaningful base. No comparison when the period before has
 * nothing to compare with: zero there reads the same as a site that was not
 * live yet, and a truncated derived report never reaches it.
 */
export function Headline({ t, report, assistant }: { t: T; report: PeriodReport; assistant: string }) {
  const m = report.current;
  const p = report.previous;
  const visits = plural(t, "stats.visitsOne", "stats.visitsMany", m.visits);
  const people = plural(t, "stats.contactsOne", "stats.contactsMany", contacts(m));
  // A truncated count is a lower bound.
  const talks = report.truncated
    ? interpolate(t("stats.conversationsAtLeast"), { count: formatNumber(m.conversations) })
    : plural(t, "stats.conversationsOne", "stats.conversationsMany", m.conversations);
  const results = m.visits + contacts(m);
  const inPrev = t(`stats.prevSame${report.days}`);

  let body: React.ReactNode;
  if (m.visits > 0 && contacts(m) > 0) body = rich(t("stats.headBrought"), { name: assistant, visits, contacts: people }, ["visits"]);
  else if (m.visits > 0) body = rich(t("stats.headBroughtVisits"), { name: assistant, visits }, ["visits"]);
  else if (contacts(m) > 0) body = rich(t("stats.headBroughtContacts"), { name: assistant, contacts: people }, ["contacts"]);
  else if (m.conversations > 0) body = rich(t("stats.headAnswered"), { name: assistant, conversations: talks }, ["conversations"]);
  else return <h2 className="ar-stats-headline">{t("stats.headNothing")}</h2>;

  let tail = ".";
  if (results === 0) {
    // Conversations: always the count ("rispetto alle 6 gestite ...").
    const before = p.conversations;
    if (report.truncated || before <= 0) tail = ".";
    else if (before === m.conversations) tail = interpolate(t("stats.deltaSame"), { prevSame: inPrev });
    else if (before === 1) tail = interpolate(t("stats.vsHandledOne"), { prevSame: inPrev });
    else tail = interpolate(t("stats.vsHandledMany"), { count: formatNumber(before), prevSame: inPrev });
  } else {
    const before = p.visits + contacts(p);
    const pct = percentChange(results, before);
    if (pct !== null && pct !== 0 && before < MIN_PERCENT_BASE) {
      // "il 300% in più" out of 1 then 4: the count says it plainly.
      tail = interpolate(t("stats.deltaVs"), { count: formatNumber(before), prevSame: inPrev });
    } else if (pct !== null) {
      const abs = Math.abs(pct);
      const prev = t(`stats.prev${report.days}`);
      if (pct > 0) tail = interpolate(t("stats.deltaUp"), { pct: abs, il: numberArticle(abs), prev });
      else if (pct < 0) tail = interpolate(t("stats.deltaDown"), { pct: abs, il: numberArticle(abs), prev });
      else tail = interpolate(t("stats.deltaSame"), { prevSame: inPrev });
    }
  }
  return (
    <h2 className="ar-stats-headline">
      {body}
      {tail}
    </h2>
  );
}

/* ────────── insights ────────── */

/**
 * Something the period's numbers say. One with an action is a "Da fare" item;
 * one without is a sentence of the article.
 */
interface Insight {
  key: string;
  title: string;
  text: string;
  action?: { label: string; to?: NavTarget; params?: Record<string, string>; intent?: string; onClick?: () => void };
}

const quoted = (text: string) => `\u201C${text}\u201D`;

function useInsights(t: T, data: DashboardData, report: PeriodReport, assistant: string, gaps: GapList | null | undefined, cart: CartStats | null): Insight[] {
  const prefs = useNotificationPreferences();
  const { settings } = useApp();
  const inboxWaiting = useWaitingThreads(Boolean(settings.tenant_id));
  return useMemo(() => {
    const list: Insight[] = [];
    const m = report.current;
    const p = report.previous;
    const now = report.end.getTime();

    // People waiting right now: the most actionable thing on the page.
    const waiting = waitingNow(data, inboxWaiting);
    if (waiting) {
      const { count, oldest } = waiting;
      list.push({
        key: "waiting",
        title: count === 1 ? t("stats.waitingTitleOne") : interpolate(t("stats.waitingTitleMany"), { count: formatNumber(count) }),
        // A chat waiting since before the period is not in its numbers: say
        // so, or "100% senza di te" next to "aspetta da 63 giorni" reads as a contradiction.
        text: interpolate(t(oldest < report.start.getTime() ? "stats.waitingTextOld" : "stats.waitingText"), { time: duration(t, Date.now() - oldest) }),
        action: { label: t("stats.openInbox"), to: "inbox/persone" },
      });
    }

    // Handoffs happen but nobody gets told.
    if (prefs.escalation === false && (waiting || m.handedOff > 0)) {
      list.push({
        key: "notify",
        title: t("stats.notifyOffTitle"),
        text: interpolate(t("stats.notifyOffText"), { name: assistant }),
        action: {
          label: t("stats.notifyOn"),
          onClick: () => {
            saveNotificationPreferences({ escalation: true })
              .then(() => toast.success(t("stats.notifyDone")))
              .catch(() => toast.error(t("stats.notifyFailed")));
          },
        },
      });
    }

    // Bookings made while the practice is closed: what the assistant is worth.
    const late = afterHoursBookings(data, now - report.days * DAY_MS, now);
    if (late.total >= 3 && late.count / late.total >= 0.4) {
      list.push({
        key: "after-hours",
        title: t("stats.afterHoursTitle"),
        text: interpolate(t("stats.afterHoursText"), { count: late.count, total: late.total }),
      });
    }

    // A question that keeps coming back without an answer: one FAQ fixes it.
    const top = gaps?.groups[0];
    if (top && top.count >= 2) {
      list.push({
        key: "gap",
        title: t("stats.gapInsightTitle"),
        text: interpolate(t("stats.gapInsightText"), { q: quoted(top.question), count: formatNumber(top.count) }),
        action: { label: t("stats.writeAnswer"), to: "assistente/faq", intent: "add-faq", params: { q: top.question, gap: top.key } },
      });
    } else if (gaps && gaps.questions >= 3) {
      list.push({
        key: "gap",
        title: interpolate(t("stats.gapsManyTitle"), { count: formatNumber(gaps.questions) }),
        text: interpolate(t("stats.gapsManyText"), { name: assistant }),
        action: { label: t("stats.openFaq"), to: "assistente/faq" },
      });
    }

    // What the spam shield stopped in the period: replies the plan did not pay for, and where to check them.
    const stopped = report.spam;
    if (stopped) {
      list.push({
        key: "spam",
        title: interpolate(t(stopped.conversations === 1 ? "stats.spamTitleOne" : "stats.spamTitle"), { count: formatNumber(stopped.conversations) }),
        text: interpolate(t(stopped.conversations === 1 ? "stats.spamTextOne" : "stats.spamText"), {
          count: formatNumber(stopped.conversations), replies: formatNumber(stopped.messages),
        }),
        action: { label: t("stats.openSpam"), to: "inbox/persone", params: { spam: "spam" } },
      });
    }

    // What the chat put in the shop's cart (counted in this site: class-ar-shop-cart.php).
    if (cart?.available && cart.added > 0) {
      list.push({
        key: "cart",
        title: interpolate(t(cart.added === 1 ? "stats.cartTitleOne" : "stats.cartTitle"), { count: formatNumber(cart.added) }),
        text: cart.products.length
          ? interpolate(t("stats.cartText"), { products: cart.products.map((p) => `${p.name} (${formatNumber(p.count)})`).join(", ") })
          : "",
      });
    }

    // How much of the work never reached the team.
    const share = withoutYouShare(m);
    if (share !== null && m.conversations >= 5 && !report.truncated) {
      // A high share is told in the lead; a low one is something to work on.
      if (share < 70) {
        list.push({
          key: "share",
          title: interpolate(t("stats.handoffTitle"), { pct: 100 - share }),
          text: interpolate(t("stats.handoffText"), { count: formatNumber(Math.min(m.handedOff, m.conversations)), total: formatNumber(m.conversations) }),
          action: { label: t("stats.openFaq"), to: "assistente/faq" },
        });
      }
    }

    // Contacts moving a lot either way.
    const nowContacts = contacts(m);
    const prevContacts = contacts(p);
    const change = percentChange(nowContacts, prevContacts);
    if (change !== null && prevContacts >= MIN_PERCENT_BASE && Math.abs(change) >= 20) {
      list.push({
        key: "contacts",
        title: interpolate(t(change > 0 ? "stats.contactsUpTitle" : "stats.contactsDownTitle"), { pct: Math.abs(change), del: numberArticle(Math.abs(change), "del") }),
        text: interpolate(t("stats.contactsText"), { now: formatNumber(nowContacts), prev: formatNumber(prevContacts) }),
        action: change < 0 ? { label: t("stats.reviewTools"), to: "assistente/strumenti" } : undefined,
      });
    }

    // What visitors say about it.
    if (m.feedbackAverage !== null && m.feedbackCount >= 3) {
      const avg = m.feedbackAverage.toLocaleString(getLocale(), { maximumFractionDigits: 1 });
      const good = m.feedbackAverage >= 4;
      if (good || m.feedbackAverage < 3.5) {
        list.push({
          key: "feedback",
          title: interpolate(t(good ? "stats.feedbackGoodTitle" : "stats.feedbackBadTitle"), { avg }),
          text: interpolate(t("stats.feedbackText"), { count: formatNumber(m.feedbackCount) }),
          action: good ? undefined : { label: t("stats.readFeedback"), to: "richieste/elenco", params: { tab: "feedback" } },
        });
      }
    }
    return list;
  }, [t, data, inboxWaiting, report, assistant, gaps, prefs.escalation]);
}

/* ────────── the article: lead, sections, "Da fare", the weekly e-mail ────────── */

/** "Sono arrivate 128 conversazioni, 24 in più rispetto alla settimana precedente." */
function arrived(t: T, report: PeriodReport): string {
  const m = report.current;
  const before = report.previous.conversations;
  const count = report.truncated
    ? interpolate(t("stats.conversationsAtLeast"), { count: formatNumber(m.conversations) })
    : plural(t, "stats.conversationsOne", "stats.conversationsMany", m.conversations);
  let tail = ".";
  if (!report.truncated && before > 0) {
    const diff = m.conversations - before;
    if (diff === 0) tail = interpolate(t("stats.deltaSame"), { prevSame: t(`stats.prevSame${report.days}`) });
    else tail = interpolate(t(diff > 0 ? "stats.standMore" : "stats.standLess"), { count: formatNumber(Math.abs(diff)), prev: t(`stats.prev${report.days}`) });
  }
  return `${interpolate(t(m.conversations === 1 && !report.truncated ? "stats.standArrivedOne" : "stats.standArrivedMany"), { conversations: count })}${tail}`;
}

const capital = (text: string) => `${text.charAt(0).toLocaleUpperCase()}${text.slice(1)}`;

/**
 * The sentences under the headline, in plain ink and without a bold word.
 * When the headline counts results, the conversations behind them; then how
 * many the assistant closed alone and how many came outside opening hours.
 * A period with nothing to say gets the "few data" line, or no lead.
 */
export function leadSentences(t: T, report: PeriodReport, assistant: string, hours: HoursSummary | null, quiet: boolean): string[] {
  const m = report.current;
  const parts: string[] = [];
  if (m.conversations > 0 && m.visits + contacts(m) > 0) parts.push(arrived(t, report));
  const clauses: string[] = [];
  const share = withoutYouShare(m);
  if (share !== null && m.conversations >= 5 && !report.truncated) {
    if (share >= 100) clauses.push(interpolate(t("stats.leadAllAlone"), { name: assistant }));
    else if (share <= 0) clauses.push(t("stats.leadAllTeam"));
    else clauses.push(interpolate(t("stats.leadAlone"), { name: assistant, pct: share }));
  }
  if (hours && hours.closedShare !== null && hours.closedShare > 0) {
    clauses.push(interpolate(t("stats.leadClosed"), { il: numberArticle(hours.closedShare), share: `${hours.closedShare}%` }));
  }
  if (clauses.length) parts.push(`${capital(clauses.join("; "))}.`);
  if (!parts.length && quiet) parts.push(t("stats.noInsights"));
  return parts;
}

/**
 * "Cosa ne è nato": what the conversations brought, the question asked most,
 * and what the numbers say that needs no action. One figure in bold.
 */
function Outcome({ t, report, first, notes }: { t: T; report: PeriodReport; first?: { text: string; topic: boolean }; notes: Insight[] }) {
  const m = report.current;
  const brought = [
    ...(m.visits > 0 ? [plural(t, "stats.bookedOne", "stats.bookedMany", m.visits)] : []),
    ...(contacts(m) > 0 ? [plural(t, "stats.contactsOne", "stats.contactsMany", contacts(m))] : []),
  ];
  if (!brought.length && !first && !notes.length) return null;
  return (
    <>
      <h2 id="ar-stats-outcome">{t("stats.chResults")}</h2>
      <p className="ar-stats-body">
        {brought.length > 0 && (
          <>
            <b>{capital(brought[0])}</b>
            {brought[1] && ` ${t("stats.and")} ${brought[1]}`}.{" "}
          </>
        )}
        {first && <>{interpolate(t(first.topic ? "stats.bodyTopTopic" : "stats.bodyTopQuestion"), { q: quoted(first.text) })} </>}
        {notes.map((note) => (
          <React.Fragment key={note.key}>{[note.title, note.text].filter(Boolean).join(" ")} </React.Fragment>
        ))}
      </p>
    </>
  );
}

const TODO_SHOWN = 4;

/** What to do about the period, most urgent first: each line with the action that fixes it. */
function Todo({ t, days, items }: { t: T; days: PeriodDays; items: Insight[] }) {
  if (!items.length) return null;
  return (
    <>
      <h2 id="ar-stats-todo">{t(`stats.todoTitle${days}`)}</h2>
      <ol className="ar-stats-todo" aria-labelledby="ar-stats-todo">
        {items.map((item, i) => (
          <li key={item.key}>
            <span className="ar-stats-todo-n" aria-hidden="true">{i + 1}</span>
            <div className="ar-stats-todo-body">
              <p className="ar-stats-todo-title">{item.title}</p>
              <p className="ar-stats-todo-text">{item.text}</p>
            </div>
            {item.action &&
              (item.action.to ? (
                <Button asChild size="sm" variant="secondary" className="ar-stats-act">
                  <NavLink to={item.action.to} params={item.action.params} intent={item.action.intent}>{item.action.label}</NavLink>
                </Button>
              ) : (
                <Button type="button" size="sm" variant="secondary" className="ar-stats-act" onClick={item.action.onClick}>
                  {item.action.label}
                </Button>
              ))}
          </li>
        ))}
      </ol>
    </>
  );
}

/** The article's last line: who gets this report by e-mail, with the switch and where the rest is set. */
function WeeklyEmail({ t }: { t: T }) {
  const { settings, updateSettings } = useApp();
  const navigate = useNavigate();
  const tenant = (settings.tenant_settings ?? {}) as Record<string, unknown>;
  const [saving, setSaving] = useState(false);
  const enabled = Boolean(tenant.weekly_report_enabled);
  const recipients = String(tenant.weekly_report_recipients ?? "").trim();
  const people = recipients ? recipients.split(/[\s,;]+/).filter(Boolean).length : 0;

  const change = async (on: boolean) => {
    // The API refuses to send without a recipient: collect one where the
    // rest of the report settings live instead of failing here.
    if (on && !recipients) {
      toast(t("stats.emailNeedsRecipient"));
      navigate("impostazioni/notifiche");
      return;
    }
    setSaving(true);
    try {
      const saved = await apiFetch<Record<string, unknown>>("/tenant-settings", {
        method: "POST",
        body: JSON.stringify({ weekly_report_enabled: on }),
      });
      updateSettings({ tenant_settings: saved && typeof saved === "object" ? { ...tenant, ...saved } : { ...tenant, weekly_report_enabled: on } });
      toast.success(t(on ? "stats.emailOn" : "stats.emailOff"));
    } catch {
      toast.error(t("stats.emailFailed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ar-stats-signoff">
      <label htmlFor="ar-stats-weekly">
        {enabled && people > 0
          ? people === 1 ? t("stats.emailSentOne") : interpolate(t("stats.emailSentMany"), { count: formatNumber(people) })
          : t("stats.emailToggle")}
      </label>
      <Toggle id="ar-stats-weekly" checked={enabled} disabled={saving} onCheckedChange={change} />
      <More link={{ label: t("stats.emailManage"), to: "impostazioni/notifiche" }} />
    </div>
  );
}

/* ────────── the rail: the period's figures in one panel ────────── */

function ConversationsFigure({ t, report, assistant, open }: { t: T; report: PeriodReport; assistant: string; open: OpeningGrid | null }) {
  const m = report.current;
  if (m.conversations <= 0 || !report.series.length) return null;
  const team = Math.min(m.handedOff, m.conversations);
  const alone = m.conversations - team;
  const results = contacts(m) + m.visits;
  const plus = report.truncated ? "+" : "";
  // The dots name the chart's two segments: without the server's split per day the chart has one colour.
  const split = chartRows(t, report, "conversations", assistant).segments.length > 1;
  const weekly = report.series.length > 31;
  return (
    <section className="ar-stats-fig is-wide" aria-labelledby="ar-stats-conversations" data-testid="stats-conversations">
      <FigHead
        id="ar-stats-conversations"
        title={t("badges.conversations")}
        caption={
          <ul className={cn("ar-stats-legend", !split && "is-plain")}>
            {alone > 0 && <li>{interpolate(t("stats.legendAlone"), { count: `${formatNumber(alone)}${plus}`, name: assistant })}</li>}
            {team > 0 && <li className="is-team">{interpolate(t(team === 1 ? "stats.legendTeamOne" : "stats.legendTeam"), { count: formatNumber(team) })}</li>}
            {results > 0 && <li className="is-plus">+{plural(t, "stats.resultsOne", "stats.resultsMany", results)}</li>}
          </ul>
        }
      />
      <ColumnsChart
        t={t}
        report={report}
        assistant={assistant}
        open={open}
        height={150}
        results
        label={`${t(weekly ? "stats.chartTitleWeekly" : "stats.chartTitle")}: ${formatNumber(m.conversations)} / ${formatNumber(results)}`}
      />
    </section>
  );
}

function resultRows(t: T, report: PeriodReport, bookings: boolean): LedgerRow[] {
  const m = report.current;
  return [
    // Bookings made in chat, not site visits: "Visite 0" on a site without
    // the booking tool read as broken visit tracking.
    ...(bookings || m.visits > 0 || report.previous.visits > 0 ? [{ key: "visits", label: t("stats.resultsVisits"), value: m.visits }] : []),
    { key: "leads", label: t("stats.resultsLeads"), value: m.leads },
    { key: "requests", label: t("stats.resultsRequests"), value: m.requests },
    { key: "feedback", label: t("stats.resultsFeedback"), value: m.feedbackCount },
  ];
}

function ResultsFigure({ t, rows, wide }: { t: T; rows: LedgerRow[]; wide: boolean }) {
  return (
    <section className={cn("ar-stats-fig", wide && "is-wide")} aria-labelledby="ar-stats-results" data-testid="stats-results">
      <FigHead id="ar-stats-results" title={t("stats.figResults")} link={{ label: t("stats.linkRequests"), to: "richieste/elenco" }} />
      <Ledger rows={rows} tone="sand" />
    </section>
  );
}

/**
 * When visitors write. With the opening hours of Dati attività the caption
 * gives the share that arrives outside them; without, the busiest hours.
 */
export function HoursFigure({ t, hours, open }: { t: T; hours: HoursGrid | null | undefined; open: OpeningGrid | null }) {
  if (!hours) return null;
  const summary = hoursSummary(hours, open);
  if (summary.total <= 0) return null;
  const between = summary.window ? { from: clock(summary.window.from), to: clock(summary.window.to) } : null;
  let caption: string | undefined;
  if (summary.closedShare === null) caption = between ? interpolate(t("stats.hoursCapBusiest"), between) : undefined;
  else if (summary.closedShare === 0) caption = t("stats.hoursCapOpen");
  else caption = interpolate(t("stats.hoursCapClosed"), { il: numberArticle(summary.closedShare), share: `${summary.closedShare}%` });
  return (
    <section className="ar-stats-fig is-wide" aria-labelledby="ar-stats-hours" data-testid="stats-hours">
      <FigHead id="ar-stats-hours" title={t("stats.chHours")} caption={caption} />
      <HeatMap t={t} hours={hours} open={open} count={(n) => plural(t, "stats.conversationsOne", "stats.conversationsMany", n)} />
    </section>
  );
}

/* ────────── under the report: the questions ────────── */

interface Topic { title: string; threadId: number; count: number; messages: number; latest: number }

/**
 * What people talked about: the period's conversation titles, the same
 * topic counted once with how many conversations it had, busiest first.
 * Sites without the answer cache have no "most asked" list: this stands in.
 */
function topicsOf(data: DashboardData, report: PeriodReport): Topic[] {
  const start = report.start.getTime();
  const end = report.end.getTime();
  const groups = new Map<string, Topic>();
  for (const th of visitorThreads(data)) {
    const at = timeOf(th.created_at);
    const title = (th.title || "").trim();
    if (at === null || at < start || at >= end || !title) continue;
    const key = title.toLocaleLowerCase();
    const g = groups.get(key);
    if (!g) groups.set(key, { title, threadId: th.id, count: 1, messages: toNumber(th.message_count), latest: at });
    else {
      g.count += 1;
      g.messages += toNumber(th.message_count);
      // Link the most recent conversation of the topic.
      if (at > g.latest) Object.assign(g, { latest: at, threadId: th.id });
    }
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || b.messages - a.messages).slice(0, 5);
}

const GAPS_SHOWN = 5;

interface Questions {
  asked: { question: string; count: number }[];
  topics: Topic[];
  /** The topics cover only this many conversations, the period's latest; null when all of them. */
  topicsOver: number | null;
  unanswered: GapList["groups"];
  limited: boolean;
}

/** The questions asked most (semantic-cache clusters); the conversation topics where the site has no answer cache. */
function questionsOf(top: TopQuestions | null | undefined, gaps: GapList | null | undefined, days: number, data: DashboardData, report: PeriodReport): Questions {
  const asked = top?.enabled ? top.items.slice(0, 5) : [];
  return {
    asked,
    topics: top?.enabled ? [] : topicsOf(data, report),
    topicsOver: partialThreadCount(data, report.start.getTime()),
    unanswered: gaps?.groups.slice(0, GAPS_SHOWN) ?? [],
    limited: Boolean(top?.enabled && asked.length && (top.days ?? days) < days),
  };
}

function QuestionsSection({ t, q, gaps, top, assistant }: { t: T; q: Questions; gaps: GapList | null | undefined; top: TopQuestions | null | undefined; assistant: string }) {
  if (!q.asked.length && !q.topics.length && !q.unanswered.length) return null;
  const more = gaps && gaps.questions > GAPS_SHOWN;
  return (
    <section className="ar-stats-questions" aria-labelledby="ar-stats-questions" data-testid="stats-questions">
      <FigHead
        as="h2"
        id="ar-stats-questions"
        title={t("stats.chQuestions")}
        link={more ? { label: interpolate(t("stats.gapsAll"), { count: formatNumber(gaps.questions) }), to: "assistente/faq" } : undefined}
      />
      <div className={cn("ar-stats-pair", (q.asked.length || q.topics.length ? 1 : 0) + (q.unanswered.length ? 1 : 0) === 1 && "is-single")}>
        {q.asked.length > 0 && (
          <div>
            <h3 className="ar-stats-cap">{t("stats.qTopCap")}</h3>
            <Ledger rows={q.asked.map((item) => ({ key: item.question, label: item.question, value: item.count, text: plural(t, "stats.timesCountOne", "stats.timesCount", item.count) }))} />
            {q.limited && <p className="ar-stats-fine">{interpolate(t("stats.topQuestionsHintLimited"), { days: String(top!.days) })}</p>}
          </div>
        )}
        {q.topics.length > 0 && (
          <div>
            <h3 className="ar-stats-cap">{t("stats.topicsTitle")}</h3>
            <ul className="ar-stats-rows">
              {q.topics.map((g) => (
                <li key={g.threadId}>
                  <NavLink to="inbox/persone" params={{ thread: String(g.threadId) }}>{g.title}</NavLink>
                  <b>
                    {g.count > 1
                      ? plural(t, "stats.conversationsOne", "stats.conversationsMany", g.count)
                      : plural(t, "stats.messagesCountOne", "stats.messagesCount", g.messages)}
                  </b>
                </li>
              ))}
            </ul>
            {q.topicsOver !== null && <p className="ar-stats-fine">{interpolate(t("stats.latestThreadsNote"), { count: formatNumber(q.topicsOver) })}</p>}
          </div>
        )}
        {q.unanswered.length > 0 && (
          <div>
            <h3 className="ar-stats-cap">{interpolate(t("stats.qGapCap"), { name: assistant })}</h3>
            <ul className="ar-stats-rows">
              {q.unanswered.map((g) => {
                const thread = g.conversation_ids[0];
                return (
                  <li key={g.key}>
                    <span>{g.question}</span>
                    <b>{plural(t, "stats.timesCountOne", "stats.timesCount", g.count)}</b>
                    <small>
                      {g.last_seen && formatShortDate(g.last_seen)}
                      {thread !== undefined && (
                        <>
                          {g.last_seen && " · "}
                          <NavLink to="inbox/persone" params={{ thread: String(thread) }}>{t("stats.openChat")}</NavLink>
                        </>
                      )}
                      {(g.last_seen || thread !== undefined) && " · "}
                      {gapFilteredOnly(g) ? (
                        <>
                          {t("assistant.gaps.filtered")}
                          <HelpTooltip text={capital(t("assistant.gaps.filteredHint"))} label={t("assistant.gaps.filtered")} />
                        </>
                      ) : (
                        <NavLink to="assistente/faq" intent="add-faq" params={{ q: g.question, gap: g.key }}>{t("stats.writeAnswer")}</NavLink>
                      )}
                    </small>
                  </li>
                );
              })}
            </ul>
            <Button asChild size="sm" variant="secondary" className="ar-stats-act">
              <NavLink to="assistente/faq">{t("stats.answerInFaq")}</NavLink>
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/* ────────── page ────────── */

function rangeLabel(report: PeriodReport | null): string {
  if (!report) return "";
  // The calendar days the charts show; a rolling 7x24h window would read as eight.
  const keys = report.series.map((p) => p.date);
  const first = keys[0] ?? toZonedDateKey(report.start.getTime() + DAY_MS);
  const last = keys[keys.length - 1] ?? toZonedDateKey(report.end.getTime() - 60_000);
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const from = formatDateKey(first, sameMonth ? { day: "numeric" } : { day: "numeric", month: "long" });
  const to = formatDateKey(last, { day: "numeric", month: "long" });
  return `${from} – ${to}`;
}

export function StatsPage() {
  const { t, settings, isAdmin, markFirstStep } = useApp();
  // Opening Statistiche is the first step "Leggi il resoconto della settimana" (Oggi).
  useEffect(() => markFirstStep?.("stats"), [markFirstStep]);
  const { data, loading, error, refresh } = useDashboard();
  const [view, setView] = useState<View>("report");
  const [days, setDays] = useState<PeriodDays>(7);
  const report = usePeriodReport(data, days);
  const tenant = (settings.tenant_settings ?? {}) as Record<string, unknown>;
  const assistant = String(tenant.chatbot_name || "").trim() || t("today.assistantFallback");
  const gaps = useKnowledgeGaps(days, 20);
  const top = useTopQuestions(days);
  const csat = useCsatStats(days);
  const team = useTeamParts(days);
  const cart = useCartStats(days);
  const insights = useInsights(t, data ?? {}, report ?? emptyReport(days), assistant, gaps, cart);
  // The booking tool is on (or was, and left bookings): only then is "visite" a number to show.
  const bookings = ((tenant.enabled_tools ?? {}) as Record<string, boolean>).appointment !== false;
  // The opening hours of Dati attività, when the site has them: closed days in the chart, closed hours in the heatmap.
  const open = useMemo(() => openingGrid(tenant.business_hours), [tenant.business_hours]);

  const toolbar = (
    <div className="ar-stats-bar-top">
      <Segmented<View>
        aria-label={t("stats.viewLabel")}
        value={view}
        onValueChange={setView}
        options={[
          { value: "report", label: t("stats.report") },
          { value: "data", label: t("stats.data") },
        ]}
      />
      <span className="ar-stats-sp" />
      <span className="ar-stats-range">{rangeLabel(report)}</span>
      <Segmented
        size="sm"
        aria-label={t("stats.periodLabel")}
        value={String(days) as "7" | "30" | "90"}
        onValueChange={(v) => setDays(Number(v) as PeriodDays)}
        options={[
          { value: "7", label: t("stats.period7") },
          { value: "30", label: t("stats.period30") },
          { value: "90", label: t("stats.period90") },
        ]}
      />
      {isAdmin && <ShareReportCard period={days} />}
    </div>
  );

  // The frame's default title would repeat "Statistiche": the report owns its head.
  const head = <PageHead title={t("nav.sections.statistiche")} className="sr-only" />;

  if (loading) {
    return (
      <div className="ar-stats">
        {head}
        {toolbar}
        <Bones name="stats" loading>{null}</Bones>
      </div>
    );
  }

  if (error || !data || !report) {
    return (
      <div className="ar-stats">
        {head}
        {toolbar}
        <Empty
          icon={AlertCircle}
          title={error ? t("toast.genericError") : t("messages.dashboardNotReady")}
          description={error || undefined}
          action={
            error ? (
              <Button type="button" variant="secondary" onClick={() => refresh(true)}>
                {t("buttons.retryConnection")}
              </Button>
            ) : undefined
          }
        />
      </div>
    );
  }

  // A site with no conversation yet has nothing to report: say what will be here and where the first one comes from.
  if (report.current.conversations === 0 && visitorThreads(data).length === 0) {
    return (
      <div className="ar-stats">
        {head}
        {toolbar}
        <Empty
          className="ar-stats-first"
          title={t("stats.first.title")}
          description={interpolate(t("stats.first.body"), { name: assistant })}
          action={<OpenSiteButton />}
        />
      </div>
    );
  }

  if (view === "data") {
    return (
      <div className="ar-stats is-data">
        {head}
        {toolbar}
        <StatsData data={data} days={days} report={report} assistant={assistant} open={open} bookings={bookings} />
      </div>
    );
  }

  // What to do goes in "Da fare"; what is only worth knowing is told in the article.
  const todo = insights.filter((item) => item.action).slice(0, TODO_SHOWN);
  const notes = ["after-hours", "contacts", "feedback", "cart"]
    .map((key) => insights.find((item) => item.key === key && !item.action))
    .filter((item): item is Insight => Boolean(item));
  const hours = report.hours ? hoursSummary(report.hours, open) : null;
  const lead = leadSentences(t, report, assistant, hours, insights.length === 0 && report.current.conversations < 5);
  const questions = questionsOf(top, gaps, days, data, report);
  const first = questions.asked[0]
    ? { text: questions.asked[0].question, topic: false }
    : questions.topics[0] ? { text: questions.topics[0].title, topic: true } : undefined;
  const results = resultRows(t, report, bookings);
  const hasResults = results.some((r) => r.value > 0);
  const hasCsat = hasSatisfaction(csat);
  const hasChart = report.current.conversations > 0 && report.series.length > 0;
  const hasHours = Boolean(hours && hours.total > 0);
  const rail = hasChart || hasResults || hasCsat || hasHours;
  const questionsSection = <QuestionsSection t={t} q={questions} gaps={gaps} top={top} assistant={assistant} />;
  const hasQuestions = questions.asked.length + questions.topics.length + questions.unanswered.length > 0;

  return (
    <div className="ar-stats">
      {head}
      {toolbar}
      <Bones name="stats" loading={false}>
        <div className={cn("ar-stats-let", !rail && "is-single")}>
          <article className="ar-stats-article" aria-labelledby="ar-stats-eyebrow">
            <p id="ar-stats-eyebrow" className="ark-eyebrow">{t(`stats.eyebrow${days}`)} · {rangeLabel(report)}</p>
            <Headline t={t} report={report} assistant={assistant} />
            {lead.length > 0 && <p className="ar-stats-lead">{lead.join(" ")}</p>}
            <Outcome t={t} report={report} first={first} notes={notes} />
            {team.summary && (
              <>
                <h2 id="ar-stats-team">{t("teamScale.report.title")}</h2>
                {team.summary}
              </>
            )}
            <Todo t={t} days={days} items={todo} />
            {report.truncated && (
              <p className="ar-stats-note">{interpolate(t("stats.lowerBoundNote"), { count: visitorThreads(data).length })}</p>
            )}
            {isAdmin && <WeeklyEmail t={t} />}
          </article>
          {rail && (
            <aside className="ar-stats-rail ark-on-fill" aria-label={t("stats.railLabel")}>
              <ConversationsFigure t={t} report={report} assistant={assistant} open={open} />
              {hasResults && <ResultsFigure t={t} rows={results} wide={!hasCsat} />}
              <SatisfactionFigure stats={csat} wide={!hasResults} />
              <HoursFigure t={t} hours={report.hours} open={open} />
            </aside>
          )}
        </div>
        {(hasQuestions || team.section) && (
          <div className={cn("ar-stats-under", !(hasQuestions && team.section) && "is-single")}>
            {questionsSection}
            {team.section}
          </div>
        )}
      </Bones>
    </div>
  );
}

function emptyReport(days: PeriodDays): PeriodReport {
  const zero = { conversations: 0, handedOff: 0, leads: 0, requests: 0, visits: 0, feedbackCount: 0, feedbackAverage: null };
  const now = Date.now();
  return { days, start: new Date(now - days * DAY_MS), end: new Date(now), current: zero, previous: zero, series: [], truncated: false, source: "derived" };
}
