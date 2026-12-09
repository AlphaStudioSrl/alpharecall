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
import "@fontsource-variable/geist";
import "@/index.css";
import "@/widget-design.css";
import "leaflet/dist/leaflet.css";

const root = document.getElementById("alpharecall-chat-root");
// One app per page, even if the bundle is injected twice.
if (root && !root.hasAttribute("data-ar-app")) {
  root.setAttribute("data-ar-app", "");
  // Before anything reads it: what this browser keeps goes with the server's chats.
  expireWidgetStorage((window as any).AlphaRecallChat?.config?.storageRetentionDays);
  // The launcher's button stays until React's first commit replaces it.
  ReactDOM.createRoot(root).render(<App />);
}
