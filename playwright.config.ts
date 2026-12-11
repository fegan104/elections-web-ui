import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end UI tests. They run against the static export in `out/` (run `npm run build` first,
 * or use `npm run test:ui`). Every call to the elections API and to Firebase Auth is mocked in
 * the browser, so no backend or network access is needed.
 */
export default defineConfig({
  testDir: "./ui-tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: "http://localhost:3100",
    trace: "off",
    // The app's service worker would answer requests before the per-test mocks see them.
    // ui-tests/pwa.spec.ts turns it back on to test the service worker itself.
    serviceWorkers: "block",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    command: "node ui-tests/support/serve-static.mjs out 3100",
    url: "http://localhost:3100",
    reuseExistingServer: !process.env.CI,
  },
});
