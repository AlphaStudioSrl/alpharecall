import path from "node:path";
import { build, type InlineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import {
  CARD_BUNDLES,
  CARD_SHARED_GLOBAL,
  CARD_SHARED_MODULES,
  type CardBundleName,
} from "../src/lib/card-bundle-shared";
import { recordBundleContents } from "./record-bundle-contents";
import { normalizeGeneratedAssets } from "./normalize-generated-assets";

/**
 * The chat cards' heavy parts as their own scripts: assets/js/chat-card-chart.js
 * (Recharts) and chat-card-map.js (Leaflet, leaflet.css). chat-app.js is an
 * IIFE, which inlines every dynamic import, so each part is a separate IIFE
 * build that registers its component on window.AlphaRecallChatCards; the chat
 * injects it the first time a card needs it (src/lib/card-bundles-script.ts).
 * React and a few helpers are taken from chat-app.js through
 * window.AlphaRecallChatShared (CARD_SHARED_MODULES), never bundled twice.
 */

const ROOT = path.resolve(__dirname, "..");

const isShared = (id: string): id is keyof typeof CARD_SHARED_MODULES =>
  Object.prototype.hasOwnProperty.call(CARD_SHARED_MODULES, id);

/** A second React (or react-dom) in a card bundle would break every hook: fail the build instead. */
function guardSharedCopies(name: string): Plugin {
  return {
    name: "alpharecall-card-bundle-guard",
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === "asset" && file.fileName.endsWith(".css")) {
          this.error(`card bundle ${name}: emits ${file.fileName}; card styles belong in chat.css or a ?inline import`);
        }
        if (file.type !== "chunk") continue;
        for (const id of Object.keys(file.modules)) {
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            this.error(`card bundle ${name}: bundles ${id}; import it by a CARD_SHARED_MODULES specifier`);
          }
        }
      }
    },
  };
}

export function cardBundleConfig(
  name: CardBundleName,
  { outDir = path.resolve(ROOT, "../assets"), record = true }: { outDir?: string; record?: boolean } = {},
): InlineConfig {
  const bundle = CARD_BUNDLES[name];
  return {
    configFile: false,
    root: ROOT,
    base: "./",
    logLevel: "warn",
    plugins: [
      react(),
      guardSharedCopies(name),
      ...(record
        ? [
            recordBundleContents(bundle.file.replace(/\.js$/, "")),
            normalizeGeneratedAssets(path.join(outDir, "js", bundle.file)),
          ]
        : []),
    ],
    resolve: {
      alias: { "@": path.resolve(ROOT, "src") },
    },
    build: {
      modulePreload: false,
      outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      rolldownOptions: {
        external: (id) => isShared(id),
        transform: {
          define: { "import.meta": "{}" },
        },
        input: path.resolve(ROOT, bundle.entry),
        output: {
          format: "iife",
          entryFileNames: `js/${bundle.file}`,
          globals: (id) => (isShared(id) ? `${CARD_SHARED_GLOBAL}.${CARD_SHARED_MODULES[id]}` : id),
        },
      },
    },
  };
}

/** Builds every card bundle after the chat bundle (vite.config.ts). */
export function buildCardBundles(): Plugin {
  return {
    name: "alpharecall-card-bundles",
    apply: "build",
    async closeBundle() {
      for (const name of Object.keys(CARD_BUNDLES) as CardBundleName[]) {
        await build(cardBundleConfig(name));
      }
    },
  };
}
