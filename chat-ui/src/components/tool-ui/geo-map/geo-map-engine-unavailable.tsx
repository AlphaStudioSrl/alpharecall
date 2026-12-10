import { useEffect } from "react";
import type { GeoMapEngineProps } from "./geo-map-engine";

/**
 * Stands in for the map engine when its script (assets/js/chat-card-map.js)
 * could not be loaded: it reports the basemap as failed, so the card shows
 * what it shows for any map that cannot draw (address, hours and buttons, or
 * "Mappa non disponibile" when it has nothing else).
 */
export function GeoMapEngineUnavailable({ onBasemapStateChange }: GeoMapEngineProps) {
  useEffect(() => {
    onBasemapStateChange?.("failed");
  }, [onBasemapStateChange]);
  return null;
}
