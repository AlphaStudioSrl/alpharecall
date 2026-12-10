import type { ComponentType } from "react";

/**
 * The chat cards whose heavy part ships as its own script next to chat-app.js,
 * loaded the first time such a card is shown (src/lib/card-bundles-script.ts).
 * chat-app.js is one IIFE, which cannot split chunks, so each of these is a
 * separate build (build-tools/card-bundles.ts, run by vite.config.ts) that
 * registers its component on window.AlphaRecallChatCards.
 *
 * This file is plain data plus one setter: the build config, the loader and
 * the bundles all read it.
 */
export const CARD_BUNDLES = {
  /** Recharts plot of the chart card (src/components/tool-ui/chart/chart.tsx). */
  chart: { file: "chat-card-chart.js", entry: "src/components/tool-ui/chart/bundle.ts" },
  /** Leaflet map of the map card (src/components/tool-ui/geo-map/geo-map.tsx), with leaflet.css. */
  map: { file: "chat-card-map.js", entry: "src/components/tool-ui/geo-map/bundle.ts" },
} as const;

export type CardBundleName = keyof typeof CARD_BUNDLES;

/**
 * Modules the card bundles take from chat-app.js instead of carrying their own
 * copy: import specifier -> key on window.AlphaRecallChatShared. React must be
 * the one copy (hooks), maps-runtime keeps state, the rest only saves bytes.
 * The build makes these external; the loader fills the object before it
 * injects a bundle.
 */
export const CARD_SHARED_MODULES = {
  react: "react",
  "react-dom": "reactDom",
  "react/jsx-runtime": "jsxRuntime",
  "@/lib/utils": "utils",
  "@/lib/widget-copy": "widgetCopy",
  "@/lib/maps-runtime": "mapsRuntime",
  "@/lib/map-tiles": "mapTiles",
} as const;

export type CardSharedKey = (typeof CARD_SHARED_MODULES)[keyof typeof CARD_SHARED_MODULES];

export const CARD_SHARED_GLOBAL = "AlphaRecallChatShared";

declare global {
  interface Window {
    AlphaRecallChatShared?: Record<CardSharedKey, unknown>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    AlphaRecallChatCards?: Partial<Record<CardBundleName, ComponentType<any>>>;
  }
}

/** Called by a card bundle's entry: hands its component to the chat. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function registerCardBundle(name: CardBundleName, component: ComponentType<any>): void {
  window.AlphaRecallChatCards = { ...window.AlphaRecallChatCards, [name]: component };
}
