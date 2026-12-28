import { beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider, useLanguage } from "@/components/providers/LanguageProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { loadStandardArabic } from "@/lib/i18n/loadStandardArabic";
import { Toaster, toast } from "sonner";

vi.mock("@/lib/i18n/loadStandardArabic", () => ({ loadStandardArabic: vi.fn() }));
const load = vi.mocked(loadStandardArabic);

const JORDANIAN = "العربية (الأردن)";
const STANDARD = "العربية الفصحى";

let saved: Map<string, string>;
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  load.mockReset();
  load.mockResolvedValue({ Save: "حفظ بالفصحى" });
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
});

const Text = () => <p data-testid="text">{useLanguage().t("Save")}</p>;
async function show() {
  await act(async () => void render(<LanguageProvider><LanguageSwitcher /><Text /><Toaster /></LanguageProvider>));
  return screen.getByTestId("language-switcher");
}
/** Opens with the keyboard, as a person without a mouse does. */
async function open(button: HTMLElement) {
  button.focus();
  fireEvent.keyDown(button, { key: "Enter" });
  return screen.findByRole("menu");
}
async function pick(button: HTMLElement, name: string) {
  const menu = await open(button);
  await act(async () => void fireEvent.click(within(menu).getByRole("menuitemradio", { name })));
}
const marked = (menu: HTMLElement) =>
  within(menu).getAllByRole("menuitemradio").filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent);

test("offers three languages, each in its own words, and marks the one in use", async () => {
  const menu = await open(await show());
  expect(within(menu).getAllByRole("menuitemradio").map((item) => item.textContent)).toEqual([JORDANIAN, STANDARD, "English"]);
  expect(marked(menu)).toEqual([JORDANIAN]);
  expect(within(menu).getByText("English").getAttribute("lang")).toBe("en");
  expect(within(menu).getByText(STANDARD).getAttribute("lang")).toBe("ar");
});

test.each([
  { name: STANDARD, from: "ar", code: "فصحى", text: "حفظ بالفصحى", dir: "rtl", locale: "ar", wording: "standard" },
  { name: "English", from: "ar", code: "EN", text: dictionaries.en.Save, dir: "ltr", locale: "en", wording: undefined },
  { name: JORDANIAN, from: "en", code: "AR", text: dictionaries.ar.Save, dir: "rtl", locale: "ar", wording: "jordanian" },
])("choosing $name applies it, marks it, remembers it and returns focus", async ({ name, from, code, text, dir, locale, wording }) => {
  saved.set("autoflow-locale", from);
  const button = await show();
  await pick(button, name);
  expect(button.textContent).toBe(code);
  expect(button.getAttribute("aria-label")).toBe(`${dictionaries[locale === "en" ? "en" : "ar"].SwitchLanguage}: ${name}, ${code}`);
  expect(screen.getByTestId("text").textContent).toBe(text);
  expect(document.documentElement.dir).toBe(dir);
  expect(saved.get("autoflow-locale")).toBe(locale);
  expect(saved.get("autoflow-arabic")).toBe(wording);
  await waitFor(() => expect(document.activeElement).toBe(button));
  expect(marked(await open(button))).toEqual([name]);
});

test("while Standard Arabic loads, the button and the mark stay on what is shown, and the wait is said", async () => {
  let arrive: (texts: Record<string, string>) => void = () => {};
  load.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
  const button = await show();
  const name = () => screen.getByTestId("language-switcher").textContent;
  await pick(button, STANDARD);
  expect(name()).toBe("AR");
  expect(button.getAttribute("aria-busy")).toBe("true");
  await waitFor(() => expect(screen.getByText(dictionaries.ar.LanguageLoading).getAttribute("role")).toBe("status"));
  const menu = await open(button);
  expect(marked(menu)).toEqual([JORDANIAN]);
  expect(within(menu).getByText(dictionaries.ar.LanguageLoading)).toBeTruthy();
  await act(async () => arrive({ Save: "حفظ بالفصحى" }));
  expect(name()).toBe("فصحى");
  expect(button.getAttribute("aria-busy")).toBe("false");
  expect(marked(menu)).toEqual([STANDARD]);
  expect(screen.queryByText(dictionaries.ar.LanguageLoading)).toBeNull();
});

test.each(["the notice", "the menu"])("when it cannot be loaded that is said, and %s tries again", async (way) => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  load.mockRejectedValueOnce(new Error("offline"));
  const button = await show();
  await pick(button, STANDARD);
  expect(button.textContent).toBe("AR");
  expect(screen.getByTestId("text").textContent).toBe(dictionaries.ar.Save);
  await screen.findByText(dictionaries.ar.LanguageFailed);
  if (way === "the notice") {
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: dictionaries.ar.LanguageRetry })));
  } else {
    const menu = await open(button);
    expect(marked(menu)).toEqual([JORDANIAN]);
    const row = within(menu).getByRole("menuitemradio", { name: new RegExp(STANDARD) });
    expect(row.textContent).toContain(dictionaries.ar.LanguageFailed);
    await act(async () => void fireEvent.click(row));
  }
  expect(screen.getByTestId("text").textContent).toBe("حفظ بالفصحى");
  expect(button.textContent).toBe("فصحى");
  await waitFor(() => expect(screen.queryByText(dictionaries.ar.LanguageFailed)).toBeNull());
  expect(load).toHaveBeenCalledTimes(2);
  logged.mockRestore();
});

/** The notice, once it is the only one and not `old`. */
const newNotice = (old?: HTMLElement) =>
  waitFor(() => {
    const notices = screen.getAllByText(dictionaries.ar.LanguageFailed);
    expect(notices).toHaveLength(1);
    expect(notices[0]).not.toBe(old);
    return notices[0];
  });

test("when trying again fails at once, that is said again", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  load.mockRejectedValue(new Error("offline"));
  await pick(await show(), STANDARD);
  const first = await newNotice();
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: dictionaries.ar.LanguageRetry })));
  expect(load).toHaveBeenCalledTimes(2);
  await newNotice(first);
  logged.mockRestore();
});

// The bar and the notices appear together, after the workspace has loaded.
test("a failure from before the bar appeared is said when it does", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  load.mockRejectedValue(new Error("offline"));
  saved.set("autoflow-arabic", "standard");
  const page = (bar: boolean) => <LanguageProvider>{bar && <><LanguageSwitcher /><Toaster /></>}</LanguageProvider>;
  const { rerender } = render(page(false));
  await waitFor(() => expect(logged).toHaveBeenCalled());
  rerender(page(true));
  await newNotice();
  logged.mockRestore();
});

// Changing the dealership mounts the bar again. The provider stays.
test("a failure that was said is not said again by a new bar, and the next failure is", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const said = vi.spyOn(toast, "error");
  load.mockRejectedValue(new Error("offline"));
  saved.set("autoflow-arabic", "standard");
  const page = (bar: string) => <LanguageProvider><LanguageSwitcher key={bar} /><Toaster /></LanguageProvider>;
  const { rerender } = render(page("first"));
  const first = await newNotice();
  rerender(page("second"));
  // The bar says a failure in a timer. This one was set after it, so it ends after it.
  await act(async () => void (await new Promise((done) => setTimeout(done))));
  expect(said).toHaveBeenCalledTimes(1);
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: dictionaries.ar.LanguageRetry })));
  await newNotice(first);
  expect(said).toHaveBeenCalledTimes(2);
  said.mockRestore();
  logged.mockRestore();
});

// In a browser the menu fades out after a choice. jsdom has no animations, so
// this gives the menu the two animation names its styles give it there.
test("a press on the button while the menu still fades out opens it again", async () => {
  const styles = window.getComputedStyle.bind(window);
  const faded = vi.spyOn(window, "getComputedStyle").mockImplementation((element, pseudo) => {
    const own = styles(element, pseudo);
    if (element.getAttribute("role") !== "menu") return own;
    return new Proxy(own, {
      get: (target, key) =>
        key === "animationName" ? (element.getAttribute("data-state") === "open" ? "enter" : "exit") : Reflect.get(target, key, target),
    });
  });
  onTestFinished(() => faded.mockRestore());
  const button = await show();
  await pick(button, "English");
  expect(screen.getByRole("menu").getAttribute("data-state")).toBe("closed");
  await act(async () => void fireEvent.pointerDown(button, { button: 0, ctrlKey: false }));
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(marked(screen.getByRole("menu"))).toEqual(["English"]);
  // A press anywhere else still closes it.
  await act(async () => void fireEvent.pointerDown(document.body, { button: 0, ctrlKey: false }));
  expect(button.getAttribute("aria-expanded")).toBe("false");
  // In a browser that press takes the focus out of the menu too. Opened again
  // from there, the menu has the focus, and the keyboard works in it at once.
  act(() => (document.activeElement as HTMLElement).blur());
  expect(document.activeElement).toBe(document.body);
  await act(async () => void fireEvent.pointerDown(button, { button: 0, ctrlKey: false }));
  const menu = screen.getByRole("menu");
  expect(document.activeElement).toBe(menu);
  fireEvent.keyDown(menu, { key: "ArrowDown" });
  expect(document.activeElement?.textContent).toBe(JORDANIAN);
  await act(async () => void fireEvent.keyDown(document.activeElement!, { key: "Enter" }));
  expect(button.textContent).toBe("AR");
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("the arrow keys move through the choices and Escape closes without choosing", async () => {
  const button = await show();
  const menu = await open(button);
  const [first, second] = within(menu).getAllByRole("menuitemradio");
  await waitFor(() => expect(document.activeElement).toBe(first));
  fireEvent.keyDown(first, { key: "ArrowDown" });
  await waitFor(() => expect(document.activeElement).toBe(second));
  fireEvent.keyDown(second, { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  expect(button.textContent).toBe("AR");
  expect(saved.size).toBe(0);
});
