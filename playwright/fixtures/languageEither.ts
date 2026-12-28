import type { Locator, Page } from "@playwright/test";

/*
 * The trusted browser runs use main's harness against the branch they test, so these work with the language button that
 * switches at one press and with the one that opens a menu of three choices.
 */

export const JORDANIAN = { code: "AR", name: "العربية (الأردن)" } as const;
export const STANDARD = { code: "فصحى", name: "العربية الفصحى" } as const;

/** The language button: by its test id, or by the code that used to be its whole name. */
export function languageControl(page: Page): Locator {
  return page
    .getByTestId("language-switcher")
    .or(page.getByRole("button", { name: new RegExp(`^(en|ar|${STANDARD.code})$`, "i") }));
}

export async function opensLanguageMenu(page: Page): Promise<boolean> {
  return (await languageControl(page).getAttribute("aria-haspopup")) === "menu";
}

export async function chooseFromLanguageMenu(page: Page, name: string): Promise<void> {
  await languageControl(page).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

/** Puts the page in Jordanian Arabic, whichever language it shows now. */
export async function switchToJordanianArabic(page: Page): Promise<void> {
  const shown = ((await languageControl(page).textContent()) ?? "").trim().toUpperCase();
  if (shown === JORDANIAN.code) return;
  if (await opensLanguageMenu(page)) return chooseFromLanguageMenu(page, JORDANIAN.name);
  if (shown !== "EN") throw new Error(`The language control shows an unknown language: ${shown}`);
  await languageControl(page).click();
}
