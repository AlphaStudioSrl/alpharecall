import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import postcss from "postcss";
import { afterEach, describe, expect, it } from "vitest";
// A plain ES module of the build, read here untyped.
import { extractLauncherCss, launcherCssModule, launcherStylesheet } from "../../build-tools/launcher-css";
import { LAUNCHER_CSS } from "../../generated/launcher-css";
import { injectLauncherStyles, launcherCss, renderLauncher } from "./launcher";

const CHAT_CSS = readFileSync(resolve(__dirname, "../../../assets/css/chat.css"), "utf8");
const CSS_URL = "https://site.test/wp-content/plugins/alpharecall/assets/css/chat.css?ver=12";

/** Every style rule (keyframe steps aside), as text. */
function leafRules(css: string): string[] {
  const out: string[] = [];
  postcss.parse(css).walkRules((rule) => {
    if (rule.parent?.type === "atrule" && /keyframes$/i.test((rule.parent as postcss.AtRule).name)) return;
    out.push(rule.toString());
  });
  return out;
}

afterEach(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

describe("launcher stylesheet extraction", () => {
  const sample = [
    "@font-face{font-family:Geist Variable;src:url(../assets/geist-latin.woff2)}",
    "@font-face{font-family:Other;src:url(../assets/other.woff2)}",
    ":is(.ar-chat-shell,.lp-root){--ar-brand:#111;font-family:Geist Variable,sans-serif}",
    ".ar-chat-shell[data-theme=dark]{--ar-brand:#eee}",
    ":where(#alpharecall-chat-root,.ar-chat-shell) .fixed{position:fixed}",
    ".ar-chat-shell .ar-chat-panel{opacity:0}",
    ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher[data-style=face]>svg{padding:18px}",
    ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher:hover:before{animation-play-state:paused}",
    ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher[data-animation=bounce]{animation-name:ar-launcher-bounce}",
    ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher[aria-busy=true]{cursor:progress}",
    ".ar-chat-shell [role=region][data-state=open]{height:auto}",
    "@media (prefers-reduced-motion:reduce){.ar-chat-launcher{animation:none!important}.ar-thread{scroll-behavior:auto}}",
    "@media (max-width:768px){.ar-chat-shell .ar-chat-header{padding-top:14px}}",
    "@keyframes ar-launcher-bounce{0%{transform:translateY(0)}to{transform:translateY(-6px)}}",
    "@keyframes ar-sheet-up{0%{opacity:0}to{opacity:1}}",
    "body.ar-chat-host.ar-chat-open-right{padding-right:var(--ar-chat-panel-width)}",
    "html.ar-chat-open body{overflow:hidden!important}",
  ].join("");

  it("keeps every rule that can style the closed widget, in any shape or state, byte for byte and in order", () => {
    const out = extractLauncherCss(sample);
    expect(out).toBe([
      "@font-face{font-family:Geist Variable;src:url(../assets/geist-latin.woff2)}",
      ":is(.ar-chat-shell,.lp-root){--ar-brand:#111;font-family:Geist Variable,sans-serif}",
      ".ar-chat-shell[data-theme=dark]{--ar-brand:#eee}",
      ":where(#alpharecall-chat-root,.ar-chat-shell) .fixed{position:fixed}",
      ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher[data-style=face]>svg{padding:18px}",
      ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher:hover:before{animation-play-state:paused}",
      ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher[data-animation=bounce]{animation-name:ar-launcher-bounce}",
      ":is(.ar-chat-shell,.lp-root) .ar-chat-launcher[aria-busy=true]{cursor:progress}",
      "@media (prefers-reduced-motion:reduce){.ar-chat-launcher{animation:none!important}}",
      "@keyframes ar-launcher-bounce{0%{transform:translateY(0)}to{transform:translateY(-6px)}}",
      "body.ar-chat-host.ar-chat-open-right{padding-right:var(--ar-chat-panel-width)}",
    ].join("") + "\n");
  });

  it("is up to date with the committed chat.css (the app build rewrites both)", () => {
    expect(LAUNCHER_CSS).toBe(extractLauncherCss(CHAT_CSS));
  });

  it("is a subsequence of chat.css: the same rules, in chat.css's order", () => {
    const all = leafRules(CHAT_CSS);
    let at = 0;
    for (const rule of leafRules(LAUNCHER_CSS)) {
      const found = all.indexOf(rule, at);
      expect(found, rule).toBeGreaterThanOrEqual(at);
      at = found + 1;
    }
    expect(LAUNCHER_CSS.length).toBeLessThan(CHAT_CSS.length / 5);
  });

  it("covers the DOM the launcher really draws: every shape, side, theme and state", () => {
    const configs = [
      { launcherStyle: "peek", launcherLabel: "Scrivici" },
      { launcherStyle: "face", defaultAvatarUrl: "https://cdn.test/a.webp", position: "left" },
      { launcherStyle: "face" },
      { launcherStyle: "face-line", chatbotName: "Giulia", defaultAvatarUrl: "https://cdn.test/a.webp" },
      { launcherStyle: "face-line" },
      { launcherStyle: "ask-bar", widgetStyle: "popup" },
    ];
    // Matching reads attribute names, not values: one render per shape and theme, with every state
    // the launcher sets later (the motion's data-animation, Si apre's data-peek, aria-busy on a click).
    const roots: string[] = [];
    for (const config of configs) {
      for (const theme of ["light", "dark"]) {
        const root = document.createElement("div");
        root.id = "alpharecall-chat-root";
        root.setAttribute("data-theme", theme);
        root.setAttribute("data-ar-launcher", "");
        const button = renderLauncher(root, config, theme, {});
        button.dataset.animation = "bounce";
        button.dataset.peek = "open";
        button.setAttribute("aria-busy", "true");
        roots.push(root.outerHTML);
      }
    }
    const fixtures = [`<!DOCTYPE html><html><head></head><body class="ar-chat-host ar-chat-open-right ar-chat-open-left" style="--ar-chat-panel-width: 420px">${roots.join("")}</body></html>`];
    const fromRealDom = leafRules(extractLauncherCss(CHAT_CSS, { fixtures }));
    const shipped = new Set(leafRules(LAUNCHER_CSS));
    expect(fromRealDom.length).toBeGreaterThan(20);
    for (const rule of fromRealDom) expect(shipped.has(rule), rule).toBe(true);
  });
});

describe("launcher stylesheet on the page", () => {
  it("points the font files at chat.css's folder, where they are", () => {
    const css = launcherCss("@font-face{font-family:Geist Variable;src:url(../assets/geist-latin-wght-normal.woff2)format(\"woff2\")}a{background:url(data:image/png;base64,AA==)}b{background:url(\"/abs.png\")}", CSS_URL);
    expect(css).toContain("url(https://site.test/wp-content/plugins/alpharecall/assets/assets/geist-latin-wght-normal.woff2)");
    expect(css).toContain("url(data:image/png;base64,AA==)");
    expect(css).toContain('url("/abs.png")');
    // Without chat.css's address the fonts cannot be found: left out, the rest kept.
    expect(launcherCss("@font-face{src:url(../a.woff2)}a{color:red}", null)).toBe("a{color:red}");
  });

  it("injects its rules once, at the end of <head>", () => {
    const first = injectLauncherStyles(CSS_URL);
    expect(injectLauncherStyles(CSS_URL)).toBe(first);
    expect(document.head.querySelectorAll('style[data-alpharecall="launcher-css"]').length).toBe(1);
    expect(document.head.lastElementChild).toBe(first);
    expect(first.textContent).toContain(".ar-chat-launcher");
    expect(first.textContent).not.toContain("url(../assets/");
  });
});

describe("app build plugin", () => {
  let dir = "";
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = "";
  });

  it("writes the module from the bundle's chat.css, and fails the build without launcher rules", async () => {
    dir = mkdtempSync(join(tmpdir(), "launcher-css-"));
    const to = join(dir, "launcher-css.ts");
    const plugin = launcherStylesheet({ to });
    const css = ".ar-chat-shell .ar-chat-launcher{color:red}.ar-chat-shell .ar-chat-panel{color:blue}";
    await plugin.writeBundle({}, { "css/chat.css": { type: "asset", source: css } });
    const written = readFileSync(to, "utf8");
    expect(written).toBe(launcherCssModule(".ar-chat-shell .ar-chat-launcher{color:red}\n"));
    expect(written).toContain('export const LAUNCHER_CSS = ".ar-chat-shell .ar-chat-launcher{color:red}\\n";');

    await expect(plugin.writeBundle({}, {})).rejects.toThrow(/not in the bundle/);
    await expect(plugin.writeBundle({}, { "css/chat.css": { type: "asset", source: ".x{color:red}" } })).rejects.toThrow(/no launcher rule/);
  });
});
