import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { VitePWA } from "vite-plugin-pwa";

const appVersion = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))
  .version as string;

const apiOrigin = process.env.API_ORIGIN ?? "http://127.0.0.1:3000";
const apiProxy = {
  "/auth": apiOrigin,
  "/me": apiOrigin,
  "/health": apiOrigin,
  "/months": apiOrigin,
  "/expense-categories": apiOrigin,
  "/investment-categories": apiOrigin,
  "/categories": apiOrigin,
  "/category-order": apiOrigin,
  "/expenses": apiOrigin,
  "/investments": apiOrigin,
  "/incomes": apiOrigin,
  "/recurrent-income": apiOrigin,
  "/month-limits": apiOrigin,
  "/month-targets": apiOrigin,
  "/opening": apiOrigin,
  "/features": apiOrigin,
  "/telegram": apiOrigin,
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  resolve: {
    alias: {
      "@finance-tracker/domain": fileURLToPath(new URL("../domain/src/index.ts", import.meta.url)),
    },
  },
  server: {
    proxy: apiProxy,
  },
  preview: {
    proxy: apiProxy,
  },
  plugins: [
    svelte(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png", "apple-touch-icon.png", "favicon.ico"],
      manifest: {
        id: "/",
        name: "Personal finance tracker",
        short_name: "Finance",
        start_url: "/",
        display: "standalone",
        background_color: "#f4f1ea",
        theme_color: "#1c1917",
        icons: [
          { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,webmanifest,svg}"],
        navigateFallback: "/index.html",
      },
    }),
  ],
});
