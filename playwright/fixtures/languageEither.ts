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
/** The app shows AR until the saved language is applied, and for good when the texts of Standard Arabic failed to load. */
const SAVED_LANGUAGE_WAIT_MS = 5_000;
/** With less than this left, a page that works could not show the language in time either. */
const LEAST_TIME_MS = 2_000;
/** Room for every step to take all of its own time: with this much, only the app can make the switch fail. */
export const LANGUAGE_SWITCH_TIMEOUT_MS = 2 * SETTLE_TIMEOUT_MS + 2 * PRESS_TIMEOUT_MS;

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

/** `timeLeft` is asked before each of the two presses, so a slow first press leaves less time for the second. */
export async function chooseFromLanguageMenu(page: Page, name: string, timeLeft = () => PRESS_TIMEOUT_MS): Promise<void> {
  await press(languageControl(page), "The language button", timeLeft());
  await press(page.getByRole("menuitemradio", { name, exact: true }), `"${name}" in the language menu`, timeLeft());
}

type ShownLanguage = {
  code: string;
  busy: boolean;
  /** The other language that the page has saved while the button shows AR. */
  otherSaved: "" | "en" | "standard";
  menu: boolean;
  lang: string;
  dir: string;
  jordanianText: boolean;
};

/** Runs in the page, so that all of it is from one moment. */
function readLanguage(button: Element, jordanianText: string): ShownLanguage {
  const page = button.ownerDocument;
  const code = (button.textContent ?? "").trim().toUpperCase();
  const menu = button.getAttribute("aria-haspopup") === "menu";
  let otherSaved: ShownLanguage["otherSaved"] = "";
  try {
    const saved = page.defaultView?.localStorage;
    // The one-press build does not know the second key: a newer build may have left it.
    if (menu && saved?.getItem("autoflow-arabic") === "standard") otherSaved = "standard";
    if (saved?.getItem("autoflow-locale") === "en") otherSaved = "en";
  } catch {
    // The browser refuses the page its storage: nothing is saved, and the app works without it.
  }
  return {
    code,
    busy: button.getAttribute("aria-busy") === "true",
    otherSaved: code === "AR" ? otherSaved : "",
    menu,
    lang: page.documentElement.lang,
    dir: page.documentElement.dir,
    jordanianText: Array.from(page.querySelectorAll("input")).some(
      (field) => field.placeholder === jordanianText && field.checkVisibility({ visibilityProperty: true }),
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

const showsJordanian = ({ code, busy, otherSaved, lang, dir, jordanianText }: ShownLanguage) =>
  code === JORDANIAN.code && !busy && !otherSaved && lang === "ar" && dir === "rtl" && jordanianText;

/**
 * Puts the page in Jordanian Arabic, whichever language it shows now. Returns only once the button, the document and a
 * text of the page all show it, and gives up within `timeout`. A step that fails after `timeout` left it less than its
 * own time says nothing about the app, so that is not a LanguageNotAppliedError.
 */
export async function switchToJordanianArabic(page: Page, timeout = LANGUAGE_SWITCH_TIMEOUT_MS): Promise<void> {
  const lastStep = { cutShort: false };
  try {
    await switchWithin(page, timeout, lastStep);
  } catch (error) {
    if (!lastStep.cutShort || !(error instanceof LanguageNotAppliedError)) throw error;
    throw new Error(`The time for the language switch ran out. ${error.message}`, { cause: error });
  }
}

async function switchWithin(page: Page, timeout: number, lastStep: { cutShort: boolean }): Promise<void> {
  const end = performance.now() + timeout;
  const atMost = (wanted: number) => {
    const left = end - performance.now();
    lastStep.cutShort = left < wanted;
    return Math.max(1, Math.min(wanted, left));
  };
  const pressTime = () => atMost(PRESS_TIMEOUT_MS);
  const needTime = () => {
    if (end - performance.now() < LEAST_TIME_MS) throw new Error("Too little time is left to switch the language");
  };

  needTime();
  const savedWaitEnd = performance.now() + Math.min(SAVED_LANGUAGE_WAIT_MS, timeout / 2);
  const before = await settledLanguage(
    page,
    atMost(SETTLE_TIMEOUT_MS),
    ({ busy, otherSaved }) => !busy && (!otherSaved || performance.now() >= savedWaitEnd),
  );
  if (before === null) throw new Error("The language button could not be read");
  if (before.busy) throw new LanguageNotAppliedError("The language control never finished loading");
  if (!KNOWN_CODES.includes(before.code)) {
    throw new Error(`The language control shows an unknown language: ${before.code}`);
  }

  // AR with English saved is a page that ignores what it saved. It is left alone, and fails below.
  if (before.code !== JORDANIAN.code || before.otherSaved === "standard") {
    needTime();
    if (before.menu) await chooseFromLanguageMenu(page, JORDANIAN.name, pressTime);
    else await press(languageControl(page), "The language button", pressTime());
  }

  const after = await settledLanguage(page, atMost(SETTLE_TIMEOUT_MS), showsJordanian);
  if (after === null) throw new LanguageNotAppliedError("The language button is gone after Jordanian Arabic was chosen");
  if (!showsJordanian(after)) {
    throw new LanguageNotAppliedError(`The page is not in Jordanian Arabic, it shows ${JSON.stringify(after)}`);
  }
}
