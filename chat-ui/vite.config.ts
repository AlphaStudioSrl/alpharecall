import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";
import { recordBundleContents } from "./build-tools/record-bundle-contents";
import { normalizeGeneratedAssets } from "./build-tools/normalize-generated-assets";
import { stripTamboHostsPlugin } from "./build-tools/strip-tambo-hosts";
import { buildCardBundles } from "./build-tools/card-bundles";
// The launcher's rules of chat.css, which the launcher build (run next) inlines into chat.js.
import { launcherStylesheet } from "./build-tools/launcher-css.ts";

/**
 * The chat app (src/main.tsx): assets/js/chat-app.js and assets/css/chat.css.
 * Pages never enqueue it: the launcher (assets/js/chat.js, vite.launcher.config.ts,
 * built after this) loads both when the chat is wanted. `npm run build` runs
 * this, the launcher and the maps runtime in that order.
 */
export default defineConfig({
  // Font URLs must resolve inside the WordPress plugin, including subdirectory installs.
  base: "./",
  plugins: [
    stripTamboHostsPlugin(),
    react(),
    recordBundleContents("chat"),
    normalizeGeneratedAssets(
      path.resolve(__dirname, "../assets/js/chat-app.js"),
      path.resolve(__dirname, "../assets/css/chat.css")
    ),
    // After this bundle: assets/js/chat-card-chart.js and chat-card-map.js
    // (Recharts, Leaflet), loaded by the chat on first use (build-tools/card-bundles.ts).
    buildCardBundles(),
    launcherStylesheet({ to: path.resolve(__dirname, "generated/launcher-css.ts") }),
  ],
  resolve: {
    alias: [
      // The chart and map cards load their heavy part as a separate script in
      // this bundle (src/lib/card-bundles-script.ts); other builds import it.
      { find: /^@\/lib\/card-bundles$/, replacement: path.resolve(__dirname, "./src/lib/card-bundles-script.ts") },
      { find: "@", replacement: path.resolve(__dirname, "./src") },
    ],
  },
  css: {
    postcss: {
      plugins: [tailwindcss({ config: "./tailwind.config.ts" }), autoprefixer()],
    },
  },
  // The widget's Italian strings live with the PHP that also reads them (src/strings.ts).
  server: {
    fs: { allow: [__dirname, path.resolve(__dirname, "../includes/chat-strings-it.json")] },
  },
  build: {
    modulePreload: false,
    outDir: path.resolve(__dirname, "../assets"),
    emptyOutDir: false,
    cssCodeSplit: false,
    rolldownOptions: {
      transform: {
        define: { "import.meta": "{}" },
      },
      input: path.resolve(__dirname, "./src/main.tsx"),
      output: {
        format: "iife",
        name: "AlphaRecallChatUI",
        entryFileNames: "js/chat-app.js",
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith(".css")) {
            return "css/chat.css";
          }
          return "assets/[name][extname]";
        },
      },
    },
  },
});
