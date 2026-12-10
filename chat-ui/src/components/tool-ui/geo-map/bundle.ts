/**
 * Entry of plugin/assets/js/chat-card-map.js: the map card's Leaflet engine and
 * leaflet.css, loaded by the chat widget the first time a map is shown
 * (src/lib/card-bundles-script.ts). React and the shared helpers, including
 * the chat-maps.js loader, come from chat-app.js (CARD_SHARED_MODULES);
 * build-tools/card-bundles.ts builds it.
 */
import { registerCardBundle } from "@/lib/card-bundle-shared";
import { GeoMapEngine } from "./geo-map-engine";

registerCardBundle("map", GeoMapEngine);
