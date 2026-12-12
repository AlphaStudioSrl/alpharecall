/**
 * The tenant's own site behind the widget editor's preview, and what the
 * widget's "Automatico" theme resolves to there (card 1rvmurp2m29a).
 *
 * The editor frames the site's home page at the stage's real size (desktop or
 * phone), as /tryalpharecall/ frames a visitor's site. wp-admin shares the
 * site's origin, so the frame can be read: the admin bar a signed-in owner
 * gets on it is hidden, and its theme is read with the widget's own detection.
 * The real widget on that page stays off (launcher: SITE_PREVIEW_ATTR).
 *
 * Until the frame has loaded, or when the site cannot be framed or read, the
 * theme is what the widget last saw on the site in this browser
 * (lib/host-theme rememberHostTheme), else unknown: the caller keeps its
 * previous behaviour and the stage keeps its sketch of a page.
 */
import { useState } from "react";
import { detectHostTheme, readRememberedHostTheme, type ResolvedTheme } from "@/lib/host-theme";

/** Marks the editor's site frame; the launcher does not start inside it. */
export const SITE_PREVIEW_ATTR = "data-alpharecall-site-preview";

/** A remembered theme older than this is not trusted. */
const REMEMBERED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** How long the stage waits for the site before it gives up and keeps the sketch. */
export const SITE_PREVIEW_TIMEOUT_MS = 15_000;

// In the framed page only (never on the site itself): no admin bar, and no browser scrollbar beside the
// preview. The page still scrolls with the wheel, a finger or the keyboard.
const HIDE_ADMIN_BAR = "#wpadminbar{display:none!important}html{margin-top:0!important}"
  + "html,body{scrollbar-width:none!important}html::-webkit-scrollbar,body::-webkit-scrollbar{width:0!important;height:0!important}";

export function sameOrigin(url: string, base: string = typeof location !== "undefined" ? location.href : ""): boolean {
  try {
    return new URL(url, base).origin === new URL(base).origin;
  } catch {
    return false;
  }
}

/**
 * Once the site's frame has loaded: hide the WordPress admin bar in it and
 * read its theme. null when the page cannot be read (the site refused the
 * frame and the browser shows its error page, another origin) or is empty.
 */
export function readSitePreview(frame: HTMLIFrameElement): { theme: ResolvedTheme } | null {
  try {
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    if (!doc || !win || !doc.body || doc.URL === "about:blank") return null;
    if (!doc.querySelector(`style[${SITE_PREVIEW_ATTR}]`)) {
      const style = doc.createElement("style");
      style.setAttribute(SITE_PREVIEW_ATTR, "");
      style.textContent = HIDE_ADMIN_BAR;
      (doc.head || doc.body).appendChild(style);
    }
    return { theme: detectHostTheme(doc, win) };
  } catch {
    return null;
  }
}

/** What the widget last saw on the site in this browser, or null. */
export function useRememberedSiteTheme(): ResolvedTheme | null {
  const [theme] = useState<ResolvedTheme | null>(() => {
    const remembered = readRememberedHostTheme();
    return remembered && Date.now() - remembered.at < REMEMBERED_MAX_AGE_MS ? remembered.theme : null;
  });
  return theme;
}
