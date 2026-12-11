import type { ChartSeries } from "./schema";

/**
 * The chart card's data from the display tool's arguments, which the API
 * passes through as the model wrote them (app/agent.py, tool == "display"):
 * values as strings ("65", "30,5%"), series as plain keys (["rate"]) or
 * missing, data empty. Numbers are read from such strings, plain keys become
 * series, missing series are the row keys that hold numbers. Null when there
 * is nothing to plot: the card is then left out, never drawn empty (and an
 * empty data array would throw in the chart's animation bookkeeping).
 */

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

// One optional decimal separator, either way: "1.5", "1,5". Units around it go.
const NUMERIC = /^[-+]?\d+(?:[.,]\d+)?$/;

export function chartNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.replace(/[\s %€$£]/g, "");
  if (!NUMERIC.test(text)) return null;
  const parsed = Number(text.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

export type ChartFromModel = {
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: ChartSeries[];
};

// One result per data array of a tool result (and its xKey and series): the
// card remembers which data arrays it already drew in, by identity, so a
// re-mount of the same answer must get the same array back.
const built = new WeakMap<object, { sig: string; value: ChartFromModel | null }>();

export function chartFromModel(component: Record<string, unknown>): ChartFromModel | null {
  if (!Array.isArray(component.data)) return null;
  const sig = JSON.stringify([component.xKey, component.series]);
  const known = built.get(component.data);
  if (known && known.sig === sig) return known.value;
  const value = buildChart(component, component.data);
  built.set(component.data, { sig, value });
  return value;
}

function buildChart(component: Record<string, unknown>, source: unknown[]): ChartFromModel | null {
  const rows = source.filter(isRecord);
  if (rows.length === 0) return null;
  const xKey = typeof component.xKey === "string" && component.xKey.trim()
    ? component.xKey
    : Object.keys(rows[0])[0];
  if (!xKey) return null;

  const seen = new Set<string>([xKey]);
  const named: ChartSeries[] = [];
  for (const item of Array.isArray(component.series) ? component.series : []) {
    const key = typeof item === "string" ? item : isRecord(item) && typeof item.key === "string" ? item.key : "";
    if (!key.trim() || seen.has(key)) continue;
    seen.add(key);
    const label = isRecord(item) && typeof item.label === "string" && item.label.trim() ? item.label : key;
    const color = isRecord(item) && typeof item.color === "string" && item.color ? item.color : undefined;
    named.push(color ? { key, label, color } : { key, label });
  }
  const candidates = named.length
    ? named
    : Object.keys(rows[0]).filter((key) => key !== xKey).map((key) => ({ key, label: key }));

  // A series with no number in any row would draw nothing.
  const series = candidates.filter((s) => rows.some((row) => chartNumber(row[s.key]) !== null));
  if (series.length === 0) return null;
  const data = rows.map((row) => {
    const next: Record<string, unknown> = { ...row };
    for (const s of series) next[s.key] = chartNumber(row[s.key]);
    return next;
  });
  return { data, xKey, series };
}
