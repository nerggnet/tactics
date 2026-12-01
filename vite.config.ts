import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative asset paths, so the same build works on GitHub Pages (served from
  // /tactics/), locally, and later inside the Tauri desktop shell.
  base: "./",
  // Tauri expects a fixed port and does not want Vite to clear its output.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  test: {
    include: ["src/**/*.test.ts"],
  },
});
