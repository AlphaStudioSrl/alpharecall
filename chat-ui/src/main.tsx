/**
 * Entry of plugin/assets/js/chat-app.js, the chat itself (panel, messages,
 * cards). Pages do not load it: they load assets/js/chat.js (src/launcher),
 * which draws the launcher and injects this bundle and assets/css/chat.css on
 * the visitor's first sign of interest, or right away when the chat must be on
 * screen (restored open, page slot, invite). See src/launcher/main.ts.
 */
import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "@/app";
import { expireWidgetStorage } from "@/lib/storage-expiry";
import { openCaseLink } from "@/lib/case-link";
import { startClientSignals } from "@/lib/client-signals";
import "@fontsource-variable/manrope";
import "@fontsource-variable/lexend";
import "@/font-metrics.css";
import "@/index.css";
import "@/widget-design.css";
// leaflet.css is not here: the map code adds it with the first map
// (src/components/tool-ui/geo-map/leaflet-styles.ts, in assets/js/chat-card-map.js).

const root = document.getElementById("alpharecall-chat-root");
// One app per page, even if the bundle is injected twice.
if (root && !root.hasAttribute("data-ar-app")) {
  root.setAttribute("data-ar-app", "");
  // Before anything reads it: what this browser keeps goes with the server's chats.
  expireWidgetStorage((window as any).AlphaRecallChat?.config?.storageRetentionDays);
  // Keys, paste and pointer from here on, for the spam shield's browser signal (counts only).
  startClientSignals();
  // The launcher's button stays until React's first commit replaces it.
  const start = () => ReactDOM.createRoot(root).render(<App />);
  // Opened from a case e-mail (?alpharecall_case=<token>): the conversation is put in place first,
  // because the app reads its visitor and its conversation once, when it starts.
  const restBase = String((window as any).AlphaRecallChat?.restUrl || "").replace(/\/$/, "");
  void openCaseLink(restBase).then(start, start);
}
