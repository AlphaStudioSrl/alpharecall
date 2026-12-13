import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApp } from "@/admin/app-context";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber, formatRelativeTime } from "@/admin/lib/format";
import { cn } from "@/admin/lib/utils";
import {
  BulkBar,
  BulkButton,
  HeaderCheck,
  RowCheck,
  SelectAllBanner,
  selectedText,
  useBulkSelection,
} from "@/admin/components/shared/bulk-select";
import { useNavigate } from "@/admin/lib/nav-context";
import { IconButton, Tag } from "@/admin/components/shared/kit";
import { Button } from "@/components/ui/button";
import { EyeOff, HelpCircle, MessageSquare, X } from "@/components/icons";
import { filteredOnly, gapDate, useKnowledgeGaps, wasFiltered, type KnowledgeGap } from "./use-knowledge-gaps";

const PREVIEW = 4;

/** "chiesto 5 volte · ultima 2g fa" */
export function gapMeta(t: (key: string) => string, gap: KnowledgeGap): string {
  const asked = gap.count === 1 ? t("assistant.gaps.askedOnce") : interpolate(t("assistant.gaps.asked"), { n: gap.count });
  const meta = `${asked} · ${interpolate(t("assistant.gaps.last"), { when: formatRelativeTime(gapDate(gap.last_seen)) })}`;
  return wasFiltered(gap) ? `${meta} · ${t("assistant.gaps.filteredHint")}` : meta;
}

/**
 * Contenuti: questions visitors asked that the assistant could not answer
 * from its content, most asked first. "Scrivi risposta" opens a new FAQ with
 * the question filled in; the FAQ page marks the gap resolved once saved.
 */
export function UnansweredQuestions({ days = 30, canWrite = true }: { days?: number; canWrite?: boolean }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const { gaps, loading, available, setStatus, setStatusMany } = useKnowledgeGaps(days);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? gaps : gaps.slice(0, PREVIEW);

  /* ----- Bulk "Ignora" (shared/bulk-select.tsx, style a) ----- */
  // The list holds every open question it read (up to 50); "all N" is those,
  // shown or folded under "Vedi tutte".
  const shownKeys = useMemo(() => shown.map((g) => g.key), [shown]);
  const selection = useBulkSelection(shownKeys, gaps.length, `${days}`);
  const [bulkBusy, setBulkBusy] = useState(false);
  const bulkDismiss = async () => {
    const picked = selection.allMatching ? gaps : gaps.filter((g) => selection.isSelected(g.key));
    if (!picked.length) return;
    setBulkBusy(true);
    try {
      const failed = await setStatusMany(picked, "dismissed");
      const done = picked.filter((g) => !failed.includes(g));
      if (failed.length) {
        toast.error(interpolate(t(done.length ? "bulk.partial" : "bulk.noneDone"), {
          failed: formatNumber(failed.length), total: formatNumber(picked.length), done: formatNumber(done.length),
        }));
        selection.selectOnly(new Set(failed.map((g) => g.key)));
      } else {
        selection.clear();
      }
      if (done.length) {
        toast(interpolate(t(done.length === 1 ? "bulk.gaps.dismissedOne" : "bulk.gaps.dismissed"), { n: formatNumber(done.length) }), {
          action: {
            label: t("assistant.faq.undo"),
            onClick: () => void setStatusMany(done, "open").then((back) => { if (back.length) toast.error(t("assistant.gaps.failed")); }, () => toast.error(t("assistant.gaps.failed"))),
          },
        });
      }
    } catch {
      toast.error(t("assistant.gaps.failed"));
    } finally {
      setBulkBusy(false);
    }
  };

  if (!available || loading) return null;

  const dismiss = async (gap: KnowledgeGap) => {
    try {
      await setStatus(gap, "dismissed");
      toast(t("assistant.gaps.dismissed"), {
        action: { label: t("assistant.faq.undo"), onClick: () => void setStatus(gap, "open").catch(() => toast.error(t("assistant.gaps.failed"))) },
      });
    } catch {
      toast.error(t("assistant.gaps.failed"));
    }
  };

  return (
    <section className="as-section" aria-labelledby="as-gaps-title">
      <div className="as-section-head">
        <h2 id="as-gaps-title" className="as-section-title">{t("assistant.gaps.title")}</h2>
        {gaps.length > 0 && <Tag tone="violet">{gaps.length}</Tag>}
        <span className="as-spacer" />
        {!canWrite && gaps.length > 0 && (
          <Button variant="secondary" size="sm" onClick={() => navigate("impostazioni/piano")}>
            {t("assistant.gaps.unlock")}
          </Button>
        )}
      </div>
      {!canWrite && gaps.length > 0 && <p className="px-1 text-xs text-ink-3">{t("assistant.gaps.lockedHint")}</p>}
      {gaps.length === 0 ? (
        <p className="as-gaps-empty">{interpolate(t("assistant.gaps.empty"), { days })}</p>
      ) : (
        <>
        <SelectAllBanner
          selection={selection}
          loadedText={interpolate(t("bulk.gaps.loaded"), { n: formatNumber(selection.loadedCount) })}
          allText={interpolate(t("bulk.gaps.all"), { n: formatNumber(selection.total) })}
          selectAllLabel={interpolate(t("bulk.gaps.selectAllN"), { n: formatNumber(selection.total) })}
          clearLabel={t("bulk.clear")}
        />
        <div className="ar-bulk-listhead as-gaps-head">
          <HeaderCheck selection={selection} label={t("bulk.gaps.selectAllLoaded")} />
          <span>{selection.count > 0 ? selectedText(t, "bulk.gaps", selection.count) : t("bulk.gaps.selectHint")}</span>
        </div>
        <ul className="ark-rows ark-on-fill as-gaps" aria-labelledby="as-gaps-title">
          {shown.map((gap, i) => (
            <li key={gap.key} className={cn("as-gap ar-bulk-row", selection.isSelected(gap.key) && "ar-bulk-on")}>
              <RowCheck
                checked={selection.isSelected(gap.key)}
                onToggle={() => selection.toggle(gap.key)}
                label={interpolate(t("bulk.selectRow"), { name: gap.question })}
              />
              <HelpCircle className="as-gap-icon" aria-hidden="true" />
              <span className="as-gap-text">
                <b>
                  {gap.question}
                  {wasFiltered(gap) && <Tag tone="warn" className="ml-2 align-middle">{t("assistant.gaps.filtered")}</Tag>}
                </b>
                <small>{gapMeta(t, gap)}</small>
              </span>
              <span className="as-gap-actions">
                {gap.conversation_ids.length > 0 && (
                  <IconButton
                    icon={MessageSquare}
                    size="sm"
                    label={t("assistant.gaps.openConversation")}
                    onClick={() => navigate("inbox/conversazioni", { params: { thread: String(gap.conversation_ids[0]) } })}
                  />
                )}
                {/* Answers are FAQ entries: on plans without them the FAQ page is locked. */}
                {canWrite && !filteredOnly(gap) && (
                  <Button
                    size="sm"
                    variant={i === 0 ? "default" : "secondary"}
                    className="as-btn-sm"
                    onClick={() => navigate("assistente/faq", { intent: "add-faq", params: { q: gap.question, gap: gap.key } })}
                  >
                    {t("assistant.gaps.write")}
                  </Button>
                )}
                <IconButton icon={X} size="sm" label={`${t("assistant.gaps.dismiss")}: ${gap.question}`} onClick={() => void dismiss(gap)} />
              </span>
            </li>
          ))}
        </ul>
        {/* The count in the title is every open question: the rest is one tap away, right under the last row. */}
        {gaps.length > PREVIEW && (
          <Button variant="ghost" size="sm" className="as-gaps-more" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
            {showAll ? t("assistant.faq.showFewer") : interpolate(t("assistant.gaps.showRest"), { n: gaps.length - PREVIEW })}
          </Button>
        )}
        </>
      )}
      <BulkBar
        visible={selection.count > 0}
        busy={bulkBusy}
        countText={selectedText(t, "bulk.gaps", selection.count)}
        onClear={selection.clear}
        clearLabel={t("bulk.clear")}
        actions={<BulkButton disabled={bulkBusy} onClick={() => void bulkDismiss()} icon={<EyeOff aria-hidden="true" />} label={t("bulk.gaps.dismiss")} />}
      />
    </section>
  );
}
