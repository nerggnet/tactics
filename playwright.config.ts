// End-to-end tests (e2e/): the production build, served by `vite preview`, played in a real
// browser. Locally set E2E_BROWSER to a Chromium-based browser's executable (or run
// `npx playwright install chromium`); CI installs Playwright's Chromium.
import { defineConfig, devices } from "@playwright/test";

const executablePath = process.env.E2E_BROWSER;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  timeout: 60_000,
  use: {
    baseURL: "http://localhost:4174",
    trace: "retain-on-failure",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 960, height: 640 } }, testIgnore: /touch\.spec/ },
    { name: "phone", use: { ...devices["Pixel 7"] }, testMatch: /touch\.spec/ },
  ],
  webServer: {
    command: "npm run build && npx vite preview --port 4174 --strictPort",
    url: "http://localhost:4174",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
