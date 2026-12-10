/**
 * Entry of plugin/assets/js/chat-card-chart.js: the chart card's recharts plot,
 * loaded by the chat widget the first time a chart is shown
 * (src/lib/card-bundles-script.ts). React and the shared helpers come from
 * chat-app.js (CARD_SHARED_MODULES); build-tools/card-bundles.ts builds it.
 */
import { registerCardBundle } from "@/lib/card-bundle-shared";
import { ChartPlot } from "./chart-plot";

registerCardBundle("chart", ChartPlot);
