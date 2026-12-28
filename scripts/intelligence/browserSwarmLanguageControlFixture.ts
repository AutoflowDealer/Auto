import { vi } from "vitest";
import { JORDANIAN, STANDARD } from "../../playwright/fixtures/languageEither";

/** "one-press" switches at once; "menu" opens the choices; "named-menu" also has a full name, so only its test id finds it. */
export type LanguageButtonBuild = "one-press" | "menu" | "named-menu";

/** A language button like the app's, for a fake page: a press changes the document only where the real one would. */
export function makeLanguageControl(options: {
  build: LanguageButtonBuild;
  code: string;
  visible: boolean;
  document: { lang: string; dir: string };
}) {
  const { build, code, document } = options;
  let menuOpen = false;
  const showArabic = () => {
    document.lang = "ar";
    document.dir = "rtl";
  };
  const button = {
    isVisible: vi.fn(async () => options.visible),
    textContent: vi.fn(async () => code),
    getAttribute: vi.fn(async (name: string) => (name === "aria-haspopup" && build !== "one-press" ? "menu" : null)),
    click: vi.fn(async () => {
      if (build === "one-press") showArabic();
      else menuOpen = true;
    }),
  };
  const choose = vi.fn(async (name: string) => {
    if (!menuOpen) throw new Error("The language menu is closed.");
    if (name !== JORDANIAN.name && name !== STANDARD.name) throw new Error("Not an Arabic choice: " + name);
    showArabic();
  });
  const nowhere = {
    isVisible: vi.fn(async () => false),
    textContent: vi.fn(async () => {
      throw new Error("locator.textContent: Timeout exceeded.");
    }),
  };
  const byName = (name: RegExp) => (build !== "named-menu" && name.test(code) ? button : nowhere);
  const byTestId = (testId: string) => {
    const found = build === "named-menu" && testId === "language-switcher";
    return { or: (other: typeof button | typeof nowhere) => (found ? button : other) };
  };
  return { button, choose, byName, byTestId };
}
