import { defineConfig } from "@playwright/test";
import base from "./playwright.config";
import { APPROVER_AUTH_FILE } from "./playwright/utils";

/**
 * SCRUM-1151 step 3, part 4. Started by `scripts/verify/run.mjs`, once per role, against a candidate
 * that is already running. No retry, and no recording: a trace or video would hold the signed-in session.
 *
 * It neither signs in nor starts an app. The caller signs both seats in against trusted code before the
 * candidate starts, so no password is ever typed into a candidate page (as in the role audit).
 */
export default defineConfig({
  ...base,
  testDir: "./playwright/verify",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [["line"], ["json", { outputFile: process.env.VERIFY_REPORT }]],
  use: {
    ...base.use,
    // The browser renders candidate pages: it gets none of the runner's variables.
    launchOptions: {
      ...base.use?.launchOptions,
      env: { HOME: process.env.HOME, LANG: process.env.LANG, PATH: process.env.PATH },
    },
    trace: "off",
    video: "off",
    screenshot: "off",
    timezoneId: "Asia/Amman",
    locale: "en-US",
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [{ name: "verify", use: { browserName: "chromium", storageState: APPROVER_AUTH_FILE } }],
  webServer: undefined,
});
