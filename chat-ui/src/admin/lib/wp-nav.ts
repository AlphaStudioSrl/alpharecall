/**
 * Turn WordPress menu clicks and in-app links into in-page navigation.
 *
 * Every section of this dashboard is registered as its own wp-admin page
 * (see class-ar-admin-ui.php: admin.php?page=alpharecall-content and friends),
 * so clicking one in the sidebar was a full browser navigation. That cost, per
 * click: WordPress rendering the whole admin page, the browser re-parsing a
 * 3.7 MB bundle, React remounting from nothing, and every hook refetching --
 * roughly two to three seconds to reach a screen the app could already draw.
 *
 * The SPA holds every section and switches between them with local state; so
 * intercept those clicks (the WordPress submenu and any `<a href>` inside the
 * app pointing at one of our pages), switch the route, and push the same URL
 * WordPress would have loaded. A refresh, a bookmark, or a hard navigation
 * still lands on the right screen, because the URL never stops being the real
 * one. Routes and URLs are defined in lib/nav.ts.
 *
 * Anything we are not certain about -- a modified click, an unknown page, a
 * role that may not open the target -- falls through to the browser untouched.
 */
import { getSection, routeFromUrl, pageParamsFromUrl, sameRoute, type NavRoute, type SectionId } from "./nav";

/**
 * Switch the app to a route. `params` are the page parameters the URL carried
 * (thread=42, tab=leads ...). Return false to decline (the support-only role
 * may open just the inbox) and let the browser navigate instead, or "stay"
 * when the user kept a page with unsaved changes: nothing happens then (a
 * refused Back/Forward is walked back here). Returning the route opened (a
 * section link has no view: the router picks it) lets a click on the page
 * already open leave the history alone. Must not touch history: the caller
 * does (a click) or did (`source` "history", back/forward).
 */
export type NavigateFn = (
  route: NavRoute,
  params: Record<string, string>,
  source: "click" | "history"
) => NavRoute | boolean | "stay";

/*
 * Every entry the app pushes carries its position (`arIdx` in history.state),
 * so a Back or Forward the user refuses (unsaved changes) can return to the
 * entry still on screen with history.go(), leaving the rest of the history as
 * it was. `shownIdx` / `shownHref` describe that entry.
 */
let shownIdx = 0;
let shownHref = "";
/** The popstate our own history.go() causes, which must not navigate again. */
let ignorePop = false;
// From the first line, so a replaceRoute before install keeps a reloaded entry's position.
adoptCurrentEntry();

/** The current entry's position, or null for an entry we did not write. */
function entryIdx(): number | null {
  const idx = (window.history.state as { arIdx?: unknown } | null)?.arIdx;
  return typeof idx === "number" ? idx : null;
}

/** Start counting from the entry the app opened on (a reload keeps its position). */
function adoptCurrentEntry(): void {
  shownIdx = entryIdx() ?? 0;
  shownHref = window.location.href;
  try {
    window.history.replaceState({ ...(window.history.state ?? {}), arIdx: shownIdx }, "");
  } catch {
    // Sandboxed frame: refused Back then falls back to pushing the URL.
  }
}

/**
 * True when `href`, opening `route`, is the address already shown: same page and
 * same parameters, in any order. Another entry for it would make Back do nothing.
 */
export function isCurrentAddress(route: NavRoute, href: string): boolean {
  let target: URL;
  try {
    target = new URL(href, window.location.href);
  } catch {
    return false;
  }
  const { origin, pathname, hash, href: shown } = window.location;
  if (target.origin !== origin || target.pathname !== pathname) return false;
  if (target.hash && target.hash !== hash) return false;
  const here = routeFromUrl(shown);
  if (!here || !sameRoute(here, route)) return false;
  const params = pageParamsFromUrl(target.href);
  const current = pageParamsFromUrl(shown);
  const keys = Object.keys(params);
  return keys.length === Object.keys(current).length && keys.every((key) => params[key] === current[key]);
}

/** Add a history entry for a route. Throws like pushState on a foreign URL. */
export function pushRoute(route: NavRoute, href: string): void {
  window.history.pushState({ arRoute: route, arIdx: shownIdx + 1 }, "", href);
  shownIdx += 1;
  shownHref = window.location.href;
}

/** Rewrite the current entry's URL, keeping its position. */
export function replaceRoute(route: NavRoute, href: string): void {
  window.history.replaceState({ arRoute: route, arIdx: shownIdx }, "", href);
  shownHref = window.location.href;
}

/** Undo a Back/Forward the app refused: go back to the entry still shown. */
function returnToShown(): void {
  const popped = entryIdx();
  if (popped !== null && popped !== shownIdx) {
    ignorePop = true;
    window.history.go(shownIdx - popped);
    return;
  }
  // An entry without a position (written by someone else): put the URL back.
  try {
    window.history.pushState({ ...(window.history.state ?? {}), arIdx: shownIdx }, "", shownHref);
  } catch {
    // Same origin by construction.
  }
}

/** The section a wp-admin URL points at, or null if it is not one of ours. */
export function sectionFromUrl(url: string): SectionId | null {
  return routeFromUrl(url)?.section ?? null;
}

function retitle(label: string): void {
  // wp-admin titles read "Section ‹ Site — WordPress"; keep the tail.
  const at = document.title.indexOf("‹");
  if (label && at >= 0) document.title = `${label} ${document.title.slice(at)}`;
}

/** A submenu link's name, without the count beside it. */
function linkLabel(link: HTMLAnchorElement): string {
  const copy = link.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(".awaiting-mod").forEach((el) => el.remove());
  return copy.textContent?.trim() || "";
}

/** Move WordPress's own "you are here" marker to a submenu link. */
function markCurrent(link: HTMLAnchorElement, label = linkLabel(link)): void {
  const submenu = link.closest("ul.wp-submenu");
  if (!submenu) return;
  submenu.querySelectorAll(".current").forEach((el) => el.classList.remove("current"));
  link.classList.add("current");
  link.closest("li")?.classList.add("current");
  retitle(label);
}

/** The WordPress submenu link of a section. */
function submenuLink(section: SectionId): HTMLAnchorElement | null {
  const slug = getSection(section).slug;
  return document.querySelector<HTMLAnchorElement>(
    `#adminmenu .wp-submenu a[href$="page=${slug}"], #adminmenu .wp-submenu a[href*="page=${slug}&"]`
  );
}

/**
 * Point the WordPress submenu marker and the page title at a section.
 * Called by the router on every route change, whatever triggered it.
 */
export function syncWpMenu(section: SectionId, title?: string): void {
  const link = submenuLink(section);
  if (link) markCurrent(link, title || linkLabel(link));
  else if (title) retitle(title);
}

/**
 * A count beside a section in the WordPress menu, in WordPress's own bubble (the one of the comments awaiting
 * moderation). The menu is the dashboard's only section navigation (owner 2026-12-22). `label` is what a screen
 * reader says; 0 or null takes the bubble away.
 */
export function setWpMenuCount(section: SectionId, count: number | null, label: string): void {
  const link = submenuLink(section);
  if (!link) return;
  link.querySelector(".awaiting-mod")?.remove();
  if (!count) {
    link.textContent = linkLabel(link);
    return;
  }
  const part = (className: string, text: string) => {
    const el = document.createElement("span");
    el.className = className;
    el.textContent = text;
    return el;
  };
  const bubble = part("awaiting-mod", "");
  const number = part("pending-count", count > 99 ? "99+" : String(count));
  number.setAttribute("aria-hidden", "true");
  bubble.append(number, part("screen-reader-text", label));
  link.append(" ", bubble);
}

/**
 * @param navigate switches the app to a route; see NavigateFn.
 * @param warm optional: told about a link to one of our pages under the
 *   pointer or focus, before any click, so its page chunk can be fetched.
 * @returns a teardown function.
 */
export function installWpMenuNavigation(
  navigate: NavigateFn,
  warm?: (route: NavRoute, params: Record<string, string>) => void
): () => void {
  const menu = document.getElementById("adminmenu");
  const app = document.getElementById("alpharecall-admin-app");
  adoptCurrentEntry();

  // The WordPress sidebar is outside React: NavLink's own warm-up does not
  // reach it. One check per link entered, not per pixel moved.
  let warmed: HTMLAnchorElement | null = null;
  const onHover = (event: Event) => {
    if (!warm) return;
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a");
    if (!link || link === warmed) return;
    warmed = link;
    const route = routeFromUrl(link.href);
    if (route) warm(route, pageParamsFromUrl(link.href));
  };

  const onClick = (event: MouseEvent) => {
    // Middle-click, ctrl-click and friends mean "open elsewhere" -- leave them.
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a");
    if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download")) return;
    // In-page anchors resolve to the current URL; they are not navigation.
    const raw = link.getAttribute("href");
    if (!raw || raw.startsWith("#") || raw.startsWith("javascript:")) return;

    const route = routeFromUrl(link.href);
    if (!route) return;
    const result = navigate(route, pageParamsFromUrl(link.href), "click");
    if (result === "stay") {
      event.preventDefault();
      return;
    }
    if (!result) return;

    // A section link names no view: the address may carry the one it opened, or none either.
    const opened = result === true ? route : result;
    try {
      if (!isCurrentAddress(opened, link.href) && !isCurrentAddress(route, link.href)) pushRoute(route, link.href);
    } catch {
      // A cross-origin href (a network install pointing elsewhere) cannot be
      // pushed; let the browser navigate rather than stranding the user on a
      // section whose URL does not match.
      return;
    }
    event.preventDefault();
    if (menu?.contains(link)) markCurrent(link);
    // The frame puts the new page at the top (admin-shell.tsx), as a real
    // page load would, after React has drawn it.
  };

  const onPopState = () => {
    if (ignorePop) {
      ignorePop = false;
      return;
    }
    const route = routeFromUrl(window.location.href);
    if (!route) return;
    const result = navigate(route, pageParamsFromUrl(window.location.href), "history");
    if (result === "stay") {
      returnToShown();
      return;
    }
    if (!result) return;
    shownIdx = entryIdx() ?? shownIdx;
    shownHref = window.location.href;
    syncWpMenu(route.section);
  };

  menu?.addEventListener("click", onClick);
  app?.addEventListener("click", onClick);
  window.addEventListener("popstate", onPopState);
  if (warm) {
    menu?.addEventListener("pointerover", onHover);
    menu?.addEventListener("focusin", onHover);
  }
  return () => {
    menu?.removeEventListener("click", onClick);
    app?.removeEventListener("click", onClick);
    window.removeEventListener("popstate", onPopState);
    menu?.removeEventListener("pointerover", onHover);
    menu?.removeEventListener("focusin", onHover);
  };
}
