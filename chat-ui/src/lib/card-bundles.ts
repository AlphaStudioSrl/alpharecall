import type { ComponentType } from "react";
import { ChartPlot, type ChartPlotProps } from "@/components/tool-ui/chart/chart-plot";
import { GeoMapEngine, type GeoMapEngineProps } from "@/components/tool-ui/geo-map/geo-map-engine";

/**
 * Where the chart and map cards get their heavy part (React.lazy loaders).
 *
 * This is the version every build but the chat widget uses (the admin's
 * previews, tests): the parts are imported here and handed over at once, so
 * the cards draw in the same render with no placeholder. The chat widget's
 * build (vite.config.ts) points "@/lib/card-bundles" at card-bundles-script.ts
 * instead, which loads each part as its own script the first time a card
 * needs it. Both export the same functions.
 */

export type CardModule<P> = { default: ComponentType<P> };

/**
 * A thenable that is already resolved: React.lazy reads it in the same render
 * instead of suspending (a real Promise always resolves a tick later).
 */
function resolvedNow<T>(value: T): Promise<T> {
  const thenable = {
    then<R1 = T, R2 = never>(onFulfilled?: ((value: T) => R1 | PromiseLike<R1>) | null) {
      return onFulfilled ? resolvedNow(onFulfilled(value) as R1) : thenable;
    },
  };
  return thenable as unknown as Promise<T>;
}

export const loadChartPlot = (): Promise<CardModule<ChartPlotProps>> => resolvedNow({ default: ChartPlot });

export const loadGeoMapEngine = (): Promise<CardModule<GeoMapEngineProps>> =>
  resolvedNow({ default: GeoMapEngine as ComponentType<GeoMapEngineProps> });
