/**
 * Pieces shared by the two views of Statistiche (Report and Dati): a section
 * heading with its link, the list whose rows sit on a bar as long as their
 * value, and the weekday-by-hour grid with its tooltip.
 */
import { HelpTooltip } from "@/admin/components/shared/help-tooltip";
import React, { useEffect, useRef, useState } from "react";
import { ChevronRight } from "@/components/icons";
import { NavLink, type NavTarget } from "@/admin/lib/nav-context";
import { formatNumber } from "@/admin/lib/format";
import { formatDateKey } from "@/admin/lib/datetime";
import { cn } from "@/admin/lib/utils";
import { heatColumns, type HoursGrid, type OpeningGrid } from "./metrics";
import { StatsTip } from "./stats-chart";

type T = (key: string) => string;

export interface MoreTarget {
  label: string;
  to: NavTarget;
  params?: Record<string, string>;
}

/** "Richieste ›": where the rest of a figure lives. */
export function More({ link }: { link: MoreTarget }) {
  return (
    <NavLink to={link.to} params={link.params} className="ar-stats-more">
      {link.label}
      <ChevronRight aria-hidden="true" />
    </NavLink>
  );
}

/** A heading with what it says in one grey line beside it and, at the end of the row, its link. */
export function FigHead({
  as: Tag = "h3", id, title, caption, link, help, className,
}: {
  as?: "h2" | "h3"; id?: string; title: string; caption?: React.ReactNode; link?: MoreTarget;
  /** How the figure is counted: behind the "?", never a sentence in the layout. */
  help?: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("ar-stats-fighead", Tag === "h2" && "is-section", className)}>
      <Tag id={id}>{title}</Tag>
      {help && <HelpTooltip text={help} label={title} />}
      {caption && <div className="ar-stats-figcap">{caption}</div>}
      {link && <More link={link} />}
    </div>
  );
}

export interface LedgerRow {
  key: string;
  label: React.ReactNode;
  value: number;
  /** What is written at the end of the row when it is not the bare number ("23 volte"). */
  text?: string;
}

/** Rows on a bar as long as their value: the longest is the list's whole width. */
export function Ledger({ rows, tone = "accent", className, label }: { rows: LedgerRow[]; tone?: "accent" | "sand"; className?: string; label?: string }) {
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <ul className={cn("ar-stats-ledger", tone === "sand" && "is-sand", className)} aria-label={label}>
      {rows.map((r) => (
        // --f, the bar as a fraction of the label's width (stats.css): it ends where the count's column starts.
        <li key={r.key} style={{ ["--w" as string]: `${(Math.max(0, r.value) / max) * 100}%`, ["--f" as string]: String(Math.max(0, r.value) / max) }}>
          <span>{r.label}</span>
          <b>{r.text ?? formatNumber(r.value)}</b>
        </li>
      ))}
    </ul>
  );
}

/** A weekday's name in the admin's language (0 = Monday). 12 October 2026 is a Monday. */
export const weekdayName = (day: number, form: "short" | "long") => formatDateKey(`2026-10-${12 + day}`, { weekday: form });
export const clock = (hour: number) => `${hour}:00`;

/** `pinned`: shown by a tap or the arrow keys, so it stays on its cell; otherwise it follows the mouse. */
interface Hover { day: number; hour: number; x: number; y: number; pinned?: boolean }

/** What each arrow key moves the tooltip by: days, hours. */
const HEAT_KEYS: Record<string, [number, number] | undefined> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };

/**
 * When visitors write: weekday by hour. With the opening hours of Dati
 * attività the cells take two colours (inside them, outside them); without,
 * one. The tooltip follows the pointer and says what a cell counts; a tap or
 * the arrow keys keep it on a cell, and a screen reader gets the counts as a list.
 */
export function HeatMap({ t, hours, open, count }: { t: T; hours: HoursGrid; open: OpeningGrid | null; count: (n: number) => string }) {
  const [hover, setHover] = useState<Hover | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const { from, to } = heatColumns(hours);
  const columns = Array.from({ length: to - from }, (_, i) => from + i);
  const max = Math.max(1, ...hours.flat());
  const closedAt = (d: number, h: number) => (open ? !open[d][h] : false);
  const pin = (day: number, hour: number) => {
    const cell = grid.current?.querySelectorAll("i")[day * columns.length + hour - from];
    if (!cell) return;
    const box = cell.getBoundingClientRect();
    setHover({ day, hour, x: box.left + box.width / 2, y: box.top + box.height / 2, pinned: true });
  };
  const point = (e: React.PointerEvent, day: number, hour: number) => {
    if (e.pointerType === "touch") pin(day, hour);
    else setHover({ day, hour, x: e.clientX, y: e.clientY });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return setHover(null);
    const step = HEAT_KEYS[e.key];
    if (!step) return;
    e.preventDefault();
    const at = hover ?? { day: 0, hour: from };
    pin(Math.min(6, Math.max(0, at.day + step[0])), Math.min(to - 1, Math.max(from, at.hour + step[1])));
  };
  // A pinned tooltip stays on its cell while the page scrolls and goes with a tap elsewhere.
  useEffect(() => {
    if (!hover?.pinned) return;
    const follow = () => pin(hover.day, hover.hour);
    const away = (e: PointerEvent) => {
      if (!grid.current?.contains(e.target as Node)) setHover(null);
    };
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    document.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
      document.removeEventListener("pointerdown", away);
    };
  });
  // Kept inside the window: a cell near the right edge shows its tooltip on the left.
  const flip = hover !== null && typeof window !== "undefined" && hover.x > window.innerWidth - 220;
  return (
    <>
      <div className="ar-stats-scroll">
        <div
          ref={grid}
          className="ar-stats-heat"
          role="img"
          aria-label={t("stats.hoursLabel")}
          style={{ ["--cols" as string]: columns.length }}
          tabIndex={0}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) pin(0, from); }}
          onBlur={() => setHover(null)}
          onKeyDown={onKeyDown}
          // A finger leaves as it lifts: what it tapped stays. A drag that scrolls the page is no tap.
          onPointerLeave={(e) => { if (e.pointerType !== "touch") setHover(null); }}
          onPointerCancel={() => setHover(null)}
        >
          <span />
          {columns.map((h) => (
            <span key={h} className="is-hour">{h % 2 ? h : ""}</span>
          ))}
          {hours.map((day, d) => (
            <React.Fragment key={d}>
              <span>{weekdayName(d, "short")}</span>
              {columns.map((h) => (
                <i
                  key={h}
                  className={closedAt(d, h) ? "is-closed" : undefined}
                  data-count={day[h]}
                  style={{ ["--v" as string]: `${Math.round((day[h] / max) * 88)}%` }}
                  onPointerEnter={(e) => point(e, d, h)}
                  onPointerMove={(e) => point(e, d, h)}
                />
              ))}
            </React.Fragment>
          ))}
        </div>
      </div>
      <ul className="sr-only">
        {hours.map((day, d) => day.some((n) => n > 0) && (
          <li key={d}>
            {`${weekdayName(d, "long")}: ${day
              .flatMap((n, h) => (n > 0 ? [`${clock(h)}, ${count(n)}${closedAt(d, h) ? `, ${t("stats.legendClosed")}` : ""}`] : []))
              .join("; ")}`}
          </li>
        ))}
      </ul>
      {open && (
        <ul className="ar-stats-legend">
          <li>{t("stats.legendOpen")}</li>
          <li className="is-sand">{t("stats.legendClosed")}</li>
        </ul>
      )}
      {hover && (
        <div
          className="ar-stats-tip-at"
          style={{ left: hover.x, top: hover.y, transform: `translate(${flip ? "calc(-100% - 14px)" : "14px"}, 14px)` }}
        >
          <StatsTip
            title={`${weekdayName(hover.day, "long")}, ${clock(hover.hour)}`}
            lines={[count(hours[hover.day][hover.hour]), ...(open ? [t(closedAt(hover.day, hover.hour) ? "stats.legendClosed" : "stats.legendOpen")] : [])]}
          />
        </div>
      )}
    </>
  );
}
