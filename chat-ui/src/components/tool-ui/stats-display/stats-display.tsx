"use client";
import { cn } from "./_adapter";
import "../shared/tool-cards.css";
import type {
  StatsDisplayProps,
  StatItem,
  StatFormat,
  StatDiff,
} from "./schema";
import * as React from "react";
import { widgetCopy } from "@/lib/widget-copy";
import { cardCopy } from "@/lib/card-copy";
import { formatDelta, formatMoney, formatNumber, formatPercent, widgetLocale } from "@/lib/number-format";
import { NumberTicker } from "@/lib/card-motion";
import { ChartColumn } from "lucide-react";
import { CardHead } from "@/components/generative-ui/card-head";
import { moveRadioFocus } from "@/components/generative-ui/radio-keys";

/** The stats a card can show: the model writes them, and one with no label or no value would print "undefined". */
export function drawableStats(stats: unknown): StatItem[] {
  if (!Array.isArray(stats)) return [];
  return stats.filter((stat) => typeof stat?.label === "string" && !!stat.label.trim()
    && (typeof stat.value === "string" ? !!stat.value.trim() : Number.isFinite(stat.value)));
}

/** The value written the site's way ("1.450 €", "12,5%", "2,5 Mln"), and how it is spoken when that differs. */
function formatStat(value: string | number, format: StatFormat | undefined, locale?: string): { text: string; spoken?: string } {
  if (typeof value === "string") return { text: value };
  if (!Number.isFinite(value)) return { text: String(value) };
  switch (format?.kind) {
    case undefined:
    case "number": {
      const decimals = format?.kind === "number" ? format.decimals : undefined;
      if (format?.kind === "number" && format.compact && Math.abs(value) >= 10_000) {
        const text = new Intl.NumberFormat(locale, { maximumFractionDigits: decimals ?? 1, notation: "compact" }).format(value);
        return { text, spoken: formatNumber(value, { locale, maxDecimals: decimals ?? 2 }) };
      }
      return {
        text: decimals === undefined
          ? formatNumber(value, { locale, maxDecimals: 2 })
          : formatNumber(value, { locale, minDecimals: decimals, maxDecimals: decimals }),
      };
    }
    case "currency":
      return { text: formatMoney(value, format.currency, { locale, maxDecimals: format.decimals ?? 2 }) };
    case "percent": {
      const numeric = (format.basis ?? "fraction") === "fraction" ? value * 100 : value;
      const number = formatNumber(numeric, { locale, maxDecimals: format.decimals ?? 1 });
      return { text: `${number}%`, spoken: widgetCopy().percent(number) };
    }
    case "text":
    default:
      return { text: String(value) };
  }
}

/** A text value up to this long stays on one line ("6,5 anni", "lun-ven 9-18"); a longer one wraps. */
const ONE_LINE_CHARS = 16;

function StatValue({ value, format, locale }: { value: string | number; format?: StatFormat; locale?: string }) {
  const { text, spoken } = formatStat(value, format, locale);
  return (
    <span className="ar-stat-value" aria-label={spoken}>
      {typeof value === "string" && text.length > ONE_LINE_CHARS ? text : <NumberTicker value={text} />}
    </span>
  );
}

interface DeltaValueProps {
  diff: StatDiff;
  locale?: string;
}

function DeltaValue({ diff, locale }: DeltaValueProps) {
  const { value, decimals = 1, upIsPositive = true, label } = diff;

  const isPositive = value > 0;
  const isNegative = value < 0;
  const isGood = upIsPositive ? isPositive : isNegative;
  const isBad = upIsPositive ? isNegative : isPositive;

  return (
    <span className="ar-stat-delta" data-tone={isGood ? "good" : isBad ? "bad" : "flat"}>
      {!upIsPositive && <span aria-hidden="true">{isGood ? "↓" : "↑"}</span>}
      {formatDelta(value, { locale, maxDecimals: decimals })}
      {label && <span className="ar-stat-delta-label">{label}</span>}
    </span>
  );
}

/** The per-period figures: the stats with a series of the same length as the first one. */
function periodsOf(stats: StatItem[], periods?: string[]) {
  const lead = stats.find((stat) => (stat.sparkline?.data?.length ?? 0) >= 2);
  if (!lead?.sparkline) return null;
  const n = lead.sparkline.data.length;
  const names = (lead.sparkline.labels?.length === n ? lead.sparkline.labels : periods?.length === n ? periods : null) || null;
  return { lead, n, names };
}

const MONTH_NAME = /^(?:gen(?:naio)?|feb(?:braio)?|mar(?:zo)?|apr(?:ile)?|mag(?:gio)?|giu(?:gno)?|lug(?:lio)?|ago(?:sto)?|set(?:tembre)?|ott(?:obre)?|nov(?:embre)?|dic(?:embre)?|january|jan|february|march|april|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|october|oct|november|december|dec)\b/i;
/** What fits under the bars at 10px: characters of the widest label times the periods. */
const STRIP_CHARS = 36;

/**
 * The short label under each bar: the initial for months, else what tells the periods apart ("2024", "Q1", the
 * number of "Settimana 3", "Lun"). None when no short form does: the bar's name is read out and shown when picked.
 */
function stripLabels(names: string[]): string[] | null {
  const trimmed = names.map((name) => name.trim());
  if (trimmed.every((name) => MONTH_NAME.test(name))) return trimmed.map((name) => name.slice(0, 1).toUpperCase());
  const numbers = trimmed.map((name) => name.match(/\d+/g) ?? []);
  const candidates = [
    trimmed.every((name) => name.length <= 4) ? trimmed : [],
    numbers.map((found) => found[0] ?? ""),
    numbers.map((found) => found[found.length - 1] ?? ""),
    trimmed.map((name) => name.slice(0, 3)),
  ];
  return candidates.find((labels) => labels.length === names.length && labels.every(Boolean)
    && new Set(labels).size === labels.length
    && Math.max(...labels.map((label) => label.length)) * labels.length <= STRIP_CHARS) ?? null;
}

/**
 * Stats as picker C, "Mese per mese": when the figures come with a series per
 * period, a strip of the periods (bars of the first series) chooses one, and
 * the rows below show every figure of that period; "Tutto il periodo" goes
 * back to the totals. Without series it is the rows alone.
 */
export function StatsDisplay({
  id,
  title,
  description,
  stats: given,
  periods,
  className,
  locale: localeProp,
}: StatsDisplayProps) {
  // The site's language, like every other card: never the visitor's browser.
  const locale = localeProp ?? widgetLocale();
  const copy = cardCopy();
  const stats = drawableStats(given);
  const strip = periodsOf(stats, periods);
  const [index, setIndex] = React.useState(-1);
  if (!stats.length) return null;
  const at = strip && index >= 0 && index < strip.n ? index : -1;
  const labels = strip?.names ? stripLabels(strip.names) : null;
  const nameOf = (i: number) => strip?.names?.[i] || copy.statsPeriodOf(i + 1, strip?.n ?? 0);
  const leadData = strip?.lead.sparkline?.data ?? [];
  const max = Math.max(1, ...leadData.map((v) => Math.abs(v)));
  const total = leadData.reduce((sum, v) => sum + v, 0);
  const shown = at < 0 ? stats : stats.filter((stat) => stat.sparkline?.data?.length === strip!.n);
  const headingId = `${id}-period`;

  return (
    <section
      data-slot="stats-display"
      data-tool-ui-id={id}
      className={cn("ar-card ar-stats-card ar-stats-c ar-m-card", className)}
      aria-label={title || undefined}
    >
      {strip ? (
        <>
          <div className="ar-stats-top">
            <div className="ar-card-heading">
              {title || description ? <p className="ar-card-sub">{[title, description].filter(Boolean).join(" · ")}</p> : null}
              <h3 id={headingId} className="ar-card-title"><span className="ar-m-fade" key={at}>{at < 0 ? copy.statsAll : nameOf(at)}</span></h3>
            </div>
            {at >= 0 ? (
              <button type="button" className="ar-text-btn" onClick={() => setIndex(-1)}>{copy.statsAll}</button>
            ) : null}
          </div>
          <div className="ar-stats-strip" role="radiogroup" aria-label={copy.statsPeriod} data-all={at < 0 ? "true" : "false"}
            onKeyDown={(event) => moveRadioFocus(event, (el) => setIndex(Number(el.dataset.index)))}>
            {leadData.map((v, i) => (
              <button key={i} type="button" role="radio" aria-checked={i === at} aria-label={nameOf(i)} data-index={i}
                tabIndex={i === (at < 0 ? 0 : at) ? 0 : -1} style={{ "--i": i } as React.CSSProperties} onClick={() => setIndex(i)}>
                <i style={{ height: `${Math.max(6, Math.round((Math.abs(v) / max) * 100))}%` }} />
                {labels ? <small aria-hidden="true">{labels[i]}</small> : null}
              </button>
            ))}
          </div>
        </>
      ) : title || description ? (
        <CardHead icon={ChartColumn} title={title} sub={description} />
      ) : null}
      <dl className="ar-stats-rows" data-stagger>
        {shown.map((stat) => {
          const value = at < 0 ? stat.value : stat.sparkline!.data[at];
          const lead = strip && stat === strip.lead && at >= 0 && total > 0 && leadData.every((v) => v >= 0);
          return (
            <div key={stat.key}>
              <dt>{stat.label}</dt>
              <dd>
                <StatValue value={value} format={stat.format} locale={locale} />
                {at < 0 && stat.diff ? <DeltaValue diff={stat.diff} locale={locale} /> : null}
              </dd>
              {lead ? (
                <>
                  <span className="ar-stats-bar" aria-hidden="true"><i style={{ width: `${(value as number) / total * 100}%` }} /></span>
                  <small className="ar-stats-share">{copy.statsShare(formatPercent((value as number) / total, { locale, fraction: true, maxDecimals: 0 }))}</small>
                </>
              ) : null}
            </div>
          );
        })}
      </dl>
    </section>
  );
}
