import { vi } from "vitest";
import { JORDANIAN, LANGUAGE_TEST_ID, STANDARD } from "../../playwright/fixtures/languageEither";

export type LanguageButton = {
  /** "one-press" switches at once; "menu" opens the choices; "named-menu" also has a full name, so only its test id finds it. */
  build?: "one-press" | "menu" | "named-menu";
  /** The language the page starts in. The one-press button writes it in small letters, which the app's CSS makes capitals. */
  code?: string;
  /** "late" is there only for a caller that waits. */
  appears?: "at once" | "late" | "never";
  /** For this many looks a menu button is busy and shows AR, as while a saved Standard Arabic loads. */
  busyLooks?: number;
  fault?: "press does nothing" | "choice does nothing" | "menu stays closed";
};

export type FakeDocument = { lang: string; dir: string };

export function documentIn({ code = "EN" }: LanguageButton = {}): FakeDocument {
  return code === "EN" ? { lang: "en", dir: "ltr" } : { lang: "ar", dir: "rtl" };
}

/** Runs `run` with the clock pushed forward, so a wait that gives up costs no real time. Fails if it takes over `limitMs`. */
export async function withFastClock<T>(limitMs: number, run: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  try {
    let ended = false;
    const outcome = run().finally(() => {
      ended = true;
    });
    outcome.catch(() => undefined);
    for (let passed = 0; !ended; passed += 100) {
      if (passed > limitMs) throw new Error(`Still waiting after ${limitMs} ms`);
      await vi.advanceTimersByTimeAsync(100);
    }
    return await outcome;
  } finally {
    vi.useRealTimers();
  }
}

function timeout(what: string): Error {
  const error = new Error(`${what}: Timeout exceeded.`);
  error.name = "TimeoutError";
  return error;
}

/** A language button like the app's, for a fake page: a press or a choice changes only what the real one would. */
export function makeLanguageControl(options: LanguageButton = {}, document: FakeDocument = documentIn(options)) {
  const { build = "one-press", appears = "at once", fault } = options;
  let code = options.code ?? "EN";
  let busyLooks = options.busyLooks ?? 0;
  let menuOpen = false;
  const show = (next: string) => {
    code = next;
    Object.assign(document, documentIn({ code }));
  };
  const text = () => {
    if (build === "one-press") return code.toLowerCase();
    return busyLooks > 0 ? JORDANIAN.code : code;
  };
  const button = {
    isVisible: vi.fn(async () => appears === "at once"),
    waitFor: vi.fn(async () => {
      if (appears === "never") throw timeout("locator.waitFor");
    }),
    textContent: vi.fn(async () => text()),
    getAttribute: vi.fn(async (name: string) => {
      if (build === "one-press") return null;
      if (name === "aria-haspopup") return "menu";
      if (name !== "aria-busy") return null;
      const busy = busyLooks > 0;
      if (busy) busyLooks -= 1;
      return String(busy);
    }),
    click: vi.fn(async () => {
      if (fault === "press does nothing") return;
      if (build === "one-press") show(code === "EN" ? JORDANIAN.code : "EN");
      else menuOpen = fault !== "menu stays closed";
    }),
  };
  const choose = vi.fn(async (name: string) => {
    const chosen = [JORDANIAN, STANDARD].find((choice) => choice.name === name);
    if (!menuOpen || !chosen) throw timeout("locator.click");
    menuOpen = false;
    if (fault !== "choice does nothing") show(chosen.code);
  });
  const missing = (what: string) =>
    vi.fn(async () => {
      throw timeout(what);
    });
  const nowhere = {
    isVisible: vi.fn(async () => false),
    waitFor: missing("locator.waitFor"),
    textContent: missing("locator.textContent"),
    getAttribute: missing("locator.getAttribute"),
  };
  const byName = (name: RegExp) => (build !== "named-menu" && name.test(text()) ? button : nowhere);
  const byTestId = (testId: string) => {
    const found = build === "named-menu" && testId === LANGUAGE_TEST_ID;
    return { or: (other: typeof button | typeof nowhere) => (found ? button : other) };
  };
  return { button, choose, byName, byTestId };
}
