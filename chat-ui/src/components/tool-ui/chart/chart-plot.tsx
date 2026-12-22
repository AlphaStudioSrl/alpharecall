"use client";

import * as React from "react";
import { CHART_BOX_CLASS } from "./chart-box";
import { cardCopy } from "@/lib/card-copy";
import { formatAxisNumber, formatNumber, widgetLocale } from "@/lib/number-format";
import type { ChartProps } from "./schema";

/**
 * The drawn part of the chart card (picker C, "Linea con cursore"): a soft
 * line (or columns, for a bar chart) with a cursor that follows the finger or
 * the mouse, and the value of the point under it written large at the top, out
 * of the finger's way. Other series sit behind the first one, dashed, and can
 * be hidden from the legend; the arrow keys move the cursor too. Plain SVG and
 * HTML, no chart library. In the chat widget it is still its own script,
 * assets/js/chat-card-chart.js, loaded the first time a chart is shown.
 */
export type ChartPlotProps = Pick<
  ChartProps,
  "id" | "type" | "data" | "xKey" | "series" | "colors" | "showLegend" | "showGrid" | "onDataPointClick"
> & {
  /** Draw the line/columns in (decided by the card: first showing, motion allowed). */
  animationActive: boolean;
};

const W = 320;
const H = 140;
const PAD = 10;

const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** A smooth path through the points, broken where a value is missing. */
function smoothPath(points: Array<[number, number] | null>): string {
  let d = "";
  let prev: [number, number] | null = null;
  for (const point of points) {
    if (!point) { prev = null; continue; }
    if (!prev) d += `M${point[0].toFixed(1)} ${point[1].toFixed(1)}`;
    else {
      const c = (point[0] - prev[0]) / 2;
      d += `C${(prev[0] + c).toFixed(1)} ${prev[1].toFixed(1)} ${(point[0] - c).toFixed(1)} ${point[1].toFixed(1)} ${point[0].toFixed(1)} ${point[1].toFixed(1)}`;
    }
    prev = point;
  }
  return d;
}

/** Up to six x labels, evenly picked, always the first and the last. */
function tickIndexes(n: number): number[] {
  if (n <= 6) return Array.from({ length: n }, (_, i) => i);
  const step = (n - 1) / 5;
  return Array.from({ length: 6 }, (_, i) => Math.round(i * step));
}

/** The look of a further series: four of them (widget-cards.css, data-s 1 to 4), then again from the first. */
const altLook = (k: number) => (k === 0 ? 0 : ((k - 1) % 4) + 1);

export function ChartPlot({ id, type, data, xKey, series, colors, onDataPointClick, animationActive }: ChartPlotProps) {
  const copy = cardCopy();
  const locale = widgetLocale();
  const n = data.length;
  const values = React.useMemo(() => series.map((s) => data.map((row) => num(row?.[s.key]))), [data, series]);
  const first = values[0] || [];
  const start = React.useMemo(() => {
    if (type === "bar") {
      let best = 0;
      first.forEach((v, i) => { if (v != null && (first[best] == null || v > (first[best] as number))) best = i; });
      return best;
    }
    for (let i = n - 1; i >= 0; i--) if (first[i] != null) return i;
    return Math.max(0, n - 1);
  }, [first, n, type]);
  const [index, setIndex] = React.useState(start);
  const [hidden, setHidden] = React.useState<Record<string, boolean>>({});
  const plotRef = React.useRef<HTMLDivElement>(null);
  const dragging = React.useRef(false);
  const i = Math.min(Math.max(0, index), Math.max(0, n - 1));

  const all = values.flat().filter((v): v is number => v != null);
  const lo = Math.min(0, ...all);
  const hi = Math.max(lo + 1, ...all);
  const x = (k: number) => (n <= 1 ? W / 2 : PAD + (k / (n - 1)) * (W - PAD * 2));
  const y = (v: number) => H - 8 - ((v - lo) / (hi - lo)) * (H - 22);
  const label = (k: number) => {
    const raw = data[k]?.[xKey];
    return typeof raw === "number" ? formatAxisNumber(raw, { locale }) : String(raw ?? "");
  };
  const write = (v: number | null) => (v == null ? copy.chartNoValue : formatNumber(v, { locale }));
  const palette = (k: number) => series[k]?.color || colors?.[k] || "";
  /** A legend key wears its series' own colour when it has one. */
  const keyColor = (k: number): React.CSSProperties | undefined => {
    const color = palette(k);
    return color ? (type === "bar" ? { background: color } : { borderTopColor: color }) : undefined;
  };
  const shown = series.map((s, k) => k === 0 || !hidden[s.key]);

  const pick = (clientX: number) => {
    const box = plotRef.current?.getBoundingClientRect();
    if (!box || !box.width || n < 1) return;
    const ratio = (clientX - box.left) / box.width;
    const k = type === "bar" ? Math.floor(ratio * n) : Math.round(ratio * (n - 1));
    setIndex(Math.max(0, Math.min(n - 1, k)));
  };
  const onKey = (event: React.KeyboardEvent) => {
    const step: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 };
    if (event.key in step) setIndex(Math.max(0, Math.min(n - 1, i + step[event.key])));
    else if (event.key === "Home") setIndex(0);
    else if (event.key === "End") setIndex(n - 1);
    else if ((event.key === "Enter" || event.key === " ") && onDataPointClick) click(i);
    else return;
    event.preventDefault();
  };
  const click = (k: number) => {
    const s = series[0];
    if (!s || !onDataPointClick) return;
    onDataPointClick({ seriesKey: s.key, seriesLabel: s.label, xValue: data[k]?.[xKey], yValue: data[k]?.[s.key], index: k, payload: data[k] });
  };

  const valueText = [label(i), ...series.map((s, k) => (shown[k] ? `${s.label} ${write(values[k][i])}` : "")).filter(Boolean)].join(", ");
  const others = series.map((s, k) => ({ s, k })).filter(({ k }) => k > 0 && shown[k]);
  const ticks = tickIndexes(n);
  const cursorX = type === "bar" ? ((i + 0.5) / Math.max(1, n)) * 100 : (x(i) / W) * 100;

  return (
    <div className={`${CHART_BOX_CLASS} ar-chart-c`} data-tool-ui-id={id} data-type={type} data-draw={animationActive ? "true" : "false"}>
      <div className="ar-chart-read" aria-hidden="true">
        <span className="ar-chart-read-x">{label(i)}</span>
        <b className="ar-chart-read-v">{write(first[i] ?? null)}</b>
        <span className="ar-chart-read-u">{series[0]?.label}</span>
        {others.length ? (
          <span className="ar-chart-read-w">
            {/* Name first: a series called "2026" after its value read "35 2026". */}
            {others.map(({ s, k }) => `${s.label}: ${write(values[k][i])}`).join(" · ")}
          </span>
        ) : null}
      </div>
      <div
        ref={plotRef}
        className="ar-chart-area"
        role="slider"
        tabIndex={0}
        aria-label={series[0]?.label || copy.chartPoint}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, n - 1)}
        aria-valuenow={i}
        aria-valuetext={valueText}
        onKeyDown={onKey}
        onPointerDown={(e) => { dragging.current = true; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); pick(e.clientX); }}
        onPointerMove={(e) => { if (dragging.current || e.pointerType === "mouse") pick(e.clientX); }}
        onPointerUp={() => { if (dragging.current) click(i); dragging.current = false; }}
        onPointerCancel={() => { dragging.current = false; }}
      >
        {type === "bar" ? (
          <div className="ar-chart-cols">
            {data.map((_, k) => (
              <span key={k} className="ar-chart-col" data-on={k === i ? "true" : "false"} style={{ "--i": k } as React.CSSProperties}>
                {series.map((s, si) => (shown[si] ? (
                  <i key={s.key} data-s={altLook(si)} style={{ height: `${Math.max(2, (((values[si][k] ?? lo) - lo) / (hi - lo)) * 100)}%`, ...(palette(si) ? { background: palette(si) } : {}) }} />
                ) : null))}
              </span>
            ))}
          </div>
        ) : (
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            <defs>
              <linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" className="ar-chart-s1" />
                <stop offset="1" className="ar-chart-s2" />
              </linearGradient>
            </defs>
            {(() => {
              const line = smoothPath(first.map((v, k) => (v == null ? null : [x(k), y(v)])));
              const lastK = first.reduce<number>((acc, v, k) => (v == null ? acc : k), -1);
              const firstK = first.findIndex((v) => v != null);
              const area = line && firstK >= 0 ? `${line} L${x(lastK).toFixed(1)} ${H} L${x(firstK).toFixed(1)} ${H}Z` : "";
              return (
                <>
                  {area ? <path className="ar-chart-fill" d={area} fill={`url(#${id}-fill)`} /> : null}
                  {others.map(({ s, k }) => (
                    <path key={s.key} className="ar-chart-alt" data-s={altLook(k)} d={smoothPath(values[k].map((v, j) => (v == null ? null : [x(j), y(v)])))}
                      style={palette(k) ? { stroke: palette(k) } : undefined} />
                  ))}
                  <path className="ar-chart-line" d={line} pathLength={1} style={palette(0) ? { stroke: palette(0) } : undefined} />
                </>
              );
            })()}
          </svg>
        )}
        <span className="ar-chart-cursor" style={{ left: `${cursorX}%` }} aria-hidden="true" />
        {type === "bar" ? null : others.map(({ s, k }) => (values[k][i] == null ? null : (
          <span key={s.key} className="ar-chart-dot ar-chart-dot--alt" aria-hidden="true"
            style={{ left: `${cursorX}%`, top: `${(y(values[k][i] as number) / H) * 100}%` }} />
        )))}
        {type === "bar" || first[i] == null ? null : (
          <span className="ar-chart-dot" aria-hidden="true" style={{ left: `${cursorX}%`, top: `${(y(first[i] as number) / H) * 100}%`, ...(palette(0) ? { background: palette(0) } : {}) }} />
        )}
      </div>
      <div className="ar-chart-axis" aria-hidden="true" data-type={type}>
        {type === "bar"
          ? data.map((_, k) => <span key={k}>{n <= 8 || ticks.includes(k) ? label(k) : ""}</span>)
          : ticks.map((k) => (
            // Each label under its own point: evenly picked indexes are not always evenly spaced.
            <span key={k} data-edge={k === 0 ? "start" : k === n - 1 ? "end" : undefined} style={{ left: `${(x(k) / W) * 100}%` }}>{label(k)}</span>
          ))}
      </div>
      {series.length > 1 ? (
        <div className="ar-chart-legend">
          <span><i className="ar-chart-key" data-s="0" style={keyColor(0)} />{series[0].label}</span>
          {series.slice(1).map((s, k) => (
            <button key={s.key} type="button" className="ar-chart-toggle" aria-pressed={shown[k + 1]}
              onClick={() => setHidden((h) => ({ ...h, [s.key]: !h[s.key] }))}>
              {type === "bar" ? <i className="ar-chart-key" data-s={altLook(k + 1)} style={keyColor(k + 1)} /> : (
                <svg className="ar-chart-key" viewBox="0 0 24 4" aria-hidden="true" focusable="false">
                  <line className="ar-chart-alt" data-s={altLook(k + 1)} x1="0" y1="2" x2="24" y2="2"
                    style={palette(k + 1) ? { stroke: palette(k + 1) } : undefined} />
                </svg>
              )}
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
