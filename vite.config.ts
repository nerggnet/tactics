import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative asset paths, so the same build works on GitHub Pages (served from
  // /tactics/), locally, and later inside the Tauri desktop shell.
  base: "./",
  // Tauri expects a fixed port and does not want Vite to clear its output.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  plugins: [
    // A service worker that keeps the game (with its art and music) for offline play on the
    // web. Registered by src/platform/updates.ts, which also offers new versions; the
    // manifest is our own (public/manifest.webmanifest).
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      manifest: false,
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,mp3,ogg,wav,webmanifest,woff2}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    include: ["src/**/*.test.ts"],
  },
});
