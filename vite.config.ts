import { defineConfig } from "vitest/config";

export default defineConfig({
  // Tauri expects a fixed port and does not want Vite to clear its output.
  server: { port: 5173, strictPort: true },
  clearScreen: false,
  test: {
    include: ["src/**/*.test.ts"],
  },
});
