import { test, expect } from "@playwright/test";

test.describe("language switcher", () => {
  test("choosing an Arabic wording from the menu flips the document to RTL", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL(
      /\/[^/]+\/(dashboard|sales|leads|accounting)(\?.*)?$/,
    );

    // The saved auth storageState forces English (autoflow-locale=en), so we
    // start on "EN" and choose Arabic. LanguageSwitcher's accessible name is
    // just its short code — the "Switch Language" text is a tooltip (title
    // attribute), not the button's name.
    const button = page.getByRole("button", { name: /^(EN|AR|فصحى)$/ });
    await expect(button).toHaveText("EN");

    await button.click();
    await expect(page.getByRole("menuitemradio")).toHaveText(["العربية (الأردن)", "العربية الفصحى", "English"]);
    await expect(page.getByRole("menuitemradio", { name: "English" })).toBeChecked();
    await page.getByRole("menuitemradio", { name: "العربية (الأردن)" }).click();

    await expect(button).toHaveText("AR");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");

    await button.click();
    await page.getByRole("menuitemradio", { name: "العربية الفصحى" }).click();
    await expect(button).toHaveText("فصحى");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(page.locator("html")).toHaveAttribute("lang", "ar");

    // The choice is still there on the next visit.
    await page.reload();
    await expect(button).toHaveText("فصحى");
  });
});
