import { defineConfig, devices } from "@playwright/test";

// The interface, as built, in the two engines the app runs on: Chromium's (Windows) and WebKit (macOS, Linux)
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "line",
  use: { baseURL: "http://127.0.0.1:4173", viewport: { width: 1280, height: 800 }, locale: "pt-BR", trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } } },
    { name: "webkit", use: { ...devices["Desktop Safari"], viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } },
  ],
  webServer: { command: "node tests/e2e/server.mjs", url: "http://127.0.0.1:4173", reuseExistingServer: !process.env.CI },
});
