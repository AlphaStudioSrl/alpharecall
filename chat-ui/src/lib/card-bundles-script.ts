import * as React from "react";
import * as ReactDOM from "react-dom";
import * as jsxRuntime from "react/jsx-runtime";
import type { ComponentType } from "react";
import * as utils from "@/lib/utils";
import * as widgetCopy from "@/lib/widget-copy";
import * as mapsRuntime from "@/lib/maps-runtime";
import * as mapTiles from "@/lib/map-tiles";
import type { ChartPlotProps } from "@/components/tool-ui/chart/chart-plot";
import type { GeoMapEngineProps } from "@/components/tool-ui/geo-map/geo-map-engine";
import { ChartPlotUnavailable } from "@/components/tool-ui/chart/chart-plot-box";
import { GeoMapEngineUnavailable } from "@/components/tool-ui/geo-map/geo-map-engine-unavailable";
import {
  CARD_BUNDLES,
  CARD_SHARED_GLOBAL,
  type CardBundleName,
  type CardSharedKey,
} from "./card-bundle-shared";
import type { CardModule, loadChartPlot as LoadChartPlot, loadGeoMapEngine as LoadGeoMapEngine } from "./card-bundles";

/**
 * The chat widget's "@/lib/card-bundles" (vite.config.ts points the import
 * here): the chart's recharts plot and the map's Leaflet engine are separate
 * scripts, assets/js/chat-card-chart.js and chat-card-map.js
 * (build-tools/card-bundles.ts), injected the first time a card needs one. A
 * visitor who never sees a chart or a map never downloads them, and
 * chat-app.js carries neither Recharts nor Leaflet.
 */

/** What the card bundles take from this bundle (see CARD_SHARED_MODULES). */
export const cardBundleShared: Record<CardSharedKey, unknown> = Object.freeze({
  react: React,
  reactDom: ReactDOM,
  jsxRuntime,
  utils,
  widgetCopy,
  mapsRuntime,
  mapTiles,
});

// document.currentScript is chat-app.js only while that bundle evaluates.
const appScriptSrc =
  typeof document !== "undefined"
    ? ((document.currentScript as HTMLScriptElement | null)?.src ?? "")
    : "";

/** `file` in the folder of a plugin script URL (…/assets/js/x.js), keeping its ?ver= cache-buster. */
function siblingScript(src: unknown, file: string): string | null {
  if (typeof src !== "string" || !src) return null;
  try {
    const url = new URL(src, window.location.href);
    if (!/\/assets\/js\/[^/]+\.js$/.test(url.pathname)) return null;
    url.pathname = url.pathname.replace(/[^/]+$/, file);
    url.hash = "";
    return url.href;
  } catch {
    return null;
  }
}

/**
 * Where a card bundle lives: always in the plugin's own assets/js folder, next
 * to chat-app.js (the launcher injects it with ?ver=) or else next to chat-maps.js
 * (config.mapsRuntimeUrl, always set by the plugin). No other address is accepted.
 */
export function cardBundleUrl(
  name: CardBundleName,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  config: Record<string, any> | undefined = typeof window !== "undefined" ? (window as any).AlphaRecallChat?.config : undefined,
  scriptSrc: string = appScriptSrc,
): string | null {
  const file = CARD_BUNDLES[name].file;
  return siblingScript(scriptSrc, file) ?? siblingScript(config?.mapsRuntimeUrl, file);
}

const pending = new Map<CardBundleName, Promise<ComponentType<unknown>>>();

/** Inject a card bundle once and resolve with the component it registers. */
export function loadCardBundle(name: CardBundleName): Promise<ComponentType<unknown>> {
  const ready = window.AlphaRecallChatCards?.[name];
  if (ready) return Promise.resolve(ready);
  const inflight = pending.get(name);
  if (inflight) return inflight;
  const src = cardBundleUrl(name);
  if (!src) return Promise.reject(new Error(`AlphaRecall: ${name} card script URL unknown`));
  // Before the bundle runs: it reads its React and helpers from here.
  if (!window[CARD_SHARED_GLOBAL]) window[CARD_SHARED_GLOBAL] = cardBundleShared;
  const loading = new Promise<ComponentType<unknown>>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    // UTF-8 bundles (Italian strings) on a page that may use another encoding.
    script.charset = "utf-8";
    script.dataset.alpharecall = `card-${name}`;
    script.onload = () => {
      const component = window.AlphaRecallChatCards?.[name];
      if (component) resolve(component);
      else reject(new Error(`AlphaRecall: ${name} card script did not register`));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(`AlphaRecall: ${name} card script failed to load (${src})`));
    };
    document.head.appendChild(script);
  }).then(
    (component) => {
      // From now on window.AlphaRecallChatCards answers.
      pending.delete(name);
      return component;
    },
    (error) => {
      // A later card may try again instead of the page keeping the failure.
      pending.delete(name);
      throw error;
    },
  );
  pending.set(name, loading);
  return loading;
}

function cardModule<P>(name: CardBundleName, unavailable: ComponentType<P>): Promise<CardModule<P>> {
  return loadCardBundle(name).then(
    (component) => ({ default: component as ComponentType<P> }),
    (error) => {
      console.warn(error);
      return { default: unavailable };
    },
  );
}

export const loadChartPlot: typeof LoadChartPlot = () => cardModule<ChartPlotProps>("chart", ChartPlotUnavailable);

export const loadGeoMapEngine: typeof LoadGeoMapEngine = () => cardModule<GeoMapEngineProps>("map", GeoMapEngineUnavailable);
