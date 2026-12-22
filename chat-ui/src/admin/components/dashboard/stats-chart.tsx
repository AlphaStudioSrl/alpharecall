/**
 * The one chart of Statistiche: columns per day (per week over 90 days), used
 * by the Report's rail and by Dati. Conversations stack who closed them (the
 * assistant below, the team above); the other measures are one segment.
 *
 * Recharts draws it; the segments, the closed-day band, the "+N" results and
 * the tooltip are ours, so nothing of Recharts' default look is left.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ReferenceArea, Tooltip, XAxis, YAxis } from "recharts";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { interpolate } from "@/admin/lib/i18n";
import { formatNumber } from "@/admin/lib/format";
import { formatDateKey } from "@/admin/lib/datetime";
import { chartBuckets, isClosedDay, type OpeningGrid, type PeriodReport } from "./metrics";

type T = (key: string) => string;

export type ChartMetric = "conversations" | "results" | "team" | "tools";

type Tone = "accent" | "team" | "sand" | "ink";

export interface ChartSegment {
  /** The data key of the segment in a row. */
  key: "a" | "b";
  label: string;
  tone: Tone;
}

export interface ChartRow {
  /** The bar's first day: the category of the axis. */
  key: string;
  /** Under the bar. */
  tick: string;
  /** The tooltip's first line. */
  title: string;
  a: number;
  b: number;
  /** Results of the bar, drawn as "+N" above it when the chart asks for them. */
  results: number;
  closed: boolean;
}

const TONE: Record<Tone, string> = {
  accent: "var(--ar-accent)",
  // 70%: the least that keeps 3:1 against both light surfaces. The legend's dot (stats.css, .is-team) is the same mix.
  team: "color-mix(in srgb, var(--ar-accent) 70%, var(--ar-stats-plot, var(--ar-panel)))",
  sand: "var(--ar-sand)",
  ink: "var(--ar-ink-3)",
};

/** The measures this report can draw: one the data does not carry is not offered. */
export function chartMetrics(report: PeriodReport): ChartMetric[] {
  const { buckets } = chartBuckets(report.series);
  const has = (key: "handedOff" | "tools") => buckets.length > 0 && buckets.every((b) => b[key] !== undefined);
  return ["conversations", "results", ...(has("handedOff") ? (["team"] as const) : []), ...(has("tools") ? (["tools"] as const) : [])];
}

/** The step between the chart's horizontal lines: 1, 2 or 5 times a power of ten, `lines` above zero at most. */
export function axisStep(max: number, lines = 3): number {
  let step = 1;
  for (const unit of [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]) {
    step = unit;
    if (max / unit <= lines) break;
  }
  return step;
}

/** The columns of a measure, with the segments they are made of. */
export function chartRows(
  t: T, report: PeriodReport, metric: ChartMetric, assistant: string, open: OpeningGrid | null = null,
): { rows: ChartRow[]; segments: ChartSegment[]; weekly: boolean } {
  const { step, buckets } = chartBuckets(report.series);
  const n = buckets.length;
  // The server's split, or one plain segment: the browser never guesses who closed a conversation.
  const split = metric === "conversations" && n > 0 && buckets.every((b) => b.handedOff !== undefined);
  const segments: ChartSegment[] =
    metric === "results" ? [{ key: "a", label: t("stats.metricResults"), tone: "sand" }]
    : metric === "team" ? [{ key: "a", label: t("stats.metricTeam"), tone: "ink" }]
    : metric === "tools" ? [{ key: "a", label: t("stats.toolsTitle"), tone: "accent" }]
    : split ? [
        { key: "a", label: interpolate(t("stats.tipAlone"), { name: assistant }), tone: "accent" },
        { key: "b", label: t("stats.metricTeam"), tone: "team" },
      ]
    : [{ key: "a", label: t("badges.conversations"), tone: "accent" }];
  const rows = buckets.map((b) => {
    const team = Math.min(b.handedOff ?? 0, b.conversations);
    return {
      key: b.start,
      tick: step === 7 || n > 7 ? formatDateKey(b.end) : formatDateKey(b.end, { weekday: "short", day: "numeric" }),
      title: b.start === b.end
        ? formatDateKey(b.start, { weekday: "short", day: "numeric", month: "short" })
        : `${formatDateKey(b.start)} – ${formatDateKey(b.end)}`,
      a: metric === "results" ? b.conversions : metric === "team" ? team : metric === "tools" ? b.tools ?? 0 : split ? b.conversations - team : b.conversations,
      b: split ? team : 0,
      results: b.conversions,
      closed: step === 1 && isClosedDay(b.start, open),
    };
  });
  return { rows, segments, weekly: step === 7 };
}

/** The dark tooltip of the page: the day, then one line per figure. Also the heatmap's. */
export function StatsTip({ title, lines }: { title: string; lines: React.ReactNode[] }) {
  return (
    <div className="ar-stats-tip" role="tooltip">
      <b>{title}</b>
      {lines.map((line, i) => (
        <span key={i}>{line}</span>
      ))}
    </div>
  );
}

/** What the tooltip says about a column. Exported for tests. */
export function columnLines(t: T, row: ChartRow, segments: ChartSegment[], withResults: boolean): string[] {
  return [
    ...segments.map((s) => `${s.label}: ${formatNumber(row[s.key])}`),
    ...(withResults ? [`${t("stats.metricResults")}: ${formatNumber(row.results)}`] : []),
    ...(row.closed ? [t("stats.chartClosed")] : []),
  ];
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return reduced;
}

interface ShapeProps { x?: number; y?: number; width?: number; height?: number; index?: number; payload?: ChartRow }

const GAP = 2;
const RADIUS = 5;

/** A segment: square where another sits on it (2px apart), round on top where it ends the column. */
function segmentPath(x: number, y: number, width: number, height: number, top: boolean, under: boolean): string {
  const h = under && height > GAP + 1 ? height - GAP : height;
  const y0 = y + (height - h);
  const r = top ? Math.min(RADIUS, width / 2, h) : 0;
  return `M${x},${y0 + h} V${y0 + r} Q${x},${y0} ${x + r},${y0} H${x + width - r} Q${x + width},${y0} ${x + width},${y0 + r} V${y0 + h} Z`;
}

export function ColumnsChart({
  t, report, assistant, open = null, metric = "conversations", height, results = false, label,
}: {
  t: T;
  report: PeriodReport;
  assistant: string;
  open?: OpeningGrid | null;
  metric?: ChartMetric;
  height: number;
  /** The Report's chart: results as "+N" above the columns and in the tooltip. */
  results?: boolean;
  /** What the chart shows, for a screen reader. */
  label: string;
}) {
  const { rows, segments } = useMemo(() => chartRows(t, report, metric, assistant, open), [t, report, metric, assistant, open]);
  const [active, setActive] = useState<number | null>(null);
  const reduced = useReducedMotion();
  if (!rows.length) return null;
  const withResults = results && metric === "conversations";
  const max = Math.max(1, ...rows.map((r) => r.a + r.b));
  const step = axisStep(max);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: top / step + 1 }, (_, i) => i * step);
  const config: ChartConfig = Object.fromEntries(segments.map((s) => [s.key, { label: s.label, color: TONE[s.tone] }]));

  const shape = (key: "a" | "b") => (props: unknown) => {
    const { x = 0, y = 0, width = 0, height: h = 0, index, payload } = props as ShapeProps;
    if (!payload || h <= 0 || width <= 0) return <g />;
    const above = key === "a" && payload.b > 0;
    return (
      <path
        className="ar-stats-col"
        d={segmentPath(x, y, width, h, !above, above)}
        fill={`var(--color-${key})`}
        opacity={active === null || active === index ? 1 : 0.4}
      />
    );
  };

  const plus = (props: unknown) => {
    const { x = 0, y = 0, width = 0, value } = props as { x?: number; y?: number; width?: number; value?: number };
    if (!value || width < 14) return null;
    return (
      <text className="ar-stats-col-plus" x={x + width / 2} y={y - 6} textAnchor="middle">
        +{formatNumber(value)}
      </text>
    );
  };

  const last = segments[segments.length - 1];
  const animate = { isAnimationActive: !reduced, animationDuration: 320, animationEasing: "ease-out" as const };
  return (
    <ChartContainer config={config} className="ar-stats-cols" style={{ height }} role="img" aria-label={label}>
      <BarChart
        data={rows}
        margin={{ top: withResults ? 20 : 8, right: rows.length > 14 ? 16 : 2, bottom: 0, left: 0 }}
        barCategoryGap="19%"
        onMouseMove={(state) => setActive(state.isTooltipActive && typeof state.activeTooltipIndex === "number" ? state.activeTooltipIndex : null)}
        onMouseLeave={() => setActive(null)}
      >
        <CartesianGrid vertical={false} strokeDasharray="2 4" />
        <XAxis dataKey="key" tickFormatter={(key: string) => rows.find((r) => r.key === key)?.tick ?? ""} interval="preserveEnd" minTickGap={10} tickLine={false} axisLine={false} tickMargin={8} height={26} />
        <YAxis ticks={ticks} domain={[0, top]} allowDecimals={false} tickFormatter={(value: number) => formatNumber(value)} tickLine={false} axisLine={false} tickMargin={8} width={formatNumber(top).length * 7 + 14} />
        {rows.map((row) =>
          row.closed ? (
            <ReferenceArea
              key={row.key}
              x1={row.key}
              x2={row.key}
              ifOverflow="visible"
              shape={(props: unknown) => {
                const { x = 0, y = 0, width = 0, height: h = 0 } = props as ShapeProps;
                return <rect className="ar-stats-col-closed" data-testid="stats-closed-day" x={x + 2} y={y} width={Math.max(0, width - 4)} height={h} rx={6} />;
              }}
            />
          ) : null
        )}
        <Tooltip
          cursor={false}
          isAnimationActive={false}
          offset={14}
          allowEscapeViewBox={{ x: false, y: true }}
          wrapperStyle={{ outline: "none", zIndex: 5 }}
          content={({ active: shown, payload }) => {
            const row = shown ? (payload?.[0]?.payload as ChartRow | undefined) : undefined;
            return row ? <StatsTip title={row.title} lines={columnLines(t, row, segments, withResults)} /> : null;
          }}
        />
        {segments.map((s) => (
          <Bar key={s.key} dataKey={s.key} stackId="day" maxBarSize={46} shape={shape(s.key)} {...animate}>
            {withResults && s === last && <LabelList dataKey="results" content={plus} />}
          </Bar>
        ))}
      </BarChart>
    </ChartContainer>
  );
}
