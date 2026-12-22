/**
 * Statistiche > Dati: the period as a data sheet. One chart with a switch
 * for what it measures, the period's figures as a table, three lists
 * (conversation states, tools, site content) and the latest conversations.
 * A part with nothing in it is left out.
 */
import { useCallback, useMemo, useState } from "react";
import { ScrollRow } from "@/admin/components/shared/scroll-row";
import { useApp } from "@/admin/app-context";
import { formatNumber, toNumber } from "@/admin/lib/format";
import { formatDateTime, getLocale } from "@/admin/lib/datetime";
import { interpolate } from "@/admin/lib/i18n";
import { NavLink } from "@/admin/lib/nav-context";
import { toolLabel } from "@/admin/lib/tool-labels";
import { Segmented } from "@/admin/components/shared/kit";
import { cn } from "@/admin/lib/utils";
import { ingestionFinished, ingestionPages, ingestionStarted, type DashboardData, type IngestionItem } from "@/admin/hooks/use-dashboard";
import { analyticsRows, partialThreadCount, timeOf, visitorThreads, type OpeningGrid, type PeriodDays, type PeriodMetrics, type PeriodReport } from "./metrics";
import { ColumnsChart, chartMetrics, chartRows, type ChartMetric } from "./stats-chart";
import { FigHead, Ledger, type LedgerRow } from "./stats-parts";
import { RecentConversations } from "./recent-conversations";

type T = (key: string) => string;

interface NumberRow {
  key: string;
  label: string;
  value: string;
  /** The third cell: the change on the period before, a share, or what the value is out of. */
  note?: string;
  up?: boolean;
}

/** "+119" / "-12" on the period before; nothing when that period has nothing to compare with. */
function change(now: number, before: number, comparable: boolean): Pick<NumberRow, "note" | "up"> {
  if (!comparable) return {};
  const diff = now - before;
  if (diff === 0) return { note: "=" };
  return { note: `${diff > 0 ? "+" : "−"}${formatNumber(Math.abs(diff))}`, up: diff > 0 };
}

/** The period's figures, one row each. Exported for tests. */
export function periodNumbers(t: T, report: PeriodReport, assistant: string, bookings: boolean): NumberRow[] {
  const m = report.current;
  const p = report.previous;
  // A period before with no conversation is a site that was not live yet; a cut list has no period before.
  const comparable = !report.truncated && p.conversations > 0;
  const team = Math.min(m.handedOff, m.conversations);
  const share = (count: number) => (m.conversations > 0 ? `${Math.round((count / m.conversations) * 100)}%` : undefined);
  const result = (key: string, label: string, pick: (metrics: PeriodMetrics) => number): NumberRow => ({
    key, label, value: formatNumber(pick(m)), ...change(pick(m), pick(p), comparable),
  });
  const tools = report.series.length && report.series.every((s) => s.tools !== undefined) ? report.series.reduce((sum, s) => sum + (s.tools ?? 0), 0) : null;
  return [
    { key: "conversations", label: t("badges.conversations"), value: `${formatNumber(m.conversations)}${report.truncated ? "+" : ""}`, ...change(m.conversations, p.conversations, comparable) },
    ...(m.conversations > 0 && !report.truncated
      ? [
          { key: "alone", label: interpolate(t("stats.tipAlone"), { name: assistant }), value: formatNumber(m.conversations - team), note: share(m.conversations - team) },
          { key: "team", label: t("stats.metricTeam"), value: formatNumber(team), note: share(team) },
        ]
      : []),
    ...(bookings || m.visits > 0 || p.visits > 0 ? [result("visits", t("stats.resultsVisits"), (x) => x.visits)] : []),
    result("leads", t("stats.resultsLeads"), (x) => x.leads),
    result("requests", t("stats.resultsRequests"), (x) => x.requests),
    ...(m.feedbackCount > 0
      ? [{
          key: "feedback", label: t("stats.resultsFeedback"), value: formatNumber(m.feedbackCount),
          note: m.feedbackAverage !== null
            ? `${m.feedbackAverage.toLocaleString(getLocale(), { maximumFractionDigits: 1 })} ${t("stats.csatOutOf")}`
            : undefined,
        }]
      : []),
    ...(tools !== null ? [{ key: "tools", label: t("stats.toolsTitle"), value: formatNumber(tools) }] : []),
  ];
}

/** The newest sync of the list, whatever order the payload has. */
function lastSync(runs: IngestionItem[]): IngestionItem | null {
  let latest: IngestionItem | null = null;
  let at = -Infinity;
  for (const run of runs) {
    const started = timeOf(ingestionStarted(run)) ?? -Infinity;
    if (!latest || started > at) [latest, at] = [run, started];
  }
  return latest;
}

/** "Ultima sincronizzazione 12 dic 2026, 09:12: riuscita, 42 pagine lette." */
export function syncLine(t: T, runs: IngestionItem[]): string | null {
  const run = lastSync(runs);
  if (!run) return null;
  const when = formatDateTime(ingestionFinished(run) ?? ingestionStarted(run));
  if (!when) return null;
  const status = String(run.status || "").toLowerCase();
  if (status === "completed") {
    const pages = ingestionPages(run);
    return interpolate(t(pages === 1 ? "stats.syncOkOne" : pages > 0 ? "stats.syncOk" : "stats.syncOkPlain"), { when, pages: formatNumber(pages) });
  }
  if (status === "failed" || status === "error") return interpolate(t("stats.syncFailed"), { when });
  return interpolate(t("stats.syncRunning"), { when });
}

function Usage({ t, data }: { t: T; data: DashboardData }) {
  const quota = data.quota ?? {};
  const used = toNumber(quota.monthly_used ?? quota.messages_used);
  const limit = toNumber(quota.monthly_allowance ?? quota.messages_limit);
  if (limit <= 0) return null;
  const percent = Math.round((used / limit) * 100);
  return (
    <tr data-testid="stats-usage">
      <th scope="row">
        <NavLink to="impostazioni/piano" className="ar-stats-more">{t("stats.usageRow")}</NavLink>
        <span
          className={cn("ar-stats-use", percent >= 100 ? "is-over" : percent >= 80 && "is-near")}
          role="meter"
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          aria-label={percent > 100 ? t("stats.overLimit") : `${percent}%`}
        >
          <i style={{ width: `${Math.min(100, percent)}%` }} />
        </span>
      </th>
      <td>{formatNumber(used)}</td>
      <td>{interpolate(t("stats.usageOf"), { limit: formatNumber(limit) })}</td>
    </tr>
  );
}

export function StatsData({
  data, days, report, assistant, open, bookings,
}: {
  data: DashboardData; days: PeriodDays; report: PeriodReport; assistant: string; open: OpeningGrid | null; bookings: boolean;
}) {
  const { t } = useApp();
  const metrics = useMemo(() => chartMetrics(report), [report]);
  const [picked, setPicked] = useState<ChartMetric>("conversations");
  // A measure the new period's data does not carry falls back to conversations.
  const metric = metrics.includes(picked) ? picked : "conversations";
  const metricLabel: Record<ChartMetric, string> = {
    conversations: t("badges.conversations"),
    results: t("stats.metricResults"),
    team: t("stats.metricTeam"),
    tools: t("stats.toolsTitle"),
  };
  const hasSeries = report.series.some((s) => s.conversations > 0 || s.conversions > 0 || (s.tools ?? 0) > 0);

  // What the chart's two colours stand for; one colour is named by the switch.
  const segments = useMemo(() => chartRows(t, report, metric, assistant).segments, [t, report, metric, assistant]);

  const threads = visitorThreads(data);
  const legacy = Array.isArray(data.conversations) ? data.conversations : [];
  const statusLabel = useCallback((key: string) => {
    const k = `stats.status_${key}`;
    const label = t(k);
    return label === k ? key : label;
  }, [t]);

  // Active in the period, like the report's count: a thread opened earlier
  // that talked this week belongs to this week.
  const periodStart = report.start.getTime();
  const states = useMemo(() => {
    const counts = new Map<string, number>();
    for (const th of threads) {
      if ((timeOf(th.last_message_at ?? th.created_at) ?? 0) < periodStart) continue;
      // Both mean the team has it, and both read "Passate al team": one row.
      const status = String(th.status || "open");
      const key = status === "escalated" ? "handoff" : status;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1]).map(([key, value]): LedgerRow => ({ key, label: statusLabel(key), value }));
  }, [threads, periodStart, statusLabel]);

  const statesOver = partialThreadCount(data, periodStart);

  // By the owner's name for the tool: reading and changing a booking are the booking tool.
  const analytics = analyticsRows(data);
  const tools = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of analytics) {
      if (!entry.tool_name) continue;
      const name = toolLabel(t, entry.tool_name);
      counts.set(name, (counts.get(name) ?? 0) + toNumber(entry.count ?? entry.tool_calls ?? 1));
    }
    return [...counts]
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([key, value]): LedgerRow => ({ key, label: key, value, text: value === 1 ? t("stats.timesCountOne") : interpolate(t("stats.timesCount"), { count: formatNumber(value) }) }));
  }, [analytics, t]);

  const counts = data.content_counts ?? {};
  const content: LedgerRow[] = [
    { key: "pages", label: t("badges.pages"), value: Math.max(0, toNumber(counts.pages)) },
    { key: "posts", label: t("badges.posts"), value: Math.max(0, toNumber(counts.posts)) },
  ].filter((row) => row.value > 0);
  const sync = syncLine(t, Array.isArray(data.ingestions) ? data.ingestions : []);

  const numbers = periodNumbers(t, report, assistant, bookings);
  const lists = [states.length > 0, tools.length > 0, content.length > 0 || Boolean(sync)].filter(Boolean).length;
  const total = data.chat_threads?.total ?? threads.length;
  const hasRecent = threads.length > 0 || legacy.length > 0;

  return (
    <div className="ar-stats-data" data-testid="stats-data">
      <div className="ar-stats-dati">
        <section aria-labelledby="ar-stats-trend" className="ar-stats-trend">
          <div className="ar-stats-trend-head">
            <h2 id="ar-stats-trend">{t("stats.trendTitle")}</h2>
            {metrics.length > 1 && (
              <ScrollRow className="ar-stats-metrics"><Segmented<ChartMetric>
                size="sm"
                aria-label={t("stats.metricLabel")}
                value={metric}
                onValueChange={setPicked}
                options={metrics.map((value) => ({ value, label: metricLabel[value] }))}
              /></ScrollRow>
            )}
          </div>
          {hasSeries ? (
            <>
              <ColumnsChart
                t={t}
                report={report}
                assistant={assistant}
                open={open}
                metric={metric}
                height={300}
                label={`${metricLabel[metric]}, ${t(`stats.period${days}`)}`}
              />
              {segments.length > 1 && (
                <ul className="ar-stats-legend" style={{ marginTop: 12 }} data-testid="stats-trend-legend">
                  {segments.map((s) => <li key={s.key} className={s.tone === "team" ? "is-team" : undefined}>{s.label}</li>)}
                </ul>
              )}
            </>
          ) : (
            <p className="ar-stats-quiet">{t("stats.headNothing")}</p>
          )}
        </section>
        <aside className="ar-stats-nums ark-on-fill" aria-labelledby="ar-stats-nums">
          <h3 id="ar-stats-nums">{t("stats.numbersTitle")}</h3>
          <table>
            <thead className="sr-only">
              <tr>
                <th scope="col">{t("stats.numbersWhat")}</th>
                <th scope="col">{t("stats.numbersValue")}</th>
                <th scope="col">{t("stats.numbersNote")}</th>
              </tr>
            </thead>
            <tbody>
              {numbers.map((row) => (
                <tr key={row.key} data-testid={`stats-number-${row.key}`}>
                  <th scope="row">{row.label}</th>
                  <td>{row.value}</td>
                  <td className={row.up ? "is-up" : undefined}>{row.note}</td>
                </tr>
              ))}
              <Usage t={t} data={data} />
            </tbody>
          </table>
        </aside>
      </div>

      {lists > 0 && (
        <div className="ar-stats-lists" style={{ ["--lists" as string]: lists }}>
          {states.length > 0 && (
            <section aria-labelledby="ar-stats-states" data-testid="stats-states">
              <FigHead as="h2" id="ar-stats-states" title={t("stats.statusTitle")} link={{ label: t("nav.sections.inbox"), to: "inbox/persone" }} />
              <Ledger rows={states} />
              {statesOver !== null && <p className="ar-stats-fine">{interpolate(t("stats.latestThreadsNote"), { count: formatNumber(statesOver) })}</p>}
            </section>
          )}
          {tools.length > 0 && (
            <section aria-labelledby="ar-stats-tools" data-testid="stats-tools">
              <FigHead as="h2" id="ar-stats-tools" title={t("stats.toolsLatestTitle")} help={t("stats.toolsHint")} />
              <Ledger rows={tools} />
            </section>
          )}
          {(content.length > 0 || sync) && (
            <section aria-labelledby="ar-stats-content" data-testid="stats-content">
              <FigHead as="h2" id="ar-stats-content" title={t("stats.contentTitle")} link={{ label: t("nav.sections.assistente"), to: "assistente/contenuti" }} />
              <Ledger rows={content} tone="sand" />
              {sync && <p className="ar-stats-fine">{sync}</p>}
            </section>
          )}
        </div>
      )}

      {hasRecent && (
        <section className="ar-stats-latest" aria-labelledby="ar-stats-latest">
          <FigHead
            as="h2"
            id="ar-stats-latest"
            title={t("stats.recentTitle")}
            link={{ label: total > 6 ? interpolate(t("stats.gapsAll"), { count: formatNumber(total) }) : t("stats.recentAll"), to: "inbox/persone" }}
          />
          <RecentConversations conversations={legacy} threads={threads} />
        </section>
      )}
    </div>
  );
}
