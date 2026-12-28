import { test, expect } from "@playwright/test";
import {
  JORDANIAN,
  LANGUAGE_TEST_ID,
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
    const jordanianText = page.getByPlaceholder("ابحث عن صفحة", { exact: true }).first();
    await expect(jordanianText).toBeVisible();

    // A build from before the menu has no test id on its button and no second Arabic wording.
    if ((await page.getByTestId(LANGUAGE_TEST_ID).count()) === 0) {
      test.info().annotations.push({
        type: "not run",
        description: "Standard Arabic: this build has the one-press language button, without the menu.",
      });
      return;
    }
    expect(await opensLanguageMenu(page), "the language button opens a menu").toBe(true);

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
