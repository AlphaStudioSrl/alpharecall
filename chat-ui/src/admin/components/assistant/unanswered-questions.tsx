import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber, formatRelativeTime } from "@/admin/lib/format";
import { useNavigate } from "@/admin/lib/nav-context";
import { Row } from "@/admin/components/shared/kit";
import { Button } from "@/components/ui/button";
import { filteredOnly, gapDate, useKnowledgeGaps, wasFiltered, type KnowledgeGap } from "./use-knowledge-gaps";

/** "chiesto 5 volte · ultima 2g fa" */
export function gapMeta(t: (key: string) => string, gap: KnowledgeGap): string {
  const asked = gap.count === 1 ? t("assistant.gaps.askedOnce") : interpolate(t("assistant.gaps.asked"), { n: gap.count });
  const meta = `${asked} · ${interpolate(t("assistant.gaps.last"), { when: formatRelativeTime(gapDate(gap.last_seen)) })}`;
  return wasFiltered(gap) ? `${meta} · ${t("assistant.gaps.filteredHint")}` : meta;
}

/**
 * Contenuti (owner's pick 14, 2026-12-13): the questions are answered in Domande frequenti, so here only how many
 * wait and the way there. Questions the safety filter refused every time are not counted: an FAQ would not answer them.
 */
export function UnansweredLink({ days = 30 }: { days?: number }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const { gaps, available } = useKnowledgeGaps(days);
  const open = available ? gaps.filter((gap) => !filteredOnly(gap)).length : 0;
  if (!open) return null;
  return (
    <div className="ark-rows ark-on-fill">
      <Row
        label={open === 1 ? t("assistant.gaps.countOne") : interpolate(t("assistant.gaps.count"), { n: formatNumber(open) })}
        help={t("assistant.gaps.countHelp")}
      >
        <Button variant="secondary" size="sm" onClick={() => navigate("assistente/faq")}>
          {t("assistant.gaps.answerInFaq")}
        </Button>
      </Row>
    </div>
  );
}
