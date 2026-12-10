import leafletCss from "leaflet/dist/leaflet.css?inline";

/**
 * Leaflet's stylesheet travels with the map code (assets/js/chat-card-map.js
 * in the widget) instead of sitting in chat.css for every visitor: the first
 * map adds it once as a <style>. It goes before the chat's stylesheet, where
 * it used to be inside chat.css, so the widget's own map rules still win.
 */
const MARK = "leaflet-css";

export function ensureLeafletStyles(doc: Document | undefined = typeof document !== "undefined" ? document : undefined): void {
  if (!doc?.head || doc.querySelector(`style[data-alpharecall="${MARK}"]`)) return;
  const style = doc.createElement("style");
  style.dataset.alpharecall = MARK;
  style.textContent = leafletCss;
  const chatCss = doc.querySelector('link[data-alpharecall="chat-css"]')
    ?? Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
      .find((link) => /\/assets\/css\/chat\.css(?:[?#]|$)/.test(link.href));
  if (chatCss?.parentNode === doc.head) doc.head.insertBefore(style, chatCss);
  else doc.head.insertBefore(style, doc.head.firstChild);
}
