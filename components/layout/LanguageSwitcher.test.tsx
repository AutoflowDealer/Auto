import { beforeAll, beforeEach, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider, useLanguage } from "@/components/providers/LanguageProvider";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { dictionaries } from "@/lib/i18n/dictionaries";

vi.mock("@/lib/i18n/loadStandardArabic", () => ({ loadStandardArabic: async () => ({ Save: "حفظ بالفصحى" }) }));

const JORDANIAN = "العربية (الأردن)";
const STANDARD = "العربية الفصحى";

let saved: Map<string, string>;
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
});

const Text = () => <p data-testid="text">{useLanguage().t("Save")}</p>;
async function show() {
  await act(async () => void render(<LanguageProvider><LanguageSwitcher /><Text /></LanguageProvider>));
  return screen.getByRole("button");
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
  expect(button.title).toBe(locale === "en" ? dictionaries.en.SwitchLanguage : dictionaries.ar.SwitchLanguage);
  expect(screen.getByTestId("text").textContent).toBe(text);
  expect(document.documentElement.dir).toBe(dir);
  expect(saved.get("autoflow-locale")).toBe(locale);
  expect(saved.get("autoflow-arabic")).toBe(wording);
  await waitFor(() => expect(document.activeElement).toBe(button));
  expect(marked(await open(button))).toEqual([name]);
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
