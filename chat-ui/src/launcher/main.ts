/**
 * Entry of plugin/assets/js/chat.js, the only widget script a page loads
 * (deferred). See ./launcher.ts.
 */
import { startLauncher } from "./launcher";

declare const __AR_APP_VERSION__: string;

// Only set while this script evaluates.
const scriptSrc = (document.currentScript as HTMLScriptElement | null)?.src ?? "";
const start = () => {
  startLauncher({ scriptSrc, appVersion: typeof __AR_APP_VERSION__ === "string" ? __AR_APP_VERSION__ : "" });
};
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
else start();
