import { expect, test, type Page } from "@playwright/test";
import { scrollAuditContent } from "./scroll";

/** Navigation interaction is not evidence that the drawer has disappeared. */
export async function dismissAuditNavigation(page: Page, timeout = 5_000): Promise<void> {
  const drawer = page.getByRole("dialog", { includeHidden: true });
  await expect(drawer).toBeVisible({ timeout });
  await page.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0, { timeout });
}

/**
 * Visible screen readiness only; never proves data completeness or accounting.
 * The screen check prints the title of the step that failed in a public log: keep the titles fixed text.
 */
export async function requireReadyScreen(page: Page, timeout = 15_000, expectedPath?: string): Promise<void> {
  const atExpectedPath = async () => {
    if (expectedPath === undefined) return;
    await test.step("the browser is at the expected address", () =>
      expect(page).toHaveURL((url) => url.pathname === expectedPath, { timeout }));
  };
  await atExpectedPath();
  const main = page.locator("main");
  await test.step("the screen has a main area", () => expect(main).toBeVisible({ timeout }));
  const attemptTimeout = Math.min(timeout, 250);
  // Retry the traversal too: rows can arrive after an earlier pass completed.
  // https://playwright.dev/docs/test-assertions#expecttopass
  await test.step("loading has ended", () => expect(async () => {
    await main.evaluate(scrollAuditContent);
    await expect(main).not.toHaveAttribute("aria-busy", "true", { timeout: attemptTimeout });
    await expect(main).not.toHaveAttribute("data-loading", "true", { timeout: attemptTimeout });
    // These states are rendered by the audited pages and their shared guards.
    // Their absence measures visible loading completion, not query completeness.
    await expect(main.locator('[aria-busy="true"], [data-loading="true"], .animate-spin, .animate-pulse, [data-slot="skeleton"]'))
      .toHaveCount(0, { timeout: attemptTimeout });
    // textContent can concatenate a preceding table cell with this message, so
    // a leading word boundary would miss "Old rowLoading customers...".
    await expect(main).not.toContainText(/(?:Loading|Searching|Fetching|Checking readiness)\b|Please wait|جار(?:ي|ٍ)\s+(?:تحميل|التحميل|البحث|فحص)/iu, { timeout: attemptTimeout });
  }).toPass({ timeout }));
  await test.step("the main area has text", () => expect(main).not.toHaveText(/^\s*$/, { timeout }));
  // A heading alone is insufficient: require content or an actionable/empty
  // state surface, rather than only the shell around an unresolved query.
  await test.step("the main area has content or a marked empty state", () =>
    expect(main.locator('table, form, button, input, select, textarea, a[href], [role="tablist"], [data-testid]'))
      .not.toHaveCount(0, { timeout }));
  await test.step("the screen shows no error text", async () => {
    expect(await main.innerText()).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]|Something went wrong|Application error|حدث خطأ ما/);
    // The deals page says in its own place that its list failed, with a retry button beside it.
    expect(await main.innerText()).not.toMatch(/The (?:deals|sales) could not be loaded|ما قدرنا نجيب (?:الصفقات|البيوع)/);
  });
  await atExpectedPath();
}
