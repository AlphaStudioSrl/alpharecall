/**
 * The page's part of the widget (assets/js/chat.js): a few KB with no React.
 *
 * It draws the launcher exactly as the app draws it (same DOM, classes and
 * inline styles, styled by assets/css/chat.css, which it loads without
 * blocking the page) and loads the app (assets/js/chat-app.js, src/main.tsx)
 * only when it is wanted:
 *
 * - right away when the chat must be on screen at load: the chat was left open
 *   (restored after a reload) or the page has a slot (data-alpharecall-dock);
 * - shortly before the invite (config.autoOpenDelay) is due, when it can show and the visitor has
 *   moved, scrolled, touched or typed (a page nobody uses never runs the app);
 * - on the visitor's first sign of interest in the launcher (pointer over it,
 *   touch, keyboard focus), so it is usually ready by the click;
 * - on a click, or an "alpharecall:open" event from the page: the app then
 *   opens the chat as soon as it mounts (window.AlphaRecallChat.boot).
 *
 * While the page is idle the app is only fetched into the cache (prefetch),
 * never run: running it costs the main thread, which is what this split saves.
 * React's first commit replaces the launcher with its own identical one.
 */
import { findDockSlot } from "@/lib/dock-slot-find";
import { getGatedItem } from "@/lib/consent-storage";
import { chatStateKey } from "@/lib/storage-expiry";
import { launcherImageUrl } from "@/lib/widget-image-urls";
import { contrastColor } from "@/lib/brand-color";
import { widgetNumber } from "@/lib/widget-numbers";
import { detectHostTheme } from "@/lib/host-theme";
import { applyWidgetRootTheme } from "@/lib/widget-root-theme";
import { inviteDelaySeconds, inviteMayShow } from "@/lib/invite-gate";
import { widgetBoot, type WidgetBoot } from "@/lib/widget-boot";
import { motionDuration, scheduleVisibleTimeout, startLauncherMotion } from "@/widget-timing";

const ROOT_ID = "alpharecall-chat-root";
/** Load the app this long before the invite is due, so it is drawn on time. */
export const INVITE_LEAD_MS = 2000;
/** A visitor's first sign of life, which starts the invite countdown. */
export const ACTIVITY_EVENTS = ["pointermove", "pointerdown", "touchstart", "keydown", "wheel", "scroll"] as const;
/** The latest the idle prefetch waits for an idle moment. */
const IDLE_TIMEOUT_MS = 4000;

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

function hint(rel: "preload" | "prefetch", href: string) {
  const known = Array.from(document.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`)).some((link) => link.href === href);
  if (known) return;
  const link = document.createElement("link");
  link.rel = rel;
  link.as = "script";
  link.href = href;
  document.head.appendChild(link);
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

/** lucide-react's MessageSquare, as the app renders it. */
function messageSquareIcon(): SVGSVGElement {
  const icon = svg("svg") as SVGSVGElement;
  const attrs: Record<string, string> = {
    xmlns: "http://www.w3.org/2000/svg", width: "24", height: "24", viewBox: "0 0 24 24", fill: "none",
    stroke: "currentColor", "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round",
    class: "lucide lucide-message-square ar-launcher-icon", "aria-hidden": "true",
  };
  for (const [name, value] of Object.entries(attrs)) icon.setAttribute(name, value);
  const path = svg("path");
  path.setAttribute("d", "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z");
  icon.appendChild(path);
  return icon;
}

/** The closed widget as ChatShell (src/app.tsx) renders it: shell, launcher dock, launcher button. */
export function renderLauncher(root: HTMLElement, config: Config, theme: string, label: string): HTMLButtonElement {
  const position = config.position === "left" ? "left" : "right";
  const widgetStyle = config.widgetStyle === "popup" ? "popup" : "sidepanel";
  const marginX = widgetNumber("marginX", config.marginX);
  const marginY = widgetNumber("marginY", config.marginY);
  const launcherStyle: string = config.launcherStyle || "pill";
  const compact = launcherStyle === "circle" || launcherStyle === "rounded-square";
  const image = launcherImageUrl(config, theme);
  const hasImage = launcherStyle !== "text-only" && isSafeImageUrl(image);
  const hasImageLabel = hasImage && !compact && !!config.launcherLabel;
  const size = compact ? 58 : 54;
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
  button.dataset.style = launcherStyle;
  button.dataset.animation = "none";
  if (hasImage) button.dataset.image = "true";
  if (hasImageLabel) button.dataset.imageLabel = "true";
  button.setAttribute("aria-label", config.launcherLabel || label);
  button.setAttribute("aria-expanded", "false");
  button.style.backgroundColor = hasImage ? "transparent" : brand;
  button.style.color = contrastColor(brand);
  button.style.borderRadius = launcherStyle === "rounded-square" ? "18px" : `${Number(config.buttonRadius || 999)}px`;
  if (compact) {
    button.style.width = `${size}px`;
    button.style.height = `${size}px`;
  }
  if (launcherStyle !== "text-only") {
    if (hasImage) {
      const frame = document.createElement("span");
      frame.className = "ar-launcher-image";
      frame.setAttribute("aria-hidden", "true");
      const img = document.createElement("img");
      img.src = image;
      img.alt = "";
      frame.appendChild(img);
      button.appendChild(frame);
    } else {
      button.appendChild(messageSquareIcon());
    }
  }
  const text = launcherStyle === "text-only" ? (config.launcherLabel || "Chat") : (!compact && config.launcherLabel) || "";
  if (text) {
    const span = document.createElement("span");
    span.className = "ar-launcher-label";
    span.textContent = text;
    button.appendChild(span);
  }

  dock.appendChild(button);
  shell.appendChild(dock);
  root.replaceChildren(shell);
  return button;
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

export function startLauncher(options: LauncherOptions = {}): LauncherHandle | null {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const chat = (window as any).AlphaRecallChat;
  const root = document.getElementById(ROOT_ID);
  if (!chat || !root || root.hasAttribute("data-ar-launcher") || root.hasAttribute("data-ar-app")) return null;
  root.setAttribute("data-ar-launcher", "");
  const config: Config = chat.config && typeof chat.config === "object" ? chat.config : {};
  const boot: WidgetBoot = widgetBoot();
  boot.startedAt = typeof performance !== "undefined" ? performance.now() : 0;
  const urls = appAssetUrls(config, options.scriptSrc, options.appVersion);
  const theme = !config.theme || config.theme === "system" ? detectHostTheme() : config.theme === "dark" ? "dark" : "light";
  applyWidgetRootTheme(root, config, theme);
  document.body.classList.add("ar-chat-host");

  const cssReady = loadStylesheet(urls.css).catch((error) => {
    console.error("[AlphaRecall]", error);
  });
  let button: HTMLButtonElement | null = null;
  let motion: ReturnType<typeof startLauncherMotion> | null = null;
  let reason: string | null = null;
  let pending: Promise<void> | null = null;

  const loadApp = (why: string): Promise<void> => {
    if (pending) return pending;
    reason = why;
    if (!urls.js) {
      console.error("[AlphaRecall] chat URL unknown");
      return Promise.resolve();
    }
    const src = urls.js;
    // Download alongside the stylesheet, run only once it applies: the app must not draw unstyled.
    // Not on a page in another encoding: Chrome decodes a preloaded script with the
    // page's encoding, ignoring the script's charset (the bundle is UTF-8).
    if (document.characterSet.toLowerCase() === "utf-8") hint("preload", src);
    pending = cssReady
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
        button?.removeAttribute("aria-busy");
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

  // The chat is on screen at load: no launcher of ours, the app draws the panel.
  if (savedChatOpen()) {
    void loadApp("restore");
    return { boot: loadApp, bootReason: () => reason, button };
  }
  if (findDockSlot()) {
    void loadApp("dock");
    return { boot: loadApp, bootReason: () => reason, button };
  }

  const label = (typeof chat.strings?.chatTab === "string" && chat.strings.chatTab) || "Chat";
  void cssReady.then(() => {
    if (root.hasAttribute("data-ar-app")) return;
    button = renderLauncher(root, config, theme, label);
    const current = button;
    if (pending && boot.open) current.setAttribute("aria-busy", "true");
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
  });

  // The invite needs the app, but a page nobody touches (a crawler, a speed test, a tab left in the
  // background) should not run it: start the countdown on the visitor's first sign of life. The invite
  // still shows at its delay from page load, or right away if the visitor arrives later than that.
  const delay = inviteDelaySeconds(config);
  if (delay > 0 && inviteMayShow(config)) {
    const startedAt = Date.now();
    const onFirstActivity = () => {
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, onFirstActivity, true);
      const wait = delay * 1000 - INVITE_LEAD_MS - (Date.now() - startedAt);
      scheduleVisibleTimeout(() => void loadApp("invite"), Math.max(0, wait));
    };
    for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onFirstActivity, { capture: true, passive: true });
  }

  // Into the HTTP cache while the page is idle, so the first open does not wait on the network.
  if (urls.js) {
    const src = urls.js;
    onIdle(() => {
      if (!pending) hint("prefetch", src);
    });
  }

  return { boot: loadApp, bootReason: () => reason, get button() { return button; } };
}
