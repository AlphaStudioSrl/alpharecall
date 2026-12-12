import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, it } from "vitest";

/* jsdom computes no layout and ignores most of these properties, so the rules
   that keep the widget off the host page's layout are checked in the source. */
const read = (file: string) => readFileSync(resolve(__dirname, "..", file), "utf8");
const indexCss = read("index.css");
const designCss = read("widget-design.css");
const allCss = indexCss + designCss;

/** Top-level commas only: `:is(a, b) c, d` is two selectors. */
function splitSelectors(list: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of list) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else current += ch;
  }
  parts.push(current.trim());
  return parts;
}

/** Declarations of every rule whose selector list contains `selector` exactly. */
function rulesFor(css: string, selector: string): string[] {
  const out: string[] = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css))) {
    if (splitSelectors(match[1].replace(/\/\*[\s\S]*?\*\//g, "")).includes(selector)) out.push(match[2]);
  }
  return out;
}

describe("widget animations", () => {
  it("animate no layout or paint-heavy property", () => {
    const keyframes = allCss.match(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g) ?? [];
    expect(keyframes.length).toBeGreaterThan(0);
    for (const block of keyframes) {
      expect(block, block.split("{")[0]).not.toMatch(/\b(height|width|padding|margin|top|left|box-shadow)\s*:/);
    }
  });

  it("keep the launcher's legacy keyframes out of the bundle", () => {
    expect(indexCss).not.toMatch(/@keyframes ar-(pulse|bounce|wiggle|breathe|rubberBand)\b/);
    expect(indexCss).not.toMatch(/\.ar-chat-launcher\[data-animation/);
  });
});

describe("host page push (side panel)", () => {
  it("leaves the theme's body alone while the chat is closed", () => {
    const decls = rulesFor(indexCss, "body.ar-chat-host").join("\n");
    expect(decls).not.toMatch(/transition/);
    expect(decls).not.toMatch(/box-sizing/);
  });

  it("never animates the body padding", () => {
    expect(allCss).not.toMatch(/body\.ar-chat-host[^{]*\{[^}]*transition/);
    expect(allCss).not.toMatch(/transition:\s*padding/);
  });

  it("pushes the editor preview's simulated page in one step too", () => {
    expect(read("admin/components/settings/live-widget-preview.css")).not.toMatch(/transition:[^;]*padding/);
  });

  it("still pushes the page when the panel is open", () => {
    expect(rulesFor(indexCss, "body.ar-chat-host.ar-chat-open-right").join("")).toMatch(/padding-right:\s*var\(--ar-chat-panel-width\)/);
    expect(rulesFor(indexCss, "body.ar-chat-host.ar-chat-open-left").join("")).toMatch(/padding-left:\s*var\(--ar-chat-panel-width\)/);
  });
});

describe("phones", () => {
  it("anchor the full-screen panel and the sheet to the visual viewport, 0 until the app measures it", () => {
    expect(designCss).toMatch(/\.ar-chat-panel:not\(\[data-docked\]\) \{ inset: var\(--ar-vv-top, 0px\) 0 var\(--ar-vv-bottom, 0px\);/);
    expect(designCss).toMatch(/inset: calc\(max\(8px, env\(safe-area-inset-top\)\) \+ var\(--ar-vv-top, 0px\)\) 8px calc\(8px \+ var\(--ar-vv-bottom, 0px\)\) !important;/);
  });

  it("give the sheet the whole height, typing or not (kanban cax7mmar0cpr): no gap kept above it", () => {
    expect(designCss).not.toMatch(/12dvh/);
    expect(designCss).not.toMatch(/\[data-keyboard="open"\]/);
  });

  it("take taps without delay or double-tap zoom", () => {
    const decls = rulesFor(designCss, ':is(.ar-chat-shell, .lp-root) :is(button, a, [role="button"], label, summary)').join("");
    expect(decls).toMatch(/touch-action:\s*manipulation/);
    expect(decls).toMatch(/-webkit-tap-highlight-color:\s*transparent/);
  });
});

describe("composer area", () => {
  it("lays the jump-to-latest button over the thread instead of taking its height", () => {
    expect(rulesFor(designCss, ":is(.ar-chat-shell, .lp-root) .ar-composer-area").join("")).toMatch(/position:\s*relative/);
    const jump = rulesFor(designCss, ":is(.ar-chat-shell, .lp-root) .ar-jump-latest").join("");
    expect(jump).toMatch(/position:\s*absolute/);
    expect(jump).toMatch(/bottom:\s*100%/);
    expect(jump).toMatch(/left:\s*50%/);
    expect(jump).toMatch(/transform:\s*translateX\(-50%\)/);
    expect(jump).not.toMatch(/align-self/);
    // Its entrance is opacity only, and only for visitors who did not ask for less motion.
    expect(designCss).toMatch(/@keyframes ar-jump-in \{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/);
    expect(designCss).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*:is\(\.ar-chat-shell, \.lp-root\) \.ar-jump-latest \{ animation: ar-jump-in/);
  });

  it("fades the follow-ups out while the visitor types, holding visibility until the fade ends", () => {
    const hidden = rulesFor(designCss, ":is(.ar-chat-shell, .lp-root) .ar-followups[data-hidden]").join("");
    expect(hidden).toMatch(/opacity:\s*0/);
    expect(hidden).toMatch(/transition:\s*opacity \d+ms ease, visibility 0s linear \d+ms/);
    expect(rulesFor(designCss, ":is(.ar-chat-shell, .lp-root) .ar-followups").join("")).toMatch(/transition:\s*opacity \d+ms ease, visibility 0s linear 0s/);
  });
});

describe("phone scroll lock", () => {
  it("applies whenever the app sets html.ar-chat-open, not only under WordPress's 782px breakpoint", () => {
    // Top level: the rule is found outside any @media block.
    const topLevel = indexCss.replace(/@media[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");
    expect(rulesFor(topLevel, "html.ar-chat-open body").join("")).toMatch(/overflow:\s*hidden !important/);
    expect(rulesFor(topLevel, "html.ar-chat-open").join("")).toMatch(/overscroll-behavior:\s*none/);
  });

  it("keeps a drag on the dimmed page from chaining into the page", () => {
    expect(rulesFor(indexCss, ".ar-chat-overlay").join("")).toMatch(/overscroll-behavior:\s*contain/);
  });
});

describe("Chat | Domande switch", () => {
  it("reserves the selected weight's width so the tabs never shift", () => {
    const decls = rulesFor(designCss, ":is(.ar-chat-shell, .lp-root) .ar-chat-tab-label[data-label]::after").join("");
    expect(decls).toMatch(/content:\s*attr\(data-label\)/);
    expect(decls).toMatch(/visibility:\s*hidden/);
    expect(decls).toMatch(/height:\s*0/);
    const selected = rulesFor(designCss, ':is(.ar-chat-shell, .lp-root) .ar-chat-tabs button[aria-pressed="true"]').join("");
    expect(selected).toMatch(/font-weight:\s*500/);
    expect(decls).toMatch(/font-weight:\s*500/);
  });
});
