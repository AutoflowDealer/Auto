import { test, expect } from "@playwright/test";
import {
  JORDANIAN,
  STANDARD,
  chooseFromLanguageMenu,
  languageControl,
  opensLanguageMenu,
  switchToJordanianArabic,
} from "../fixtures/languageEither";

test.describe("language switcher", () => {
  test("switching to Arabic flips the document to RTL", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL(
      /\/[^/]+\/(dashboard|sales|leads|accounting)(\?.*)?$/,
    );

    // The saved auth storageState forces English (autoflow-locale=en), so we
    // start on "EN" and switch to Arabic.
    const control = languageControl(page);
    const html = page.locator("html");
    await expect(control).toHaveText(/^en$/i);

    await switchToJordanianArabic(page);

    await expect(control).toHaveText(/^ar$/i);
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(html).toHaveAttribute("lang", "ar");
    await expect(page.getByPlaceholder("ابحث عن صفحة", { exact: true }).first()).toBeVisible();

    // A build from before the menu has no second Arabic wording.
    if (!(await opensLanguageMenu(page))) return;

    await chooseFromLanguageMenu(page, STANDARD.name);
    const standardText = page.getByPlaceholder("البحث عن صفحة", { exact: true }).first();
    await expect(control).toHaveText(STANDARD.code);
    await expect(standardText).toBeVisible();
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(html).toHaveAttribute("lang", "ar");

    // The choice is still there on the next visit, and can be left again.
    await page.reload();
    await expect(control).toHaveText(STANDARD.code);
    await expect(standardText).toBeVisible();
    await switchToJordanianArabic(page);
    await expect(control).toHaveText(JORDANIAN.code);
    await expect(standardText).toBeHidden();
  });
});
