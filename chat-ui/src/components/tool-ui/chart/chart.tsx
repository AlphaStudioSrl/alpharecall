"use client";

import {
  lazy,
  memo,
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";
import { loadChartPlot } from "@/lib/card-bundles";
import { ChartPlotPlaceholder } from "./chart-plot-box";
import "../shared/tool-cards.css";
import type { ChartProps } from "./schema";

// Recharts loads with the first chart (in the widget, as its own script, see
// src/lib/card-bundles-script.ts): meanwhile the card shows its title and a box
// of the plot's size, so nothing moves when the bars appear.
const ChartPlot = lazy(loadChartPlot);

// Data arrays already drawn in: a chart re-mounted with the same tool result
// (thread re-render, tab switch) shows its final state instead of growing the
// bars from zero again.
const drawnData = new WeakSet<object>();

/**
 * Whether recharts should animate this mount: only the first time a data set
 * is shown, never under reduced motion or inside a widget whose motion style
 * is "none" (that setting only stops CSS animations; recharts animates in JS).
 */
function useChartAnimation(data: object, animate: boolean) {
  const sectionRef = useRef<HTMLElement>(null);
  const [active, setActive] = useState(
    () =>
      animate &&
      !drawnData.has(data) &&
      !(
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
      ),
  );
  // Before paint, so a still chart never shows a first animated frame.
  useLayoutEffect(() => {
    if (active && sectionRef.current?.closest('[data-motion="none"]')) {
      setActive(false);
    }
  }, [active]);
  useEffect(() => {
    drawnData.add(data);
  }, [data]);
  return { sectionRef, active };
}

export const Chart = memo(function Chart({
  id,
  type,
  title,
  description,
  data,
  xKey,
  series,
  colors,
  showLegend = false,
  showGrid = true,
  className,
  onDataPointClick,
  animate = true,
}: ChartProps) {
  const { sectionRef, active: animationActive } = useChartAnimation(
    data,
    animate,
  );

  return (
    <section
      ref={sectionRef}
      className={cn("ar-card ar-chart-card", className)}
      data-tool-ui-id={id}
      data-slot="chart"
      aria-label={title || undefined}
    >
      {(title || description) && (
        <div className="ar-card-head">
          <div className="ar-card-heading">
            {title && <h3 className="ar-card-title">{title}</h3>}
            {description && <p className="ar-card-sub">{description}</p>}
          </div>
        </div>
      )}
      <div className="ar-chart-plot">
        <Suspense fallback={<ChartPlotPlaceholder />}>
          <ChartPlot
            id={id}
            type={type}
            data={data}
            xKey={xKey}
            series={series}
            colors={colors}
            showLegend={showLegend}
            showGrid={showGrid}
            onDataPointClick={onDataPointClick}
            animationActive={animationActive}
          />
        </Suspense>
      </div>
    </section>
  );
});
