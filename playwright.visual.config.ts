import { defineConfig, devices } from "@playwright/test";

/**
 * The static visual gate: no web server, no Clerk session, no Convex.
 *
 * `playwright/visual/*.visual.spec.ts` render the app's own markup (produced
 * by a vitest bridge) under the app's own compiled stylesheet and look at it
 * in a real engine. Kept out of `playwright.config.ts` on purpose: that config
 * builds and starts the app and depends on the auth setup project, none of
 * which a static page needs.
 *
 *   npx playwright test -c playwright.visual.config.ts
 */
export default defineConfig({
  testDir: "./playwright/visual",
  testMatch: /.*\.visual\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 120_000,
  outputDir: "test-results/deal-cockpit-visual/artifacts",
  projects: [
    {
      name: "role-page-controls",
      testDir: "./playwright/tests",
      testMatch: /role-access\.visual\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], storageState: { cookies: [], origins: [] }, trace: "off", video: "off" },
    },
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    // A deal's whole line is one link stretched over it, with a button above it: prove what a
    // press hits in WebKit too (SCRUM-694 review M3), on the states with the most in them.
    { name: "webkit", testMatch: /deals-list\.visual\.spec\.ts/, grep: /deals-list (open|sold)(-details)? /, use: { ...devices["Desktop Safari"] } },
    {
      name: "audit-controls",
      testDir: "./playwright/tests",
      testMatch: ["audit-navigation-dismissal.spec.ts", "bill-of-sale-capture.spec.ts"],
      use: { ...devices["Desktop Chrome"], storageState: { cookies: [], origins: [] }, trace: "off", video: "off", screenshot: "off" },
    },
  ],
});
