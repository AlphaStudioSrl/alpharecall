/**
 * "Primi passi" on Oggi: what a new owner does after the setup. Rows tick
 * from the real action (first-steps-model.ts says which and when); each has
 * one button and its "why" behind the "?". The rows come in three groups, each
 * opened and closed on its own from its header (owner 2026-12-12); at first
 * the one with something to do is open.
 */
import { useState } from "react";
import { Check, ChevronDown } from "@/components/icons";
import { useApp } from "@/admin/app-context";
import { Button } from "@/components/ui/button";
import { HelpTooltip } from "@/admin/components/shared/help-tooltip";
import { getConfig } from "@/admin/lib/config";
import { interpolate } from "@/admin/lib/i18n";
import { NavLink } from "@/admin/lib/nav-context";
import { cn } from "@/lib/utils";
import { firstGroups, openGroup, type FirstGroupKey, type FirstRow, type FirstRowKey } from "./first-steps-model";

/** Where each row's button goes; "site" opens the site itself, "configured" and "reply" have none. */
const TARGETS: Partial<Record<FirstRowKey, { to: string; intent?: string }>> = {
  read: { to: "assistente/contenuti", intent: "sync" },
  business: { to: "assistente/dati" },
  prova: { to: "assistente/prova" },
  widget: { to: "widget/widget" },
  notifications: { to: "impostazioni/team" },
  requests: { to: "richieste/elenco" },
  stats: { to: "statistiche/statistiche" },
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
  const groups = firstGroups(rows);
  // Open at first: the first group with something to do. After that the headers decide, each on its own.
  const [opened, setOpened] = useState<ReadonlySet<FirstGroupKey>>(() => {
    const first = openGroup(groups) ?? groups[0]?.key;
    return new Set(first ? [first] : []);
  });
  const toggle = (key: FirstGroupKey) => setOpened((now) => {
    const next = new Set(now);
    if (!next.delete(key)) next.add(key);
    return next;
  });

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
      <div className="ar-first-groups" role="group" aria-label={text("listLabel")}>
        {groups.map((group) => {
          const isOpen = opened.has(group.key);
          return (
            <div key={group.key} className={cn("ar-first-group", isOpen && "is-open", group.complete && "is-complete")}>
              <h3 className="ar-first-group-head">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`ar-first-${group.key}`}
                  onClick={() => toggle(group.key)}
                >
                  <span className="ar-first-tick" aria-hidden="true">{group.complete && <Check />}</span>
                  <b>{t(`firstSteps.groups.${group.key}`)}</b>
                  <span className="ar-first-group-count">
                    {interpolate(t("firstSteps.progress"), { done: group.done, total: group.total })}
                  </span>
                  <ChevronDown className="ar-first-chevron" aria-hidden="true" />
                </button>
              </h3>
              {/* Always in the page so the height can animate; closed, nothing in it can be reached. */}
              <div className="ar-first-panel" aria-hidden={!isOpen} inert={!isOpen}>
          <ul id={`ar-first-${group.key}`} className="ar-first-list" aria-label={t(`firstSteps.groups.${group.key}`)}>
              {group.rows.map((row) => {
                const todo = (row.key === "read" || row.key === "configured") && !row.done;
                const title = text(todo ? `${row.key}.todoTitle` : `${row.key}.title`);
                // One line under a title only on the group's next step, or where it
                // says what is set (the alerts' address); the why is behind "?".
                const next = group.rows.find((r) => !r.done)?.key === row.key;
                const showsSetting = row.key === "notifications" && Boolean(email);
                const detail = !next && !showsSetting
                  ? null
                  : todo
                    ? text(`${row.key}.todoDetail`)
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
                      {detail && <small>{detail}</small>}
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
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
