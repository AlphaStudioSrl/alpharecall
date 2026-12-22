/**
 * The page's part of the widget (assets/js/chat.js): a few KB with no React.
 *
 * It draws the launcher exactly as the app draws it (same DOM, classes and
 * inline styles), styled at once by the launcher's own rules of chat.css
 * (generated/launcher-css.ts, bundled here: no request, see
 * build-tools/launcher-css.ts), and loads the app (assets/js/chat-app.js,
 * src/main.tsx) and its full assets/css/chat.css only when it is wanted:
 *
 * - right away when the chat must be on screen at load: the chat was left open
 *   (restored after a reload), the page has a slot (data-alpharecall-dock), or
 *   the page was opened from a case e-mail (?alpharecall_case=<token>: the app
 *   exchanges the token and opens on that conversation, lib/case-link.ts);
 * - shortly before the invite (config.autoOpenDelay) or a shop nudge (config.shopNudge, lib/shop-nudge:
 *   a product page, a cart with something in it) is due, when it can show and the visitor has
 *   moved, scrolled, touched or typed (a page nobody uses never runs the app);
 * - on the visitor's first sign of interest in the launcher (pointer over it,
 *   touch, keyboard focus), so it is usually ready by the click;
 * - on a click, or an "alpharecall:open" event from the page: the app then
 *   opens the chat as soon as it mounts (window.AlphaRecallChat.boot).
 *
 * Once the visitor has moved, scrolled, touched or typed, the app is fetched
 * into the cache at the next idle moment (prefetch), never run: running it
 * costs the main thread, which is what this split saves. A page nobody uses
 * (a crawler, a speed test) and a visitor asking to save data (Save-Data, a
 * 2G connection) do not download it ahead of time.
 * React's first commit replaces the launcher with its own identical one.
 *
 * The chat's session (POST /chat-session: the signature, and the nonce of a
 * logged-in user) starts with the app, on the same triggers, so it is usually
 * there by the first message. The page carries none of it, which keeps the
 * page cacheable; a prefetch of the app asks for none either (lib/chat-session).
 */
import { findVisibleDockSlot } from "@/lib/dock-slot-find";
import { caseLinkParam } from "@/lib/case-link-token";
import { getGatedItem } from "@/lib/consent-storage";
import { chatStateKey, expireWidgetStorage } from "@/lib/storage-expiry";
import { contrastColor } from "@/lib/brand-color";
import { widgetNumber } from "@/lib/widget-numbers";
import { detectHostTheme } from "@/lib/host-theme";
import { applyWidgetRootTheme } from "@/lib/widget-root-theme";
import { inviteDelaySeconds, inviteMayShow } from "@/lib/invite-gate";
import { shopNudgeDelaySeconds } from "@/lib/shop-nudge";
import { widgetBoot, type WidgetBoot } from "@/lib/widget-boot";
import { prefetchChatSession } from "@/lib/chat-session";
import { motionDuration, scheduleVisibleTimeout, startLauncherMotion } from "@/widget-timing";
import {
  LAUNCHER_ICONS, PEEK_HOLD_MS, PEEK_DELAY_MS, launcherFaceUrl, launcherParts, launcherShowsFace, launcherStyleOf, launcherTexts,
  type LauncherIconName,
} from "@/lib/launcher-style";
import { isPhoneViewport } from "./phone-query";
// Written by the app build with chat.css (vite.config.ts, build-tools/launcher-css.ts): chat.css's rules
// that can style the closed widget, byte for byte and in chat.css's order.
import { LAUNCHER_CSS } from "../../generated/launcher-css";

const ROOT_ID = "alpharecall-chat-root";
/** Load the app this long before the invite is due, so it is drawn on time. */
export const INVITE_LEAD_MS = 2000;
/** A visitor's first sign of life, which starts the invite countdown. */
export const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "touchstart", "keydown", "wheel", "scroll"] as const;
/** The latest the idle prefetch waits for an idle moment. */
const IDLE_TIMEOUT_MS = 4000;
/** The widget's Latin font (chat.css's @font-face), the subset an Italian or English page draws in. */
const FONT_FILE = "../assets/manrope-latin-centred.woff2";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Config = Record<string, any>;

export type LauncherOptions = {
  /** The src of the chat.js that is running (document.currentScript), for the app's URL when PHP gives none. */
  scriptSrc?: string;
  /** Build stamp of chat-app.js + chat.css, the cache-buster of URLs derived from scriptSrc. */
  appVersion?: string;
};

export type LauncherHandle = {
  /** Load the app now (idempotent). */
  boot: (reason: string) => Promise<void>;
  /** Why the app was loaded, or null while it is not. */
  bootReason: () => string | null;
  button: HTMLButtonElement | null;
};

function isSafeImageUrl(url: unknown): url is string {
  if (typeof url !== "string" || !url) return false;
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const isAbsolute = (value: unknown): value is string => typeof value === "string" && /^(https?:)?\/\//.test(value);

/** chat-app.js and chat.css: from PHP (config.appUrl / appCssUrl), else next to this script. */
export function appAssetUrls(config: Config, scriptSrc = "", appVersion = ""): { js: string | null; css: string | null } {
  const derive = (relative: string): string | null => {
    if (!scriptSrc) return null;
    try {
      const url = new URL(scriptSrc, window.location.href);
      if (!/\/js\/[^/]+\.js$/.test(url.pathname)) return null;
      const target = new URL(relative, url);
      target.search = appVersion ? `?ver=${encodeURIComponent(appVersion)}` : url.search;
      target.hash = "";
      return target.href;
    } catch {
      return null;
    }
  };
  return {
    js: isAbsolute(config.appUrl) ? config.appUrl : derive("chat-app.js"),
    css: isAbsolute(config.appCssUrl) ? config.appCssUrl : derive("../css/chat.css"),
  };
}

/**
 * The Latin Manrope file, as chat.css's url() names it (next to the stylesheet,
 * no query string): a preload only helps when it is the very URL the
 * stylesheet asks for.
 */
export function fontUrlFor(cssUrl: string | null): string | null {
  if (!cssUrl) return null;
  try {
    const target = new URL(FONT_FILE, new URL(cssUrl, window.location.href));
    target.search = "";
    target.hash = "";
    return target.href;
  } catch {
    return null;
  }
}

/** The visitor asked to save data, or the connection is too slow to fetch the app before it is wanted. */
export function saveDataConnection(): boolean {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (!connection) return false;
  return connection.saveData === true || connection.effectiveType === "slow-2g" || connection.effectiveType === "2g";
}

/** The saved "chat left open" flag, read as the app reads it. */
export function savedChatOpen(): boolean {
  try {
    const raw = getGatedItem(chatStateKey(), { strictlyNecessary: true });
    return !!(raw && JSON.parse(raw)?.open);
  } catch {
    return false;
  }
}

function stylesheetReady(link: HTMLLinkElement): Promise<void> {
  if (link.sheet) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    link.addEventListener("load", done, { once: true });
    // A stylesheet that fails still lets the app run (it brings no styles of its own).
    link.addEventListener("error", done, { once: true });
  });
}

const samePath = (a: string, b: string) => {
  try {
    return new URL(a, window.location.href).pathname === new URL(b, window.location.href).pathname;
  } catch {
    return false;
  }
};

/**
 * chat.css, not render-blocking: injected now, resolved once it applies. A
 * link to the same file already on the page (the alpharecall.com demo adds
 * its own) is waited for instead of loading it twice.
 */
export function loadStylesheet(href: string | null): Promise<void> {
  if (!href) return Promise.reject(new Error("AlphaRecall: chat stylesheet URL unknown"));
  const existing = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]'))
    .find((link) => samePath(link.href, href));
  if (existing) return stylesheetReady(existing);
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  link.dataset.alpharecall = "chat-css";
  document.head.appendChild(link);
  return stylesheetReady(link);
}

/**
 * A preload or prefetch hint, once per file: a prefetch still downloading and
 * a preload of the same URL are two requests in some browsers, and the script
 * that follows reuses whichever fetch already started.
 */
export function hint(rel: "preload" | "prefetch", href: string, as: "script" | "style" | "font" = "script") {
  const known = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"], link[rel="prefetch"]'))
    .some((link) => link.href === href);
  if (known) return;
  const link = document.createElement("link");
  link.rel = rel;
  link.as = as;
  if (as === "font") {
    // Fonts are fetched in CORS mode: a hint without it would not match the stylesheet's request.
    link.type = "font/woff2";
    link.crossOrigin = "anonymous";
  }
  link.href = href;
  document.head.appendChild(link);
}

/**
 * The launcher's stylesheet with its url()s (the font files) made absolute against chat.css,
 * where they live: inlined, they would otherwise resolve against the page. Without chat.css's URL
 * the fonts are left out (the button draws in the fallback face, as chat.css could not load either).
 */
export function launcherCss(css: string, cssUrl: string | null): string {
  let base: URL | null = null;
  try {
    base = cssUrl ? new URL(cssUrl, window.location.href) : null;
  } catch {
    base = null;
  }
  if (!base) return css.replace(/@font-face\s*\{[^}]*\}/g, "");
  return css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (match, quote: string, ref: string) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|\/|#)/i.test(ref)) return match;
    return `url(${quote}${new URL(ref, base!).href}${quote})`;
  });
}

/**
 * The launcher's rules on the page, synchronously: the button draws without waiting for the 250 KB
 * chat.css. Every rule here is also in chat.css, which the app later adds after it, so the button
 * looks the same before and after. A chat.css the page already links (the alpharecall.com demo)
 * keeps the last word: the rules go before it.
 */
export function injectLauncherStyles(cssUrl: string | null): HTMLStyleElement {
  const existing = document.head.querySelector<HTMLStyleElement>('style[data-alpharecall="launcher-css"]');
  if (existing) return existing;
  const style = document.createElement("style");
  style.dataset.alpharecall = "launcher-css";
  style.textContent = launcherCss(LAUNCHER_CSS, cssUrl);
  const linked = cssUrl
    ? Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).find((link) => samePath(link.href, cssUrl))
    : undefined;
  if (linked?.parentNode) linked.parentNode.insertBefore(style, linked);
  else document.head.appendChild(style);
  return style;
}

/**
 * A side panel left open on the last page pads this one now, as the app does when it mounts
 * (app.tsx: same classes, same width), so the page does not move under the visitor while
 * chat-app.js downloads. Not with a page slot (the chat starts in it), not for a popup, not on a
 * phone (the panel covers the page there). Returns the undo, for an app that fails to load.
 */
export function padPageForRestoredPanel(config: Config): (() => void) | null {
  if (config.widgetStyle === "popup" || findVisibleDockSlot() || isPhoneViewport()) return null;
  const body = document.body;
  const side = config.position === "left" ? "ar-chat-open-left" : "ar-chat-open-right";
  body.style.setProperty("--ar-chat-panel-width", `${Number(config.panelWidth || 420)}px`);
  body.classList.add("ar-chat-host", side);
  return () => {
    body.classList.remove(side);
    body.style.removeProperty("--ar-chat-panel-width");
  };
}

function injectScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    // The bundle is UTF-8 (Italian strings); a page in another encoding would misread it
    // (assets/js/chat.js itself is plain ASCII).
    script.charset = "utf-8";
    script.dataset.alpharecall = "chat-app";
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(`AlphaRecall: chat failed to load (${src})`));
    };
    document.head.appendChild(script);
  });
}

const svg = (tag: string) => document.createElementNS("http://www.w3.org/2000/svg", tag);

/** One of the button's icons, as src/components/launcher-content.tsx renders it. */
function launcherIcon(name: LauncherIconName): SVGSVGElement {
  const spec = LAUNCHER_ICONS[name];
  const icon = svg("svg") as SVGSVGElement;
  const attrs: Record<string, string> = {
    xmlns: "http://www.w3.org/2000/svg", width: "24", height: "24", viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round",
    class: spec.className, "aria-hidden": "true",
  };
  for (const [attr, value] of Object.entries(attrs)) icon.setAttribute(attr, value);
  for (const d of spec.paths) {
    const path = svg("path");
    path.setAttribute("d", d);
    icon.appendChild(path);
  }
  return icon;
}

function span(className: string, text?: string, hidden = false): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = className;
  if (hidden) el.setAttribute("aria-hidden", "true");
  if (text !== undefined) el.textContent = text;
  return el;
}

/** The closed widget as ChatShell (src/app.tsx) renders it: shell, launcher dock, launcher button. */
export function renderLauncher(root: HTMLElement, config: Config, theme: string, strings: Record<string, unknown>): HTMLButtonElement {
  const position = config.position === "left" ? "left" : "right";
  const widgetStyle = config.widgetStyle === "popup" ? "popup" : "sidepanel";
  const marginX = widgetNumber("marginX", config.marginX);
  const marginY = widgetNumber("marginY", config.marginY);
  const style = launcherStyleOf(config.launcherStyle);
  const texts = launcherTexts(style, config, strings as Record<string, string>);
  const face = launcherShowsFace(style) ? launcherFaceUrl(config, theme) : "";
  const faceUrl = isSafeImageUrl(face) ? face : null;
  const brand = config.buttonColor || config.primaryColor || "#10a37f";

  const shell = document.createElement("div");
  shell.className = "ar-chat-shell";
  shell.dataset.theme = theme;
  shell.dataset.widgetStyle = widgetStyle;
  shell.style.setProperty("--ar-font-scale", String(Number(config.fontScale || 1)));
  shell.style.setProperty("--ar-duration", `${motionDuration(config.motionSpeed)}ms`);
  shell.dataset.motion = config.motionStyle || "subtle";
  shell.dataset.animateMessages = config.animateMessages !== false ? "true" : "false";
  shell.dataset.headerStyle = config.headerStyle || "soft";
  shell.dataset.starterLayout = config.starterLayout || "cards";
  shell.dataset.showAvatars = "true";

  const dock = document.createElement("div");
  dock.className = `ar-launcher-dock fixed z-[9999] bottom-0 ${position === "left" ? "left-0" : "right-0"}`;
  if (position === "left") dock.style.marginLeft = `${marginX}px`;
  else dock.style.marginRight = `${marginX}px`;
  dock.style.marginBottom = `${marginY}px`;

  const button = document.createElement("button");
  button.className = "ar-chat-launcher";
  button.type = "button";
  button.dataset.style = style;
  button.dataset.animation = "none";
  button.setAttribute("aria-label", texts.aria);
  button.setAttribute("aria-expanded", "false");
  button.style.setProperty("--ar-launcher-brand", brand);
  button.style.setProperty("--ar-launcher-ink", contrastColor(brand));
  for (const part of launcherParts(style, !!faceUrl)) {
    if (part === "icon") button.appendChild(launcherIcon("message"));
    else if (part === "face") {
      const frame = span("ar-launcher-face", undefined, true);
      const img = document.createElement("img");
      img.src = faceUrl!;
      img.alt = "";
      frame.appendChild(img);
      button.appendChild(frame);
    } else if (part === "dot") button.appendChild(span("ar-launcher-dot", undefined, true));
    else if (part === "label") button.appendChild(span("ar-launcher-label", texts.label));
    else if (part === "lines") {
      const lines = span("ar-launcher-lines");
      lines.append(span("ar-launcher-label", texts.label), span("ar-launcher-sub", texts.sub));
      button.appendChild(lines);
    } else if (part === "send") {
      const send = span("ar-launcher-send", undefined, true);
      send.appendChild(launcherIcon("send"));
      button.appendChild(send);
    }
  }

  dock.appendChild(button);
  shell.appendChild(dock);
  root.replaceChildren(shell);
  return button;
}

/**
 * Si apre opens into its label once per page view, a few seconds after it appears, then closes. It looks the
 * button up when each moment comes, so the app's button (which replaces this one) is the one that moves.
 */
export function schedulePeek(root: HTMLElement, boot: WidgetBoot): void {
  if (boot.peekPlayed || window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
  boot.peekPlayed = true;
  const button = () => root.querySelector<HTMLElement>('.ar-chat-launcher[data-style="peek"]');
  window.setTimeout(() => {
    button()?.setAttribute("data-peek", "open");
    window.setTimeout(() => button()?.removeAttribute("data-peek"), PEEK_HOLD_MS);
  }, PEEK_DELAY_MS);
}

/**
 * One line above the button when the chat the visitor asked for did not load; the next try takes it away.
 * Styled inline: the launcher's rules are a subset of chat.css, which has none for it. The language is
 * picked as lib/widget-copy does (Italian unless the site is set to another one).
 */
function showLoadFailure(button: HTMLElement, config: Config, language: unknown): HTMLElement {
  const line = document.createElement("div");
  // An alert, not a status: a status added to the page with its text already in it is often not read out.
  line.setAttribute("role", "alert");
  line.textContent = String(language || "it").startsWith("it") ? "La chat non si è caricata. Riprova." : "The chat did not load. Try again.";
  const dark = button.closest<HTMLElement>(".ar-chat-shell")?.dataset.theme === "dark";
  Object.assign(line.style, {
    position: "absolute", bottom: "calc(100% + 12px)", [config.position === "left" ? "left" : "right"]: "0",
    width: "max-content", maxWidth: "min(280px, calc(100vw - 32px))", padding: "10px 14px", borderRadius: "14px",
    background: dark ? "var(--ar-fill)" : "var(--ar-panel)", color: "var(--ar-ink)", boxShadow: "var(--ar-sh-float)",
    fontSize: "calc(14px * var(--ar-font-scale, 1))", lineHeight: "20px",
  });
  button.before(line);
  return line;
}

/** Runs once, on the visitor's first move, scroll, touch or key. */
function onFirstActivity(callback: () => void) {
  const once = () => {
    for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, once, true);
    callback();
  };
  for (const type of ACTIVITY_EVENTS) window.addEventListener(type, once, { capture: true, passive: true });
}

function onIdle(callback: () => void) {
  const run = () => {
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(callback, { timeout: IDLE_TIMEOUT_MS });
    else window.setTimeout(callback, 1500);
  };
  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}

/**
 * True inside the widget editor's frame of the site (admin/lib/site-theme,
 * SITE_PREVIEW_ATTR): the editor draws its own preview widget over the page.
 * The attribute is literal here so the launcher does not import admin code.
 */
export function inSitePreviewFrame(): boolean {
  try {
    return !!window.frameElement?.hasAttribute("data-alpharecall-site-preview");
  } catch {
    // A cross-origin parent: never the editor, which shares the site's origin.
    return false;
  }
}

export function startLauncher(options: LauncherOptions = {}): LauncherHandle | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chat = (window as any).AlphaRecallChat;
  const root = document.getElementById(ROOT_ID);
  if (!chat || !root || root.hasAttribute("data-ar-launcher") || root.hasAttribute("data-ar-app")) return null;
  // The widget editor shows this page in a frame behind its own preview widget.
  if (inSitePreviewFrame()) return null;
  root.setAttribute("data-ar-launcher", "");
  const config: Config = chat.config && typeof chat.config === "object" ? chat.config : {};
  // Every page view, not only one that loads the app (kanban xx35yraqlmko): what the browser keeps is gone
  // once it is older than the site's retention (90 days at most), and an expired "left open" never reopens it.
  expireWidgetStorage((config as { storageRetentionDays?: unknown }).storageRetentionDays);
  const boot: WidgetBoot = widgetBoot();
  boot.startedAt = typeof performance !== "undefined" ? performance.now() : 0;
  const urls = appAssetUrls(config, options.scriptSrc, options.appVersion);
  const fontUrl = fontUrlFor(urls.css);
  document.body.classList.add("ar-chat-host");
  injectLauncherStyles(urls.css);

  // chat.css belongs to the app: fetched with it (interest, a click, the invite, a restore), never to
  // draw the button.
  let cssReady: Promise<void> | null = null;
  const loadAppCss = () => cssReady ??= loadStylesheet(urls.css).catch((error) => {
    console.error("[AlphaRecall]", error);
  });
  let button: HTMLButtonElement | null = null;
  let motion: ReturnType<typeof startLauncherMotion> | null = null;
  let reason: string | null = null;
  let pending: Promise<void> | null = null;
  let loadFailed = false;
  let failure: HTMLElement | null = null;

  // Only to a visitor who asked for the chat: a load started by hover or the invite fails quietly.
  const tellFailure = () => {
    if (loadFailed && boot.open && button && !failure) failure = showLoadFailure(button, config, chat.language);
  };
  const failLoad = () => {
    loadFailed = true;
    button?.removeAttribute("aria-busy");
    tellFailure();
  };

  const loadApp = (why: string): Promise<void> => {
    if (pending) return pending;
    reason = why;
    loadFailed = false;
    failure?.remove();
    failure = null;
    // The chat is wanted: its session downloads alongside chat.css and the app.
    prefetchChatSession();
    if (!urls.js) {
      console.error("[AlphaRecall] chat URL unknown");
      failLoad();
      return Promise.resolve();
    }
    const src = urls.js;
    // Download alongside the stylesheet, run only once it applies: the app must not draw unstyled.
    // Not on a page in another encoding: Chrome decodes a preloaded script with the
    // page's encoding, ignoring the script's charset (the bundle is UTF-8).
    if (document.characterSet.toLowerCase() === "utf-8") hint("preload", src);
    // The panel's text is in Manrope: fetch it with the app, not once the panel first draws text.
    if (fontUrl) hint("preload", fontUrl, "font");
    pending = loadAppCss()
      .then(() => {
        if (motion) boot.motionPlayed = motion.played();
        return injectScript(src);
      })
      .then(() => {
        motion?.dispose();
      })
      .catch((error) => {
        console.error("[AlphaRecall]", error);
        // A later click tries again.
        pending = null;
        reason = null;
        failLoad();
      });
    return pending;
  };

  // A page link asking for the chat ("alpharecall:open"), before the app answers it itself.
  window.addEventListener("alpharecall:open", (event) => {
    if (boot.mounted || widgetBoot().mounted) return;
    event.preventDefault();
    boot.open = true;
    boot.openedBy = "page";
    const active = document.activeElement;
    boot.trigger = active instanceof HTMLElement && active !== document.body && !root.contains(active) ? active : null;
    button?.setAttribute("aria-busy", "true");
    void loadApp("open-event");
  });

  const strings = chat.strings && typeof chat.strings === "object" ? chat.strings : {};
  const drawLauncher = () => {
    if (root.hasAttribute("data-ar-app")) return;
    // The host's colours are read here, in the frame that draws the button (showLauncher), not at
    // script start: detectHostTheme measures the page, which would force a style and layout pass
    // ahead of the one the frame does anyway. The app reads them again itself.
    const theme = !config.theme || config.theme === "system" ? detectHostTheme() : config.theme === "dark" ? "dark" : "light";
    applyWidgetRootTheme(root, config, theme);
    button = renderLauncher(root, config, theme, strings);
    schedulePeek(root, boot);
    const current = button;
    if (pending && boot.open) current.setAttribute("aria-busy", "true");
    // The button drawn because a chat asked for at load (a case e-mail's link) did not arrive.
    tellFailure();
    motion = startLauncherMotion(current, config.launcher_animation || config.launcherAnimation || "none", config);
    const interest = () => void loadApp("intent");
    current.addEventListener("pointerenter", interest, { once: true });
    current.addEventListener("touchstart", interest, { once: true, passive: true });
    current.addEventListener("focus", () => {
      boot.focusLauncher = true;
      void loadApp("intent");
    });
    current.addEventListener("blur", () => {
      // React removing the button blurs it too: keep the flag then, so focus moves to the new one.
      queueMicrotask(() => {
        if (current.isConnected) boot.focusLauncher = false;
      });
    });
    current.addEventListener("click", () => {
      boot.open = true;
      boot.openedBy = "launcher";
      boot.trigger = null;
      boot.focusLauncher = false;
      current.setAttribute("aria-busy", "true");
      void loadApp("click");
    });
  };

  let launcherShown = false;
  const showLauncher = () => {
    if (launcherShown) return;
    launcherShown = true;
    // Its rules are already on the page (injectLauncherStyles): the next frame, not chat.css.
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(drawLauncher);
    else window.setTimeout(drawLauncher, 0);
  };

  // The chat is on screen at load: no launcher of ours, the app draws the panel.
  // A slot hidden at this breakpoint counts as no slot, as in the app. If the
  // app fails to load (blocked, a network error), the button comes back so a
  // click can try again.
  const eager = caseLinkParam() !== null ? "case-link" : savedChatOpen() ? "restore" : findVisibleDockSlot() ? "dock" : null;
  if (eager) {
    if (eager === "case-link") {
      // The link asks for the chat as a click does: the app opens it once the token is exchanged.
      boot.open = true;
      boot.openedBy = "launcher";
    }
    const unpad = eager === "restore" ? padPageForRestoredPanel(config) : null;
    void loadApp(eager).then(() => {
      if (pending) return;
      unpad?.();
      showLauncher();
    });
    return { boot: loadApp, bootReason: () => reason, get button() { return button; } };
  }
  // A button with words draws them in Manrope: ask for the font at once, so the label does not
  // paint in the fallback face first and then change width.
  if (fontUrl && launcherParts(launcherStyleOf(config.launcherStyle), false).some((part) => part === "label" || part === "lines")) {
    hint("preload", fontUrl, "font");
  }
  showLauncher();

  // The invite needs the app, but a page nobody touches (a crawler, a speed test, a tab left in the
  // background) should not run it: start the countdown on the visitor's first sign of life. The invite
  // still shows at its delay from page load, or right away if the visitor arrives later than that.
  // A shop nudge (a product page, a cart left with something in it: lib/shop-nudge) takes the invite's place
  // on its page, at its own delay.
  const nudgeDelay = shopNudgeDelaySeconds(config);
  const delay = nudgeDelay || inviteDelaySeconds(config);
  if (nudgeDelay > 0 || (delay > 0 && inviteMayShow(config))) {
    const startedAt = Date.now();
    onFirstActivity(() => {
      const wait = delay * 1000 - INVITE_LEAD_MS - (Date.now() - startedAt);
      scheduleVisibleTimeout(() => void loadApp(nudgeDelay > 0 ? "shop-nudge" : "invite"), Math.max(0, wait));
    });
  }

  // Into the HTTP cache at an idle moment once someone is using the page, so the first open does not
  // wait on the network. Not for a page nobody touches, nor on a connection that asks to save data:
  // interest in the button (hover, touch, focus) still fetches the app ahead of the click there.
  if (urls.js && !saveDataConnection()) {
    const src = urls.js;
    onFirstActivity(() => onIdle(() => {
      if (pending) return;
      hint("prefetch", src);
      if (urls.css) hint("prefetch", urls.css, "style");
      if (fontUrl) hint("prefetch", fontUrl, "font");
    }));
  }

  return { boot: loadApp, bootReason: () => reason, get button() { return button; } };
}
