/**
 * "Primi passi" on Oggi: what a new owner does after the setup. Rows tick
 * from the real action (first-steps-model.ts says which and when); each has
 * one button and its "why" behind the "?". Replaces the section tours.
 */
import { Check } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { Button } from "@/components/ui/button";
import { HelpTooltip } from "@/admin/components/shared/help-tooltip";
import { getConfig } from "@/admin/lib/config";
import { interpolate } from "@/admin/lib/i18n";
import { NavLink } from "@/admin/lib/nav-context";
import { cn } from "@/lib/utils";
import type { FirstRow, FirstRowKey } from "./first-steps-model";

/** Where each row's button goes; "site" opens the site itself, "configured" and "reply" have none. */
const TARGETS: Partial<Record<FirstRowKey, { to: string; intent?: string }>> = {
  read: { to: "assistente/contenuti", intent: "sync" },
  prova: { to: "assistente/prova" },
  notifications: { to: "impostazioni/notifiche" },
};

export function FirstSteps({ rows, assistant, email, placement = "before" }: {
  rows: FirstRow[];
  assistant: string;
  /** Where handoffs are sent now, "" when no address is set. */
  email: string;
  /** Above the to-do list, under it (someone is waiting), or with no list beside it. */
  placement?: "before" | "after" | "alone";
}) {
  const { t, markFirstStep, setFirstStepsHidden } = useApp();
  const siteUrl = getConfig().siteUrl;
  const done = rows.filter((row) => row.done).length;
  const text = (key: string) => interpolate(t(`firstSteps.${key}`), { name: assistant, email });

  return (
    <section className={cn("ar-first", `is-${placement}`)} aria-labelledby="ar-first-title">
      <div className="ar-first-head">
        <h2 id="ar-first-title" className="ark-section-title">{t("firstSteps.title")}</h2>
        <span className="ar-first-meter" aria-hidden="true">
          {rows.map((row, i) => <i key={row.key} className={i < done ? "is-on" : undefined} />)}
        </span>
        <span className="ar-first-count">
          {interpolate(t("firstSteps.progress"), { done, total: rows.length })}
        </span>
        <button type="button" className="ar-first-hide" onClick={() => setFirstStepsHidden(true)}>
          {t("firstSteps.hide")}
        </button>
      </div>
      <ul className="ar-first-list" aria-label={text("listLabel")}>
        {rows.map((row) => {
          const todo = row.key === "read" && !row.done;
          const title = text(todo ? "read.todoTitle" : `${row.key}.title`);
          const detail = todo
            ? text("read.todoDetail")
            : row.key === "notifications" && !email
              ? text("notifications.detailNone")
              : text(`${row.key}.detail`);
          const target = TARGETS[row.key];
          return (
            <li key={row.key} className={cn("ar-first-row", row.done && "is-done", row.waiting && "is-waiting")}>
              <span className="ar-first-tick" aria-hidden="true">{row.done && <Check />}</span>
              <div className="ar-first-text">
                <span className="ar-first-title">
                  <b>{title}</b>
                  <span className="sr-only">{row.done ? t("firstSteps.doneLabel") : t("firstSteps.todoLabel")}</span>
                  <HelpTooltip text={text(`${row.key}.help`)} label={title} />
                </span>
                <small>{detail}</small>
              </div>
              {!row.done && target && (
                <Button asChild size="sm" variant="secondary" className="ar-first-act">
                  <NavLink to={target.to} intent={target.intent}>{text(`${row.key}.action`)}</NavLink>
                </Button>
              )}
              {!row.done && row.key === "site" && siteUrl && (
                <Button asChild size="sm" variant="secondary" className="ar-first-act">
                  {/* Opening the site is the step: it is ticked as the tab opens. */}
                  <a href={siteUrl} target="_blank" rel="noopener noreferrer" onClick={() => markFirstStep("site")}>
                    {text("site.action")}
                  </a>
                </Button>
              )}
              {row.waiting && <span className="ar-first-wait">{t("firstSteps.waiting")}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
