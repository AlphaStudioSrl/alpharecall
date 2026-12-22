/**
 * Statistiche, the team's part (Business, administrators): a paragraph in the article (how fast
 * people answered and closed the period's cases, the targets missed) and, under the report, the
 * table person by person with the whole team as its last row. Every number says what it was
 * counted on; a period with no case has neither. Counted by the API from the cases' own log
 * (app/team_service.py report), no model call.
 */
import React, { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { useTeamAvailable, useTeamReport } from "@/admin/hooks/use-team";
import { formatSpan, reportIsEmpty, type ReportNumbers } from "./team-model";
import { FigHead } from "@/admin/components/dashboard/stats-parts";
import "./team.css";

type T = (key: string) => string;
const DAY_MS = 86_400_000;
const tf = (t: T, key: string, vars: Record<string, string | number>) => interpolate(t(key), vars);

function median(t: T, seconds: number | null): string {
  return seconds === null ? t("teamScale.report.noValue") : formatSpan(seconds, t);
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
          <small>{tf(t, numbers.resolution.count === 1 ? "teamScale.report.resolvedShortOne" : "teamScale.report.resolvedShort", { count: formatNumber(numbers.resolution.count) })}</small></span>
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

/** "A metà dei casi la prima risposta è arrivata entro 12 minuti e la soluzione entro 3 h 40." Medians only: no number, no sentence. */
function Summary({ t, numbers }: { t: T; numbers: ReportNumbers }) {
  const first = numbers.first_reply.median_seconds;
  const resolution = numbers.resolution.median_seconds;
  // One figure in bold a paragraph: the first reply, else the resolution.
  const span = (seconds: number, strong: boolean) => (strong ? <b>{formatSpan(seconds, t)}</b> : formatSpan(seconds, t));
  const judged = (["first_reply", "resolution"] as const).map((name) => numbers.targets?.[name]).filter(Boolean);
  const missed = judged.reduce((sum, item) => sum + item!.missed, 0);
  const of = judged.reduce((sum, item) => sum + item!.met + item!.missed, 0);
  const parts = (key: string, vars: Record<string, React.ReactNode>) =>
    t(key).split(/(\{\w+\})/g).map((part, i) => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      return <React.Fragment key={i}>{name && name in vars ? vars[name] : part}</React.Fragment>;
    });
  return (
    <p className="ar-stats-body" data-testid="team-report-summary">
      {first !== null && resolution !== null
        ? parts("teamScale.report.medians", { first: span(first, true), resolution: span(resolution, false) })
        : first !== null
          ? parts("teamScale.report.medianFirst", { first: span(first, true) })
          : resolution !== null
            ? parts("teamScale.report.medianResolution", { resolution: span(resolution, true) })
            : tf(t, "teamScale.report.basis", { n: formatNumber(numbers.opened) })}
      {missed > 0 && ` ${tf(t, missed === 1 ? "teamScale.report.missedOne" : "teamScale.report.missed", { missed: formatNumber(missed), of: formatNumber(of) })}`}
    </p>
  );
}

export interface TeamParts {
  /** The article's paragraph, or null when there is nothing to say. */
  summary: React.ReactNode;
  /** The section under the report: the table person by person. */
  section: React.ReactNode;
}

/**
 * The team's two parts of the Statistiche report. Asked only for an administrator on a plan
 * with the team feature; anyone else, and a period with no case, gets neither part.
 */
export function useTeamParts(days: number): TeamParts {
  const { t, isAdmin } = useApp();
  const available = useTeamAvailable();
  const enabled = isAdmin && available;
  // The period ends at the minute the page opened: a new Date each render would ask again forever.
  const [from, to] = useMemo(() => {
    const end = new Date(Math.floor(Date.now() / 60_000) * 60_000);
    return [new Date(end.getTime() - days * DAY_MS), end];
  }, [days]);
  const { report, status, reload } = useTeamReport(from, to, enabled);
  const none = { summary: null, section: null };
  if (!enabled || status === "plan" || (report && report.available === false)) return none;
  // Nothing to show yet, or a period with no case.
  if (status === "loading" && !report) return none;
  if (status === "failed" || !report) {
    return {
      summary: null,
      section: (
        <section className="ar-team-report" aria-labelledby="ar-team-report-title" data-testid="team-report" data-status={status}>
          <FigHead as="h2" id="ar-team-report-title" title={t("teamScale.report.perPerson")} />
          <p className="ar-stats-fine" role="alert">
            {t("teamScale.report.failed")}{" "}
            <Button variant="ghost" size="sm" onClick={() => void reload()}>{t("teamScale.retry")}</Button>
          </p>
        </section>
      ),
    };
  }
  if (reportIsEmpty(report)) return none;
  const unclaimed = report.total.unclaimed;
  const pending = (["first_reply", "resolution"] as const).reduce((sum, name) => sum + (report.total.targets?.[name]?.pending ?? 0), 0);
  // What is in sight is a state of the period; how the numbers are counted is behind the "?".
  const notes = [
    unclaimed.of > 0 && unclaimed.count > 0
      ? tf(t, unclaimed.count === 1 ? "teamScale.report.unclaimedOne" : "teamScale.report.unclaimedMany", { count: formatNumber(unclaimed.count), of: formatNumber(unclaimed.of) })
      : "",
    pending > 0 ? tf(t, pending === 1 ? "teamScale.report.pendingOne" : "teamScale.report.pendingMany", { count: formatNumber(pending) }) : "",
    !report.targets_set ? t("teamScale.report.noTargets") : "",
    report.truncated ? t("teamScale.report.truncated") : "",
  ].filter(Boolean);
  return {
    summary: <Summary t={t} numbers={report.total} />,
    section: (
      <section className="ar-team-report" aria-labelledby="ar-team-report-title" data-testid="team-report" data-status={status}>
        <FigHead
          as="h2"
          id="ar-team-report-title"
          title={t("teamScale.report.perPerson")}
          link={{ label: t("teamScale.report.linkCases"), to: "inbox/persone" }}
          help={`${t("teamScale.report.medianNote")} ${t(`teamScale.report.hours.${report.hours_mode}`)} ${t("teamScale.report.memberNote")}`}
        />
        <div className="ar-team-table-wrap ar-stats-scroll">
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
            <tfoot>
              <tr data-testid="team-report-total">
                <th scope="row">{t("teamScale.report.whole")}</th>
                <MemberCells t={t} numbers={report.total} />
              </tr>
            </tfoot>
          </table>
        </div>
        {notes.length > 0 && <p className="ar-stats-fine">{notes.join(" ")}</p>}
      </section>
    ),
  };
}
