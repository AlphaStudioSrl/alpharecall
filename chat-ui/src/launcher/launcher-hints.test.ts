import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fontUrlFor, hint, saveDataConnection, startLauncher } from "@/launcher/launcher";

const APP_URL = "https://site.test/wp-content/plugins/alpharecall/assets/js/chat-app.js?ver=11";
const CSS_URL = "https://site.test/wp-content/plugins/alpharecall/assets/css/chat.css?ver=12";
const FONT_URL = "https://site.test/wp-content/plugins/alpharecall/assets/assets/manrope-latin-wght-normal.woff2";

const links = (rel: string) => Array.from(document.head.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`));
const chatLink = () => document.head.querySelector<HTMLLinkElement>('link[data-alpharecall="chat-css"]')!;
const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));

function setConnection(value: unknown) {
  Object.defineProperty(navigator, "connection", { configurable: true, value });
}

function setup(config: Record<string, unknown> = {}) {
  (window as any).AlphaRecallChat = {
    restUrl: "https://site.test/wp-json/alpharecall/v1", streamUrl: "",
    config: { motionStyle: "none", appUrl: APP_URL, appCssUrl: CSS_URL, ...config },
  };
  const root = document.createElement("div");
  root.id = "alpharecall-chat-root";
  document.body.appendChild(root);
  return root;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener() {}, removeEventListener() {} });
  setConnection(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  delete (window as any).AlphaRecallChat;
  setConnection(undefined);
});

describe("launcher hints", () => {
  it("names the font exactly as chat.css does: next to the stylesheet, without its query string", () => {
    expect(fontUrlFor(CSS_URL)).toBe(FONT_URL);
    expect(fontUrlFor(null)).toBeNull();
  });

  it("asks for a file once, whether it was prefetched or preloaded first", () => {
    hint("prefetch", APP_URL);
    hint("preload", APP_URL);
    expect(links("prefetch").length).toBe(1);
    expect(links("preload").length).toBe(0);
  });

  it("marks a font hint as a CORS woff2 request", () => {
    hint("preload", FONT_URL, "font");
    const [link] = links("preload");
    expect(link.as).toBe("font");
    expect(link.type).toBe("font/woff2");
    expect(link.crossOrigin).toBe("anonymous");
  });

  it("reads Save-Data and 2G as a reason not to fetch ahead", () => {
    expect(saveDataConnection()).toBe(false);
    setConnection({ saveData: true, effectiveType: "4g" });
    expect(saveDataConnection()).toBe(true);
    setConnection({ saveData: false, effectiveType: "2g" });
    expect(saveDataConnection()).toBe(true);
    setConnection({ saveData: false, effectiveType: "4g" });
    expect(saveDataConnection()).toBe(false);
  });
});

describe("launcher prefetch", () => {
  it("prefetches the app only once the visitor shows activity", () => {
    vi.useFakeTimers();
    // The bare icon: no font preload at start, so the idle prefetch asks for the font too.
    setup({ launcherStyle: "face" });
    startLauncher();
    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(10_000);
    expect(links("prefetch").length).toBe(0);
    window.dispatchEvent(new Event("pointermove"));
    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(10_000);
    // chat.css is the app's now (the button has its own rules): it comes with the app's prefetch.
    expect(links("prefetch").map((link) => [link.href, link.as])).toEqual([[APP_URL, "script"], [CSS_URL, "style"], [FONT_URL, "font"]]);
  });

  it("does not prefetch on a connection that asks to save data", () => {
    vi.useFakeTimers();
    setConnection({ saveData: true });
    setup();
    startLauncher();
    window.dispatchEvent(new Event("pointermove"));
    window.dispatchEvent(new Event("load"));
    vi.advanceTimersByTime(10_000);
    expect(links("prefetch").length).toBe(0);
  });

  it("preloads the font with the stylesheet for a button with words, not for the bare icon", () => {
    setup({ launcherStyle: "ask-bar" });
    startLauncher();
    expect(links("preload").map((link) => link.href)).toEqual([FONT_URL]);

    document.head.innerHTML = "";
    document.body.innerHTML = "";
    delete (window as any).AlphaRecallChat;
    setup({ launcherStyle: "face" });
    startLauncher();
    expect(links("preload").length).toBe(0);
  });

  it("preloads the font with the app", async () => {
    const root = setup({ launcherStyle: "face" });
    startLauncher();
    await frame();
    root.querySelector<HTMLButtonElement>(".ar-chat-launcher")!.dispatchEvent(new Event("pointerenter"));
    expect(links("preload").map((link) => link.href)).toEqual([APP_URL, FONT_URL]);
    expect(chatLink().href).toBe(CSS_URL);
  });

  it("reads the host theme when it draws the button (the next frame), not at start", async () => {
    const root = setup({ theme: "dark" });
    startLauncher();
    expect(root.hasAttribute("data-theme")).toBe(false);
    await frame();
    expect(root.getAttribute("data-theme")).toBe("dark");
  });
});
