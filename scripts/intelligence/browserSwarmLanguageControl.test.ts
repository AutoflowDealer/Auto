import type { Page } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { JORDANIAN, LanguageNotAppliedError, STANDARD, switchToJordanianArabic } from "../../playwright/fixtures/languageEither";
import { documentIn, makeLanguageControl, withFastClock, type LanguageButton } from "./browserSwarmLanguageControlFixture";

/** The helper gives up after 10 s of waiting for the button; one poll more is allowed for. */
const GIVES_UP_WITHIN_MS = 10_100;

/** A page that has nothing but the language button. */
function pageWith(options: LanguageButton) {
  const document = documentIn(options);
  const language = makeLanguageControl(options, document);
  const page = {
    getByTestId: language.byTestId,
    getByRole: (role: string, { name }: { name: string | RegExp }) =>
      role === "button" ? language.byName(name as RegExp) : { click: () => language.choose(String(name)) },
  } as unknown as Page;
  return { page, language, document };
}

describe("switchToJordanianArabic", () => {
  it("presses today's button, whose text is in small letters, once", async () => {
    const { page, language, document } = pageWith({ build: "one-press", code: "EN" });

    await switchToJordanianArabic(page);

    expect(language.button.click).toHaveBeenCalledTimes(1);
    expect(document).toEqual({ lang: "ar", dir: "rtl" });
  });

  it("does not take the AR of a button that is still loading Standard Arabic for Jordanian Arabic", async () => {
    const { page, language } = pageWith({ build: "named-menu", code: STANDARD.code, busyLooks: 5 });

    await switchToJordanianArabic(page);

    expect(language.choose.mock.calls).toEqual([[JORDANIAN.name]]);
    expect(await language.button.textContent()).toBe(JORDANIAN.code);
  });

  it("fails when the button never finishes loading", async () => {
    const { page, language } = pageWith({ build: "named-menu", code: STANDARD.code, busyLooks: Infinity });

    await expect(withFastClock(GIVES_UP_WITHIN_MS, () => switchToJordanianArabic(page))).rejects.toThrow(/never finished loading/);
    expect(language.button.click).not.toHaveBeenCalled();
  });

  // Both wordings are ar/rtl, so the document alone cannot show that nothing happened.
  it("fails when the Jordanian choice changes nothing", async () => {
    const { page, language, document } = pageWith({ build: "named-menu", code: STANDARD.code, fault: "choice does nothing" });

    const failure = await withFastClock(GIVES_UP_WITHIN_MS, () => switchToJordanianArabic(page)).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(LanguageNotAppliedError);
    expect(String(failure)).toContain(`still shows ${STANDARD.code}`);
    expect(language.choose).toHaveBeenCalledTimes(1);
    expect(document).toEqual({ lang: "ar", dir: "rtl" });
  });

  it("fails when one press on today's button changes nothing", async () => {
    const { page } = pageWith({ build: "one-press", code: "EN", fault: "press does nothing" });

    await expect(withFastClock(GIVES_UP_WITHIN_MS, () => switchToJordanianArabic(page))).rejects.toThrow(LanguageNotAppliedError);
  });

  it("stops at a menu button that shows an unknown language, and opens nothing", async () => {
    const { page, language } = pageWith({ build: "named-menu", code: "FR" });

    await expect(switchToJordanianArabic(page)).rejects.toThrow(/unknown language: FR/);
    expect(language.button.click).not.toHaveBeenCalled();
  });

  // Today's button is found by its text alone, so one with an unknown text is a button that is not there.
  it("does not find a one-press button that shows an unknown language, and presses nothing", async () => {
    const { page, language } = pageWith({ build: "one-press", code: "FR" });

    await expect(switchToJordanianArabic(page)).rejects.toThrow(/Timeout exceeded/);
    expect(language.button.click).not.toHaveBeenCalled();
  });
});
