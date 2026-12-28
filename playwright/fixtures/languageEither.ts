import { expect, type Locator, type Page } from "@playwright/test";
import { getDictionary } from "../../lib/i18n/dictionaries";

/*
 * The trusted browser runs use main's harness against the branch they test, so the helpers in this file work with the
 * language button that switches at one press and with the one that opens a menu of three choices.
 */

export const JORDANIAN = { code: "AR", name: "العربية (الأردن)" } as const;
export const STANDARD = { code: "فصحى", name: "العربية الفصحى" } as const;
/** The build with the menu gives its button this test id; the one-press build has none. */
export const LANGUAGE_TEST_ID = "language-switcher";
/** On every page of the app, in the side bar. Standard Arabic words it differently: both wordings are ar/rtl. */
export const JORDANIAN_TEXT = getDictionary("ar").NavFindPage;

const KNOWN_CODES: readonly string[] = ["EN", JORDANIAN.code, STANDARD.code];
const PRESS_TIMEOUT_MS = 5_000;
const SETTLE_TIMEOUT_MS = 10_000;
export const LANGUAGE_SWITCH_TIMEOUT_MS = 25_000;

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

const isTimeout = (error: unknown) => error instanceof Error && error.name === "TimeoutError";

async function press(target: Locator, what: string, timeout: number): Promise<void> {
  try {
    await target.click({ timeout });
  } catch (error) {
    if (!isTimeout(error)) throw error;
    throw new LanguageNotAppliedError(`${what} could not be pressed`, { cause: error });
  }
}

export async function chooseFromLanguageMenu(page: Page, name: string, timeout = PRESS_TIMEOUT_MS): Promise<void> {
  await press(languageControl(page), "The language button", timeout);
  await press(page.getByRole("menuitemradio", { name, exact: true }), `"${name}" in the language menu`, timeout);
}

type ShownLanguage = { code: string; menu: boolean; lang: string; dir: string; jordanianText: boolean };

/**
 * Runs in the page, so that all of it is from one moment. AR counts as "loading" while the button is busy, and while a
 * different saved language is not applied yet: the app shows AR meanwhile.
 */
function readLanguage(button: Element, jordanianText: string): ShownLanguage {
  const page = button.ownerDocument;
  const saved = page.defaultView?.localStorage;
  const code = (button.textContent ?? "").trim().toUpperCase();
  const busy = button.getAttribute("aria-busy") === "true";
  const otherSaved = saved?.getItem("autoflow-locale") === "en" || saved?.getItem("autoflow-arabic") === "standard";
  return {
    code: busy || (code === "AR" && otherSaved) ? "loading" : code,
    menu: button.getAttribute("aria-haspopup") === "menu",
    lang: page.documentElement.lang,
    dir: page.documentElement.dir,
    jordanianText: Array.from(page.querySelectorAll("input")).some(
      (field) => field.placeholder === jordanianText && field.getClientRects().length > 0,
    ),
  };
}

/** Reads until `accepts` takes what is shown or the time is up, and returns the last reading; null if there was none. */
async function settledLanguage(
  page: Page,
  timeout: number,
  accepts: (shown: ShownLanguage) => boolean,
): Promise<ShownLanguage | null> {
  const end = performance.now() + timeout;
  let shown = null as ShownLanguage | null;
  const settled = async () => {
    const left = end - performance.now();
    if (left <= 0) return true;
    try {
      shown = await languageControl(page).evaluate(readLanguage, JORDANIAN_TEXT, { timeout: left });
    } catch (error) {
      // A button that is gone is for the caller to judge. Any other error is a broken browser.
      if (!isTimeout(error)) throw error;
      return false;
    }
    return accepts(shown);
  };
  // `settled` ends by itself at `end`; the second more only lets it say so.
  await expect.poll(settled, { timeout: timeout + 1_000, intervals: [100] }).toBe(true);
  return shown;
}

const showsJordanian = ({ code, lang, dir, jordanianText }: ShownLanguage) =>
  code === JORDANIAN.code && lang === "ar" && dir === "rtl" && jordanianText;

/**
 * Puts the page in Jordanian Arabic, whichever language it shows now. Returns only once the button, the document and a
 * text of the page all show it, and gives up within `timeout`.
 */
export async function switchToJordanianArabic(page: Page, timeout = LANGUAGE_SWITCH_TIMEOUT_MS): Promise<void> {
  const end = performance.now() + timeout;
  const atMost = (wanted: number) => Math.max(1, Math.min(wanted, end - performance.now()));

  const before = await settledLanguage(page, atMost(SETTLE_TIMEOUT_MS), ({ code }) => code !== "loading");
  if (before === null) throw new Error("The language button could not be read");
  if (before.code === "loading") throw new LanguageNotAppliedError("The language control never finished loading");
  if (!KNOWN_CODES.includes(before.code)) {
    throw new Error(`The language control shows an unknown language: ${before.code}`);
  }

  if (before.code !== JORDANIAN.code) {
    if (before.menu) await chooseFromLanguageMenu(page, JORDANIAN.name, atMost(PRESS_TIMEOUT_MS));
    else await press(languageControl(page), "The language button", atMost(PRESS_TIMEOUT_MS));
  }

  const after = await settledLanguage(page, atMost(SETTLE_TIMEOUT_MS), showsJordanian);
  if (after === null) throw new LanguageNotAppliedError("The language button is gone after Jordanian Arabic was chosen");
  if (!showsJordanian(after)) {
    throw new LanguageNotAppliedError(
      `The page is not in Jordanian Arabic: the button still shows ${after.code}, the document is ` +
        `${after.lang}/${after.dir}, Jordanian text ${after.jordanianText ? "is" : "is not"} on screen`,
    );
  }
}
