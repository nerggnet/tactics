import { readFileSync } from "node:fs";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative asset paths, so the same build works on GitHub Pages (served from
  // /tactics/), locally, and later inside the Tauri desktop shell.
  base: "./",
  // Tauri expects a fixed port and does not want Vite to clear its output.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  // The version, shown in Credits.
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync("package.json", "utf8")).version) },
  plugins: [
    // The license texts ship with the game (licenses/ next to index.html), as the font's
    // license asks; Credits points to them.
    {
      name: "licenses",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "licenses/LICENSE.txt", source: readFileSync("LICENSE", "utf8") });
        this.emitFile({ type: "asset", fileName: "licenses/LICENSE-DejaVu.txt", source: readFileSync("assets/fonts/LICENSE-DejaVu.txt", "utf8") });
      },
    },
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
