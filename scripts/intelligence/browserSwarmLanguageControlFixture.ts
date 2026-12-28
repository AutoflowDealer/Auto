import { vi } from "vitest";
import { JORDANIAN, JORDANIAN_TEXT, LANGUAGE_TEST_ID, STANDARD } from "../../playwright/fixtures/languageEither";

export type LanguageButton = {
  /** "one-press" switches at once; "menu" opens the choices; "named-menu" also has a full name, so only its test id finds it. */
  build?: "one-press" | "menu" | "named-menu";
  /** The language the page starts in. The one-press button writes it in small letters, which the app's CSS makes capitals. */
  code?: string;
  /** "late" is there only for a caller that waits. */
  appears?: "at once" | "late" | "never";
  /** For this many looks a menu button is busy and shows AR, as while Standard Arabic loads. */
  busyLooks?: number;
  /** For this many looks the button shows AR and is not busy, while the saved language is not applied yet. With Infinity
   *  it never is, as when the texts of Standard Arabic failed to load. */
  savedLateLooks?: number;
  /** A newer build has left "standard" in the storage of the one-press build, which does not read it. */
  leftoverStandard?: boolean;
  /** The browser refuses the page its storage. */
  noStorage?: boolean;
  /** A press on the button ends only after this time. */
  pressTakesMs?: number;
  /** After a press or a choice, the document changes only at this look. */
  documentLateLooks?: number;
  fault?:
    | "press does nothing"
    | "choice does nothing"
    | "menu stays closed"
    | "text stays Standard Arabic"
    | "Jordanian text stays hidden"
    |"button goes after the choice";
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
    let passed = 0;
    while (!ended) {
      // Real work, such as writing a file, takes no time on this clock.
      await new Promise((resolve) => setImmediate(resolve));
      if (vi.getTimerCount() === 0) continue;
      if (passed > limitMs) throw new Error(`Still waiting after ${limitMs} ms`);
      await vi.advanceTimersByTimeAsync(100);
      passed += 100;
    }
    return await outcome;
  } finally {
    vi.useRealTimers();
  }
}

type Limit = { timeout?: number };
type InPage = (button: Element, argument: string) => unknown;

/** Waits as a locator does for something that is not there: until the limit, and for ever without one. */
async function neverFound(what: string, limit?: Limit): Promise<never> {
  await new Promise<void>((resolve) => {
    if (limit?.timeout) setTimeout(resolve, limit.timeout);
  });
  const error = new Error(`${what}: Timeout exceeded.`);
  error.name = "TimeoutError";
  throw error;
}

/** A language button like the app's, for a fake page: a press or a choice changes only what the real one would. */
export function makeLanguageControl(options: LanguageButton = {}, document: FakeDocument = documentIn(options)) {
  const { build = "one-press", appears = "at once", fault } = options;
  let code = options.code ?? "EN";
  let textCode = code;
  let busyLooks = options.busyLooks ?? 0;
  let savedLateLooks = options.savedLateLooks ?? 0;
  let documentLateLooks = 0;
  let menuOpen = false;
  let gone = false;

  const saved = new Map<string, string>();
  const save = () => {
    saved.set("autoflow-locale", code === "EN" ? "en" : "ar");
    if (build !== "one-press") saved.set("autoflow-arabic", code === STANDARD.code ? "standard" : "jordanian");
    else if (options.leftoverStandard) saved.set("autoflow-arabic", "standard");
  };
  // A busy button has no saved language beside it here, as in a browser that keeps none. Only aria-busy tells then.
  if (busyLooks === 0) save();

  const showsArMeanwhile = () => busyLooks > 0 || savedLateLooks > 0;
  const text = () => {
    const shown = showsArMeanwhile() ? JORDANIAN.code : code;
    return build === "one-press" ? shown.toLowerCase() : shown;
  };
  const show = (next: string) => {
    code = next;
    savedLateLooks = 0;
    save();
    if (fault !== "text stays Standard Arabic") textCode = next;
    documentLateLooks = options.documentLateLooks ?? 0;
    if (documentLateLooks === 0) Object.assign(document, documentIn({ code }));
  };
  const attribute = (name: string) => {
    if (build === "one-press") return null;
    if (name === "aria-haspopup") return "menu";
    return name === "aria-busy" ? String(busyLooks > 0) : null;
  };
  const finderText = () => (showsArMeanwhile() || textCode === JORDANIAN.code ? JORDANIAN_TEXT : `not ${JORDANIAN_TEXT}`);
  const finder = {
    getClientRects: () => [{}],
    // As in a browser: `visibility: hidden` counts only when it is asked for.
    checkVisibility: (asked?: CheckVisibilityOptions) => !(fault === "Jordanian text stays hidden" && asked?.visibilityProperty),
  };
  const getItem = (key: string) => {
    if (options.noStorage) throw new Error("SecurityError: Access is denied for this document.");
    return saved.get(key) ?? null;
  };
  /** The button in its page, as far as the helper reads them. */
  const element = () => ({
    textContent: text(),
    getAttribute: attribute,
    ownerDocument: {
      documentElement: { ...document },
      defaultView: { localStorage: { getItem } },
      querySelectorAll: () => [{ ...finder, placeholder: finderText() }],
    },
  });
  const passOneLook = () => {
    busyLooks = Math.max(0, busyLooks - 1);
    savedLateLooks = Math.max(0, savedLateLooks - 1);
    if (documentLateLooks === 0) return;
    documentLateLooks -= 1;
    if (documentLateLooks === 0) Object.assign(document, documentIn({ code }));
  };

  const button = {
    isVisible: vi.fn(async () => appears === "at once"),
    waitFor: vi.fn(async () => {
      if (appears === "never") await neverFound("locator.waitFor", { timeout: 1 });
    }),
    evaluate: vi.fn(async (inPage: InPage, argument: string, limit?: Limit): Promise<unknown> => {
      if (gone) return neverFound("locator.evaluate", limit);
      const read = inPage(element() as unknown as Element, argument);
      passOneLook();
      return read;
    }),
    click: vi.fn(async (limit?: Limit): Promise<void> => {
      if (gone) return neverFound("locator.click", limit);
      const { pressTakesMs } = options;
      if (pressTakesMs) await new Promise((resolve) => setTimeout(resolve, pressTakesMs));
      if (fault === "press does nothing") return;
      if (build === "one-press") show(code === "EN" ? JORDANIAN.code : "EN");
      else menuOpen = fault !== "menu stays closed";
    }),
  };
  const choose = vi.fn(async (name: string, limit?: Limit) => {
    const chosen = [JORDANIAN, STANDARD].find((choice) => choice.name === name);
    if (!menuOpen || !chosen) return neverFound("locator.click", limit);
    menuOpen = false;
    if (fault === "choice does nothing") return;
    show(chosen.code);
    gone = fault === "button goes after the choice";
  });
  const nowhere: typeof button = {
    isVisible: vi.fn(async () => false),
    waitFor: vi.fn(async () => neverFound("locator.waitFor", { timeout: 1 })),
    evaluate: vi.fn(async (_inPage: InPage, _argument: string, limit?: Limit) => neverFound("locator.evaluate", limit)),
    click: vi.fn(async (limit?: Limit) => neverFound("locator.click", limit)),
  };
  const byName = (name: RegExp) => (build !== "named-menu" && name.test(text()) ? button : nowhere);
  const byTestId = (testId: string) => {
    const found = build === "named-menu" && testId === LANGUAGE_TEST_ID;
    return { or: (other: typeof button) => (found ? button : other) };
  };
  return { button, choose, byName, byTestId, shownCode: () => code };
}
