/**
 * Where the widget is a phone's: the panel covers the screen (or opens as a sheet), the page
 * behind is pinned and a side panel never pushes the page. The app (src/app.tsx) and the
 * launcher (a side panel restored open pads the page before the app loads) read the same query.
 *
 * Narrow screens, and a touch screen held sideways: a phone in landscape is 740-932 px wide but
 * under 500 px tall, and the desktop panel does not fit it. A desktop window that short keeps its
 * fine pointer, so it stays a desktop.
 *
 * CSS cannot import this: the phone blocks of widget-design.css and widget-cards.css write the
 * same query, and their desktop-only blocks its complement (min-width: 769px, then not a short
 * touch screen). src/__tests__/phone-query-css.test.ts fails when they drift.
 */
export const PHONE_QUERY = "(max-width: 768px), (pointer: coarse) and (max-height: 500px)";

export function isPhoneViewport(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function" && !!window.matchMedia(PHONE_QUERY)?.matches;
}
