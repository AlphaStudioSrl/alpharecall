/**
 * Statistiche, the team's part (Business, administrators): how fast people answered and
 * closed the period's cases, how many came back, how many nobody took, and how many met the
 * targets. Every number says what it was counted on; a period with no case shows no number.
 * Counted by the API from the cases' own log (app/team_service.py report), no model call.
 */
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { useTeamAvailable, useTeamReport } from "@/admin/hooks/use-team";
import { formatSpan, reportIsEmpty, type ReportNumbers, type TargetName } from "./team-model";
import "./team.css";

type T = (key: string) => string;
const DAY_MS = 86_400_000;
const tf = (t: T, key: string, vars: Record<string, string | number>) => interpolate(t(key), vars);

function percent(count: number, of: number): string {
  return of > 0 ? `${Math.round((count / of) * 100)}%` : "";
}

function median(t: T, seconds: number | null): string {
  return seconds === null ? t("teamScale.report.noValue") : formatSpan(seconds, t);
}

function targetLine(t: T, name: TargetName, numbers: ReportNumbers): string | null {
  const target = numbers.targets?.[name];
  if (!target || target.of === 0) return null;
  const judged = target.met + target.missed;
  const base = judged > 0
    ? tf(t, "teamScale.report.targetMet", { met: formatNumber(target.met), of: formatNumber(judged), percent: percent(target.met, judged) })
    : t("teamScale.report.targetNone");
  return target.pending > 0 ? `${base} ${tf(t, "teamScale.report.targetPending", { n: formatNumber(target.pending) })}` : base;
}

function Numbers({ t, numbers }: { t: T; numbers: ReportNumbers }) {
  const items = [
    {
      key: "first", label: t("teamScale.report.firstReply"), value: median(t, numbers.first_reply.median_seconds),
      basis: tf(t, "teamScale.report.firstReplyBasis", { count: formatNumber(numbers.first_reply.count), of: formatNumber(numbers.first_reply.of) }),
      extra: targetLine(t, "first_reply", numbers),
    },
    {
      key: "resolution", label: t("teamScale.report.resolution"), value: median(t, numbers.resolution.median_seconds),
      basis: tf(t, "teamScale.report.resolutionBasis", { count: formatNumber(numbers.resolution.count) }),
      extra: targetLine(t, "resolution", numbers),
    },
    {
      key: "reopened", label: t("teamScale.report.reopened"),
      value: numbers.reopened.of > 0 ? percent(numbers.reopened.count, numbers.reopened.of) : t("teamScale.report.noValue"),
      basis: tf(t, "teamScale.report.reopenedBasis", { count: formatNumber(numbers.reopened.count), of: formatNumber(numbers.reopened.of) }),
      extra: null,
    },
    {
      key: "unclaimed", label: t("teamScale.report.unclaimed"),
      value: numbers.unclaimed.of > 0 ? formatNumber(numbers.unclaimed.count) : t("teamScale.report.noValue"),
      basis: tf(t, "teamScale.report.unclaimedBasis", { count: formatNumber(numbers.unclaimed.count), of: formatNumber(numbers.unclaimed.of) }),
      extra: null,
    },
  ];
  return (
    <dl className="ar-team-numbers" data-testid="team-report-numbers">
      {items.map((item) => (
        <div key={item.key} className="ar-team-number" data-testid={`team-report-${item.key}`}>
          <dt>{item.label}</dt>
          <dd className="ar-team-value">{item.value}</dd>
          <dd className="ar-team-basis">{item.basis}</dd>
          {item.extra && <dd className="ar-team-basis">{item.extra}</dd>}
        </div>
      ))}
    </dl>
  );
}

function MemberCells({ t, numbers }: { t: T; numbers: ReportNumbers }) {
  const targets = (["first_reply", "resolution"] as const).map((name) => numbers.targets?.[name]).filter((item) => item && item.met + item.missed > 0);
  const met = targets.reduce((sum, item) => sum + item!.met, 0);
  const judged = targets.reduce((sum, item) => sum + item!.met + item!.missed, 0);
  return (
    <>
      <td data-label={t("teamScale.report.colCases")}><span>{formatNumber(numbers.opened)}</span></td>
      <td data-label={t("teamScale.report.firstReply")}>
        <span>{median(t, numbers.first_reply.median_seconds)}
          <small>{tf(t, "teamScale.report.ofShort", { count: formatNumber(numbers.first_reply.count), of: formatNumber(numbers.first_reply.of) })}</small></span>
      </td>
      <td data-label={t("teamScale.report.resolution")}>
        <span>{median(t, numbers.resolution.median_seconds)}
          <small>{tf(t, "teamScale.report.resolvedShort", { count: formatNumber(numbers.resolution.count) })}</small></span>
      </td>
      <td data-label={t("teamScale.report.reopened")}>
        <span>{numbers.reopened.of > 0
          ? tf(t, "teamScale.report.ofShort", { count: formatNumber(numbers.reopened.count), of: formatNumber(numbers.reopened.of) })
          : t("teamScale.report.noValue")}</span>
      </td>
      <td data-label={t("teamScale.report.colTargets")}>
        <span>{judged > 0 ? tf(t, "teamScale.report.ofShort", { count: formatNumber(met), of: formatNumber(judged) }) : t("teamScale.report.noValue")}</span>
      </td>
    </>
  );
}

export function TeamReport({ days }: { days: number }) {
  const { t, isAdmin } = useApp();
  const available = useTeamAvailable();
  if (!isAdmin || !available) return null;
  return <TeamReportBox t={t} days={days} />;
}

function TeamReportBox({ t, days }: { t: T; days: number }) {
  // The period ends at the minute the page opened: a new Date each render would ask again forever.
  const [from, to] = useMemo(() => {
    const end = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    return [new Date(end.getTime() - days * DAY_MS), end];
  }, [days]);
  const { report, status, reload } = useTeamReport(from, to);
  if (status === "plan" || (report && report.available === false)) return null;
  const empty = reportIsEmpty(report);
  return (
    <section className="ar-stats-box ar-team-report" aria-labelledby="ar-team-report-title" data-testid="team-report" data-status={status}>
      <div className="ar-stats-box-head">
        <h3 id="ar-team-report-title">{t("teamScale.report.title")}</h3>
      </div>
      {status === "loading" && !report ? (
        <p className="ar-stats-quiet" role="status">{t("messages.loading")}</p>
      ) : status === "failed" || !report ? (
        <p className="ar-stats-quiet" role="alert">
          {t("teamScale.report.failed")}{" "}
          <Button variant="ghost" size="sm" onClick={() => void reload()}>{t("teamScale.retry")}</Button>
        </p>
      ) : empty ? (
        <p className="ar-stats-quiet" data-testid="team-report-empty">{t("teamScale.report.empty")}</p>
      ) : (
        <>
          <p className="ar-stats-hint">
            {tf(t, "teamScale.report.basis", { n: formatNumber(report.total.opened) })}{" "}
            {t(`teamScale.report.hours.${report.hours_mode}`)}
            {!report.targets_set ? ` ${t("teamScale.report.noTargets")}` : ""}
            {report.truncated ? ` ${t("teamScale.report.truncated")}` : ""}
          </p>
          <Numbers t={t} numbers={report.total} />
          {(report.members.length > 0 || report.unassigned) && (
            <div className="ar-team-table-wrap">
              <table className="ar-team-table" data-testid="team-report-members">
                <caption className="sr-only">{t("teamScale.report.perMember")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t("teamScale.report.colPerson")}</th>
                    <th scope="col">{t("teamScale.report.colCases")}</th>
                    <th scope="col">{t("teamScale.report.firstReply")}</th>
                    <th scope="col">{t("teamScale.report.resolution")}</th>
                    <th scope="col">{t("teamScale.report.reopened")}</th>
                    <th scope="col">{t("teamScale.report.colTargets")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.members.map((member) => (
                    <tr key={member.wp_user_id}>
                      <th scope="row">{member.name}</th>
                      <MemberCells t={t} numbers={member} />
                    </tr>
                  ))}
                  {report.unassigned && (
                    <tr>
                      <th scope="row">{t("teamScale.report.nobody")}</th>
                      <MemberCells t={t} numbers={report.unassigned} />
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          <p className="ar-stats-hint">{t("teamScale.report.memberNote")}</p>
        </>
      )}
    </section>
  );
}
