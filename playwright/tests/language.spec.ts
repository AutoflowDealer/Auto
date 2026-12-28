import { test, expect } from "@playwright/test";
import {
  JORDANIAN,
  JORDANIAN_TEXT,
  LANGUAGE_TEST_ID,
  STANDARD,
  chooseFromLanguageMenu,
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
    const control = page.getByTestId(LANGUAGE_TEST_ID);
    const html = page.locator("html");
    await expect(control).toHaveText("EN");
    await expect(control).toHaveAttribute("aria-haspopup", "menu");

    await switchToJordanianArabic(page);

    await expect(control).toHaveText(JORDANIAN.code);
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(html).toHaveAttribute("lang", "ar");
    const jordanianText = page.getByPlaceholder(JORDANIAN_TEXT, { exact: true }).first();
    await expect(jordanianText).toBeVisible();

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
    await expect(jordanianText).toBeVisible();
    await expect(standardText).toBeHidden();
    await expect(html).toHaveAttribute("dir", "rtl");
    await expect(html).toHaveAttribute("lang", "ar");
  });
});
