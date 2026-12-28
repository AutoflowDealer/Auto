import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { LanguageNotAppliedError, STANDARD, switchToJordanianArabic } from "../../playwright/fixtures/languageEither";
import { documentIn, makeLanguageControl, withFastClock, type LanguageButton } from "./browserSwarmLanguageControlFixture";

/** The helper gives up after 10 s of waiting for the button; two polls more are allowed for. */
const GIVES_UP_WITHIN_MS = 10_200;

/** A page that has nothing but the language button and one text. */
function pageWith(options: LanguageButton) {
  const document = documentIn(options);
  const language = makeLanguageControl(options, document);
  const page = {
    getByTestId: language.byTestId,
    getByRole: (role: string, { name }: { name: string | RegExp }) =>
      role === "button"
        ? language.byName(name as RegExp)
        : { click: (limit?: { timeout?: number }) => language.choose(String(name), limit) },
  } as unknown as Page;
  return { page, language, document };
}

/** What the switch ends with on the fast clock: the error, or undefined. */
function failureOf(page: Page, timeout?: number, within = GIVES_UP_WITHIN_MS): Promise<unknown> {
  return withFastClock(within, () => switchToJordanianArabic(page, timeout)).then(
    () => undefined,
    (error: unknown) => error,
  );
}

describe("switchToJordanianArabic", () => {
  it("presses today's button, whose text is in small letters, once", async () => {
    const { page, language, document } = pageWith({ build: "one-press", code: "EN" });

    await switchToJordanianArabic(page);

    expect(language.button.click).toHaveBeenCalledTimes(1);
    expect(document).toEqual({ lang: "ar", dir: "rtl" });
  });

  it("fails when the button never finishes loading", async () => {
    const { page, language } = pageWith({ build: "named-menu", code: STANDARD.code, busyLooks: Infinity });

    const failure = await failureOf(page);

    expect(failure).toBeInstanceOf(LanguageNotAppliedError);
    expect(String(failure)).toMatch(/never finished loading/);
    expect(language.button.click).not.toHaveBeenCalled();
  });

  // Both wordings are ar/rtl, so the document alone cannot show that nothing happened.
  it("fails when the Jordanian choice changes nothing", async () => {
    const { page, language, document } = pageWith({ build: "named-menu", code: STANDARD.code, fault: "choice does nothing" });

    const failure = await failureOf(page);

    expect(failure).toBeInstanceOf(LanguageNotAppliedError);
    expect(String(failure)).toContain(`"code":"${STANDARD.code}"`);
    expect(language.choose).toHaveBeenCalledTimes(1);
    expect(document).toEqual({ lang: "ar", dir: "rtl" });
  });

  it("fails when one press on today's button changes nothing", async () => {
    const { page } = pageWith({ build: "one-press", code: "EN", fault: "press does nothing" });

    expect(await failureOf(page)).toBeInstanceOf(LanguageNotAppliedError);
  });

  it("gives up within the time it is given, and does not blame the app for that", async () => {
    const { page } = pageWith({ build: "named-menu", code: STANDARD.code, fault: "button goes after the choice" });

    const failure = await failureOf(page, 3_000, 3_200);

    expect(failure).not.toBeInstanceOf(LanguageNotAppliedError);
    expect(String(failure)).toMatch(/time for the language switch ran out/);
  });

  it("passes on an error of the browser as it is", async () => {
    const { page, language } = pageWith({ build: "named-menu", code: "EN" });
    language.button.evaluate.mockRejectedValue(new Error("Target page, context or browser has been closed"));

    const failure = await failureOf(page);

    expect(failure).not.toBeInstanceOf(LanguageNotAppliedError);
    expect(String(failure)).toMatch(/has been closed/);
  });

  it("stops at a menu button that shows an unknown language, and opens nothing", async () => {
    const { page, language } = pageWith({ build: "named-menu", code: "FR" });

    await expect(switchToJordanianArabic(page)).rejects.toThrow(/unknown language: FR/);
    expect(language.button.click).not.toHaveBeenCalled();
  });

  // Today's button is found by its text alone, so one with an unknown text is a button that is not there.
  it("does not find a one-press button that shows an unknown language, and presses nothing", async () => {
    const { page, language } = pageWith({ build: "one-press", code: "FR" });

    const failure = await failureOf(page);

    expect(failure).not.toBeInstanceOf(LanguageNotAppliedError);
    expect(String(failure)).toMatch(/could not be read/);
    expect(language.button.click).not.toHaveBeenCalled();
  });
});
