import { cn } from "@/lib/utils";
import { cardCopy } from "@/lib/card-copy";
import { CHART_BOX_CLASS, CHART_FRAME_CLASS } from "./chart-box";

/**
 * Stands where the plot will be while its script loads: the same box as the
 * drawn chart (.ar-chart sets its height from the width), so nothing moves
 * when the bars appear.
 */
export function ChartPlotPlaceholder() {
  return <div className={cn(CHART_FRAME_CLASS, CHART_BOX_CLASS)} data-slot="chart-loading" aria-hidden="true" />;
}

/** The plot's script could not be loaded: the same box, with a short note. */
export function ChartPlotUnavailable() {
  return (
    <div className={cn(CHART_FRAME_CLASS, "items-center", CHART_BOX_CLASS)} data-slot="chart-unavailable">
      <p className="ar-note">{cardCopy().toolError}</p>
    </div>
  );
}
