/**
 * Statistiche > Soddisfazione: what customers answered to the satisfaction question in the period
 * (inbox tools, every paid plan), a figure of the report's rail. The average always comes with its
 * denominator: answers out of questions asked. No figure on the free trial or while no question
 * was asked in the period.
 */
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { answeredShare, averageLabel, type CsatStats } from "@/admin/components/conversations/inbox-tools-model";
import { cn } from "@/admin/lib/utils";
import { FigHead } from "./stats-parts";

/** The figure exists: the plan has the question and it was asked in the period. */
export function hasSatisfaction(stats: CsatStats | null): stats is CsatStats {
  return Boolean(stats?.available && stats.asked > 0);
}

export function SatisfactionFigure({ stats, wide }: { stats: CsatStats | null; wide?: boolean }) {
  const { t, lang } = useApp();
  if (!hasSatisfaction(stats)) return null;
  const max = Math.max(1, ...Object.values(stats.scores));
  const countKey = stats.answered === 1
    ? (stats.asked === 1 ? "stats.csatCountOneAnswerOne" : "stats.csatCountAnswerOne")
    : (stats.asked === 1 ? "stats.csatCountOne" : "stats.csatCount");
  return (
    <section className={cn("ar-stats-fig ar-stats-csat", wide && "is-wide")} data-testid="stats-csat" aria-labelledby="ar-stats-csat">
      <FigHead id="ar-stats-csat" title={t("stats.chSatisfaction")} help={t("stats.csatHelp")} />
      <p className="ar-stats-csat-top">
        {stats.average !== null ? (
          <>
            <b>{averageLabel(stats.average, lang)}</b>
            <span>{t("stats.csatOutOf")}</span>
          </>
        ) : (
          <span>{t("stats.csatNoAnswers")} </span>
        )}
        <span>
          {interpolate(t(countKey), {
            answered: formatNumber(stats.answered), asked: formatNumber(stats.asked), share: answeredShare(stats),
          })}
        </span>
      </p>
      {stats.answered > 0 && (
        <ul className="ar-stats-dist" aria-label={t("stats.csatScores")}>
          {[5, 4, 3, 2, 1].map((score) => {
            const count = stats.scores[String(score)] ?? 0;
            return (
              <li key={score} className={score < 3 ? "is-low" : undefined}>
                <span>
                  <span className="sr-only">{interpolate(t("stats.csatScore"), { score })}</span>
                  <span aria-hidden="true">{score}</span>
                </span>
                <i aria-hidden="true"><i style={{ width: `${(count / max) * 100}%` }} /></i>
                <b>
                  {formatNumber(count)}
                  <span className="sr-only"> {t(count === 1 ? "stats.csatVote" : "stats.csatVotes")}</span>
                </b>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
