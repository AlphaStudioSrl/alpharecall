/**
 * Statistiche: what customers answered to the satisfaction question in the period (inbox tools,
 * every paid plan). The average always comes with its denominator: answers out of questions asked.
 */
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { useCsatStats } from "@/admin/hooks/use-inbox-tools";
import { answeredShare, averageLabel } from "@/admin/components/conversations/inbox-tools-model";
import "./stats.css";

export function SatisfactionBox({ days }: { days: number }) {
  const { t, lang } = useApp();
  const stats = useCsatStats(days);
  // Nothing on the free trial, and nothing for a site that switched the question off and has no answers to show.
  if (!stats?.available || (!stats.enabled && stats.asked === 0)) return null;
  const max = Math.max(1, ...Object.values(stats.scores));
  return (
    <section className="ar-stats-box ar-stats-csat" aria-labelledby="ar-stats-csat" data-testid="stats-csat">
      <div className="ar-stats-box-head">
        <h3 id="ar-stats-csat">{t("stats.csatTitle")}</h3>
      </div>
      {stats.asked === 0 ? (
        <p className="ar-stats-quiet">{t("stats.csatNone")}</p>
      ) : (
        <div className="ar-stats-csat-body">
          <div className="ar-stats-csat-figure">
            {stats.average !== null ? (
              <p className="ar-stats-csat-average">
                <b>{averageLabel(stats.average, lang)}</b>
                <span>{t("stats.csatOutOf")}</span>
              </p>
            ) : (
              <p className="ar-stats-quiet">{t("stats.csatNoAnswers")}</p>
            )}
            <p className="ar-stats-csat-count">
              {interpolate(t(stats.asked === 1 ? "stats.csatCountOne" : "stats.csatCount"), {
                answered: formatNumber(stats.answered), asked: formatNumber(stats.asked), share: answeredShare(stats),
              })}
            </p>
          </div>
          {stats.answered > 0 && (
            <ul className="ar-stats-breakdown" aria-label={t("stats.csatScores")}>
              {[5, 4, 3, 2, 1].map((score) => {
                const count = stats.scores[String(score)] ?? 0;
                return (
                  <li key={score}>
                    <span>{interpolate(t("stats.csatScore"), { score })}</span>
                    <b>{formatNumber(count)}</b>
                    <i aria-hidden="true"><i style={{ width: `${(count / max) * 100}%` }} /></i>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
