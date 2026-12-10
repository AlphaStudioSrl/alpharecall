import { formatAxisNumber } from "@/lib/number-format";

/**
 * The Y axis width that fits its longest tick ("1.450", "25.000", "2,5 Mln"):
 * a fixed 36 px clipped four-digit Italian numbers. Recharts picks the ticks,
 * so the widest of 0 and the data's extremes (rounded up a step) stands in.
 */
export function yAxisWidth(data: Record<string, unknown>[], series: { key: string }[], locale?: string): number {
  let min = 0;
  let max = 0;
  for (const row of data) {
    for (const s of series) {
      const value = Number(row?.[s.key]);
      if (!Number.isFinite(value)) continue;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
  }
  // A tick can sit one "nice" step past the data: 23.400 draws a 25.000 tick.
  const nice = (value: number) => {
    if (value === 0) return 0;
    const step = 10 ** Math.floor(Math.log10(Math.abs(value)));
    return Math.sign(value) * Math.ceil(Math.abs(value) / step) * step;
  };
  const longest = Math.max(...[min, max].map((v) => formatAxisNumber(nice(v), { locale }).length));
  // 11 px tick text is about 6.5 px a character, plus the gap to the plot.
  return Math.min(72, Math.max(24, Math.ceil(longest * 6.5) + 6));
}
