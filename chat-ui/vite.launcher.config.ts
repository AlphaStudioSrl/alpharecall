import { defineConfig } from "vite";
import path from "path";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { recordBundleContents } from "./build-tools/record-bundle-contents";
import { normalizeGeneratedAssets } from "./build-tools/normalize-generated-assets";

/**
 * assets/js/chat.js, the one widget script WordPress enqueues (deferred): the
 * launcher (src/launcher), no React. Built after the app (vite.config.ts) so it
 * can stamp the app's URLs with a hash of chat-app.js and chat.css: a page that
 * loads chat.js without the plugin's config.appUrl (the alpharecall.com demo)
 * still gets the matching app, and chat.js itself changes whenever the app does.
 */
const APP_FILES = ["../assets/js/chat-app.js", "../assets/css/chat.css"].map((file) => path.resolve(__dirname, file));

function appVersion(): string {
  const hash = createHash("sha256");
  for (const file of APP_FILES) {
    if (!existsSync(file)) throw new Error(`launcher build: ${file} is missing, build the app first (vite build)`);
    hash.update(readFileSync(file));
  }
  return hash.digest("hex").slice(0, 12);
}

export default defineConfig(() => ({
  plugins: [
    recordBundleContents("chat-launcher"),
    normalizeGeneratedAssets(path.resolve(__dirname, "../assets/js/chat.js")),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    modulePreload: false,
    outDir: path.resolve(__dirname, "../assets"),
    emptyOutDir: false,
    copyPublicDir: false,
    rolldownOptions: {
      transform: {
        define: { "import.meta": "{}", __AR_APP_VERSION__: JSON.stringify(appVersion()) },
      },
      input: path.resolve(__dirname, "./src/launcher/main.ts"),
      output: {
        format: "iife",
        name: "AlphaRecallChatLauncher",
        entryFileNames: "js/chat.js",
      },
    },
  },
}));
