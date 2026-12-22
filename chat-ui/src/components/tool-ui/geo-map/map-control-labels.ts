import { widgetLocale } from "@/lib/number-format";

/** Names of Leaflet's own buttons, which are English unless the map is told otherwise. */
const IT = { zoomIn: "Ingrandisci", zoomOut: "Riduci", closePopup: "Chiudi" };
const EN: typeof IT = { zoomIn: "Zoom in", zoomOut: "Zoom out", closePopup: "Close" };

export function mapControlLabels(): typeof IT {
  return widgetLocale().startsWith("it") ? IT : EN;
}
