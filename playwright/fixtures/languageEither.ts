import { expect, type Locator, type Page } from "@playwright/test";

/*
 * The trusted browser runs use main's harness against the branch they test, so the helpers in this file work with the
 * language button that switches at one press and with the one that opens a menu of three choices.
 */

export const JORDANIAN = { code: "AR", name: "العربية (الأردن)" } as const;
export const STANDARD = { code: "فصحى", name: "العربية الفصحى" } as const;
/** The build with the menu gives its button this test id; the one-press build has none. */
export const LANGUAGE_TEST_ID = "language-switcher";

const KNOWN_CODES: readonly string[] = ["EN", JORDANIAN.code, STANDARD.code];
const MENU_ITEM_TIMEOUT_MS = 5_000;
const READ_TIMEOUT_MS = 5_000;
const SETTLE_TIMEOUT_MS = 10_000;

/** The app was asked for a language and did not show it: a fault of the app, not of the harness. */
export class LanguageNotAppliedError extends Error {
  override name = "LanguageNotAppliedError";
}

/** The language button: by its test id, or by the code that used to be its whole name. */
export function languageControl(page: Page): Locator {
  return page
    .getByTestId(LANGUAGE_TEST_ID)
    .or(page.getByRole("button", { name: new RegExp(`^(en|ar|${STANDARD.code})$`, "i") }));
}

export async function opensLanguageMenu(page: Page): Promise<boolean> {
  return (await languageControl(page).getAttribute("aria-haspopup")) === "menu";
}

export async function chooseFromLanguageMenu(page: Page, name: string): Promise<void> {
  await languageControl(page).click();
  try {
    await page.getByRole("menuitemradio", { name, exact: true }).click({ timeout: MENU_ITEM_TIMEOUT_MS });
  } catch (error) {
    if (!(error instanceof Error && error.name === "TimeoutError")) throw error;
    throw new LanguageNotAppliedError(`The language menu offered no "${name}" to press`, { cause: error });
  }
}

/**
 * Waits until the button shows a language `accepts` takes, and returns the last one read. A button that is still loading
 * a saved wording shows AR meanwhile, so nothing it shows counts while it is busy: that reads as "loading".
 */
async function settledLanguage(page: Page, accepts: (code: string) => boolean): Promise<string> {
  let shown = "loading";
  let readFailure: unknown;
  const settled = async () => {
    try {
      const control = languageControl(page);
      const busy = (await control.getAttribute("aria-busy", { timeout: READ_TIMEOUT_MS })) === "true";
      shown = busy ? "loading" : ((await control.textContent({ timeout: READ_TIMEOUT_MS })) ?? "").trim().toUpperCase();
      return !busy && accepts(shown);
    } catch (error) {
      readFailure = error;
      throw error;
    }
  };
  try {
    await expect.poll(settled, { timeout: SETTLE_TIMEOUT_MS, intervals: [100] }).toBe(true);
  } catch (error) {
    // A button that cannot be read is the harness's problem; one that never settles is the caller's to judge.
    if (readFailure !== undefined) throw error;
  }
  return shown;
}

/** Puts the page in Jordanian Arabic, whichever language it shows now, and returns only once the button shows it. */
export async function switchToJordanianArabic(page: Page): Promise<void> {
  const before = await settledLanguage(page, () => true);
  if (before === JORDANIAN.code) return;
  if (before === "loading") throw new LanguageNotAppliedError("The language control never finished loading");
  if (!KNOWN_CODES.includes(before)) throw new Error(`The language control shows an unknown language: ${before}`);

  if (await opensLanguageMenu(page)) await chooseFromLanguageMenu(page, JORDANIAN.name);
  else await languageControl(page).click();

  const after = await settledLanguage(page, (code) => code === JORDANIAN.code);
  if (after !== JORDANIAN.code) {
    throw new LanguageNotAppliedError(`The language control still shows ${after} after Jordanian Arabic was chosen`);
  }
}
