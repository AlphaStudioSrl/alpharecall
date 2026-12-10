/**
 * The launcher's stylesheet: the rules of the built chat.css that can apply to
 * the closed widget (src/launcher draws it before the app loads), in chat.css's
 * own order, plus the @keyframes and @font-face they use.
 *
 * Why a subset of the built file and not a hand-written copy: the launcher's
 * look then cannot drift from the app's. Each rule is kept byte for byte and in
 * the same order, so before chat.css loads the button computes exactly what it
 * does under chat.css, and once chat.css is on the page (later in <head>) every
 * rule here has a twin that wins or ties, so nothing changes at the swap.
 *
 * A rule is kept when any of its selectors could match an element of the
 * launcher's DOM (LAUNCHER_FIXTURE) in any state: an attribute selector only
 * asks for the attribute ([data-style="face"] reads [data-style]), and :not(),
 * :has() and every pseudo-class or pseudo-element are dropped before matching,
 * so all shapes, positions, themes, animations and hover/focus/busy states are
 * covered. That keeps a few rules the button never uses; it never drops one it
 * does.
 *
 * The app build (vite.config.ts) writes it, as a string module, to
 * generated/launcher-css.ts each time it writes chat.css; the
 * launcher build, which runs next, bundles it into chat.js. Commit it with the
 * rebuilt chat.css.
 * `node build-tools/launcher-css.ts` (Node 22.18 or newer) regenerates it from the current chat.css.
 */
import postcss from "postcss";
import selectorParser from "postcss-selector-parser";
import { JSDOM } from "jsdom";

/**
 * Every element the launcher draws (src/launcher/launcher.ts renderLauncher),
 * all shapes' parts in one button, inside the page's root and body as it runs.
 * Only an attribute's presence is matched, never its value, so each element
 * carries every attribute it may have (empty); classes do matter.
 */
export const LAUNCHER_FIXTURE = `<!DOCTYPE html>
<html><head></head>
<body class="ar-chat-host ar-chat-open-right ar-chat-open-left" style="">
<div id="alpharecall-chat-root" data-theme="" data-ar-launcher="" style="">
  <div class="ar-chat-shell" data-theme="" data-widget-style="" data-motion="" data-animate-messages="" data-header-style="" data-starter-layout="" data-show-avatars="" style="">
    <div class="ar-launcher-dock fixed z-[9999] bottom-0 left-0 right-0" style="">
      <button class="ar-chat-launcher" type="button" data-style="" data-animation="" data-peek="" aria-label="" aria-expanded="" aria-busy="" style="">
        ${icon("lucide lucide-message-square ar-launcher-icon")}
        <span class="ar-launcher-face" aria-hidden="true"><img src="" alt=""></span>
        <span class="ar-launcher-dot" aria-hidden="true"></span>
        <span class="ar-launcher-label">x</span>
        <span class="ar-launcher-lines"><span class="ar-launcher-label">x</span><span class="ar-launcher-sub">x</span></span>
        <span class="ar-launcher-send" aria-hidden="true">${icon("lucide lucide-arrow-up")}</span>
      </button>
    </div>
  </div>
</div>
</body></html>`;

function icon(className) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="" height="" viewBox="" fill="" stroke="" stroke-width="" stroke-linecap="" stroke-linejoin="" class="${className}" aria-hidden="true"><path d=""></path></svg>`;
}

const KEEP_PSEUDOS = new Set([":is", ":where", ":matches", ":-webkit-any", ":-moz-any"]);

/** The selector with everything state- or value-dependent removed: it matches whenever the original could. */
export function permissiveSelector(selector) {
  return selectorParser((root) => {
    root.walk((node) => {
      if (node.type === "attribute") node.replaceWith(selectorParser.attribute({ attribute: node.attribute, value: undefined, raws: {} }));
      else if (node.type === "pseudo" && !KEEP_PSEUDOS.has(node.value.toLowerCase())) node.remove();
    });
    // A compound left empty ("[data-x] .a" -> " .a") stands for any element.
    root.walk((node) => {
      if (node.type !== "selector") return;
      const nodes = node.nodes;
      const parts = [];
      let compound = [];
      for (const child of nodes) {
        if (child.type === "combinator") {
          parts.push(compound);
          parts.push(child);
          compound = [];
        } else if (child.type !== "comment") compound.push(child);
      }
      parts.push(compound);
      parts.forEach((part, index) => {
        if (!Array.isArray(part) || part.length) return;
        const universal = selectorParser.universal({ value: "*" });
        const next = parts[index + 1];
        if (next) node.insertBefore(next, universal);
        else node.append(universal);
      });
    });
  }).processSync(selector, { lossless: false });
}

/** Font family names in a font-family or font declaration. */
function familiesOf(value) {
  return value.split(",").map((part) => part.trim().replace(/^["']|["']$/g, "").toLowerCase()).filter(Boolean);
}

/**
 * @param {string} css The built chat.css.
 * @param {{ fixtures?: string[] }} [options] Documents whose elements the kept rules must cover (default: LAUNCHER_FIXTURE).
 * @returns {string} The launcher's stylesheet.
 */
export function extractLauncherCss(css: string, options: { fixtures?: string[] } = {}) {
  const documents = (options.fixtures ?? [LAUNCHER_FIXTURE]).map((html) => new JSDOM(html).window.document);
  const elements = documents.flatMap((doc) => [doc.documentElement, ...doc.documentElement.querySelectorAll("*")]);
  const cache = new Map();
  const matches = (selector) => {
    if (cache.has(selector)) return cache.get(selector);
    let result;
    try {
      const loose = permissiveSelector(selector);
      result = elements.some((element) => element.matches(loose));
    } catch {
      // A selector jsdom cannot read is kept: an extra rule costs bytes, a missing one the look.
      result = true;
    }
    cache.set(selector, result);
    return result;
  };

  const root = postcss.parse(css);
  const families = new Set();
  const animations = new Set();
  const deferred = [];

  // Rules first: keep a rule when one of its selectors can match; drop at-rule blocks left empty.
  root.walk((node) => {
    if (node.type === "rule") {
      if (node.parent?.type === "atrule" && /keyframes$/i.test(node.parent.name)) return;
      if (!node.selectors.some(matches)) {
        node.remove();
        return;
      }
      node.walkDecls((decl) => {
        const prop = decl.prop.toLowerCase();
        if (prop === "font-family") familiesOf(decl.value).forEach((family) => families.add(family));
        if (prop === "font") familiesOf(decl.value.replace(/^.*?\d[\w%.]*(\/[\w%.]+)?\s+/, "")).forEach((family) => families.add(family));
        if (prop === "animation" || prop === "animation-name" || prop === "-webkit-animation" || prop === "-webkit-animation-name") {
          for (const word of decl.value.split(/[\s,]+/)) animations.add(word);
        }
      });
    } else if (node.type === "atrule") {
      const name = node.name.toLowerCase();
      if (/keyframes$/.test(name) || name === "font-face") deferred.push(node);
      else if (!["media", "supports", "layer", "container", "document", "-moz-document"].includes(name) || !node.nodes) {
        // @charset, @import, @page, @property ...: not the launcher's.
        node.remove();
      }
    } else if (node.type === "comment") node.remove();
  });
  for (const node of deferred) {
    const name = node.name.toLowerCase();
    if (name === "font-face") {
      let family = "";
      node.walkDecls(/^font-family$/i, (decl) => { family = familiesOf(decl.value)[0] ?? ""; });
      if (!families.has(family)) node.remove();
    } else if (!animations.has(node.params.trim())) node.remove();
  }
  // Containers emptied by the passes above.
  let pruned = true;
  while (pruned) {
    pruned = false;
    root.walkAtRules((atRule) => {
      if (atRule.nodes && atRule.nodes.length === 0) {
        atRule.remove();
        pruned = true;
      }
    });
  }
  return `${root.toString().replace(/^\s+/, "").replace(/\s+$/, "")}\n`;
}

/**
 * The launcher's stylesheet as an ES module (generated/launcher-css.ts). A module rather than a .css
 * file: Vite and Vitest import it as plain code, where a raw CSS import is emptied under Vitest. It
 * lives outside src/ because Tailwind scans src's files for class names and the CSS text would add
 * stray utilities to chat.css. TypeScript, not .mjs: WordPress.org refuses .mjs/.cjs files in a plugin.
 */
export function launcherCssModule(css) {
  return [
    "// Generated from the built assets/css/chat.css by build-tools/launcher-css.ts, which the app build",
    "// (vite.config.ts) runs each time it writes chat.css. Do not edit: commit it with chat.css.",
    `export const LAUNCHER_CSS = ${JSON.stringify(css)};`,
    "",
  ].join("\n");
}

/**
 * Vite plugin for the app build: writes `to` (generated/launcher-css.ts) from the
 * final, minified css/chat.css of the bundle, before the launcher build bundles it into chat.js.
 * A build where it cannot find the launcher's rules fails: the button would draw unstyled.
 * @param {{ from?: string, to: string }} options `from`: the bundle's file name; `to`: an absolute path.
 * @returns {import("vite").Plugin}
 */
export function launcherStylesheet({ from = "css/chat.css", to }) {
  return {
    name: "alpharecall-launcher-stylesheet",
    apply: "build",
    async writeBundle(_options, bundle) {
      const asset = bundle[from];
      if (!asset || asset.type !== "asset") throw new Error(`launcher stylesheet: ${from} is not in the bundle`);
      const source = typeof asset.source === "string" ? asset.source : new TextDecoder().decode(asset.source);
      const css = extractLauncherCss(source);
      if (!css.includes(".ar-chat-launcher")) throw new Error("launcher stylesheet: no launcher rule found in chat.css");
      const { writeFile } = await import("node:fs/promises");
      await writeFile(to, launcherCssModule(css), "utf8");
    },
  };
}

// `node build-tools/launcher-css.ts [chat.css] [out.ts]`: regenerate from a built chat.css.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync, writeFileSync } = await import("node:fs");
  const { resolve, dirname } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const here = dirname(fileURLToPath(import.meta.url));
  const input = process.argv[2] ?? resolve(here, "../../assets/css/chat.css");
  const output = process.argv[3] ?? resolve(here, "../generated/launcher-css.ts");
  const css = extractLauncherCss(readFileSync(input, "utf8"));
  writeFileSync(output, launcherCssModule(css));
  console.log(`${output}: ${css.length} bytes of CSS`);
}
