import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber, formatRelativeTime } from "@/admin/lib/format";
import { useNavigate } from "@/admin/lib/nav-context";
import { Row } from "@/admin/components/shared/kit";
import { PlanLock } from "@/admin/components/shared/plan-lock";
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
 * On a plan without FAQs that page is only a lock: the plan is said here, beside the count, instead of a button to it.
 */
export function UnansweredLink({ days = 30 }: { days?: number }) {
  const { t, licenseTier } = useApp();
  const canWriteFaq = licenseTier === "business" || licenseTier === "enterprise";
  const navigate = useNavigate();
  const { gaps, more, available } = useKnowledgeGaps(days);
  const open = available ? gaps.filter((gap) => !filteredOnly(gap)).length : 0;
  if (!open) return null;
  const one = open === 1 && !more;
  const n = more ? `${formatNumber(open)}+` : formatNumber(open);
  if (!canWriteFaq) {
    return (
      <PlanLock
        plan="business"
        text={interpolate(t(one ? "planLock.unansweredOne" : "planLock.unanswered"), { n })}
        testId="unanswered-plan-lock"
      />
    );
  }
  return (
    <div className="ark-rows ark-on-fill">
      <Row
        label={interpolate(t(one ? "assistant.gaps.countOne" : "assistant.gaps.count"), { n })}
        help={t("assistant.gaps.countHelp")}
      >
        <Button variant="secondary" size="sm" onClick={() => navigate("assistente/faq")}>
          {t("assistant.gaps.answerInFaq")}
        </Button>
      </Row>
    </div>
  );
}
