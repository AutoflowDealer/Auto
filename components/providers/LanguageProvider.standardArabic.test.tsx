import { beforeEach, describe, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider, useLanguage } from "./LanguageProvider";
import { loadStandardArabic } from "@/lib/i18n/loadStandardArabic";
import { dictionaries } from "@/lib/i18n/dictionaries";

vi.mock("@/lib/i18n/loadStandardArabic", () => ({ loadStandardArabic: vi.fn() }));
const load = vi.mocked(loadStandardArabic);

const JORDANIAN = dictionaries.ar.Save;
const STANDARD = "حفظ بالفصحى";

let saved: Map<string, string>;
beforeEach(() => {
  load.mockReset();
  load.mockResolvedValue({ Save: STANDARD });
  saved = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
});

function Probe() {
  const { t, locale, isRtl, dir, arabicWording, standardArabic, setArabicWording, setLocale } = useLanguage();
  return (
    <>
      <p data-testid="text">{t("Save")}</p>
      <p data-testid="other">{t("Cancel")}</p>
      <p data-testid="unknown">{t("NoSuchKeyAnywhere")}</p>
      <p data-testid="state">{[locale, isRtl, dir, arabicWording].join(" ")}</p>
      <p data-testid="standard">{standardArabic}</p>
      <button onClick={() => setArabicWording("standard")}>standard</button>
      <button onClick={() => setArabicWording("jordanian")}>jordanian</button>
      <button onClick={() => setLocale("en")}>en</button>
      <button onClick={() => setLocale("ar")}>ar</button>
    </>
  );
}
const show = () => render(<LanguageProvider><Probe /></LanguageProvider>);
const text = () => screen.getByTestId("text").textContent;
const state = () => screen.getByTestId("state").textContent;
const standard = () => screen.getByTestId("standard").textContent;
const press = (name: string) => act(async () => void fireEvent.click(screen.getByRole("button", { name })));

describe("the Arabic wording preference", () => {
  test("without a saved wording nothing changes and the standard texts are never downloaded", async () => {
    await act(async () => void show());
    expect(text()).toBe(JORDANIAN);
    expect(state()).toBe("ar true rtl jordanian");
    await press("en");
    expect(text()).toBe(dictionaries.en.Save);
    expect(state()).toBe("en false ltr jordanian");
    expect(saved.get("autoflow-locale")).toBe("en");
    expect(load).not.toHaveBeenCalled();
  });

  test("an unknown saved wording is the present Arabic", async () => {
    saved.set("autoflow-arabic", "classical");
    await act(async () => void show());
    expect(state()).toBe("ar true rtl jordanian");
    expect(load).not.toHaveBeenCalled();
  });

  test("choosing it shows and remembers it, and a key it lacks keeps the present Arabic", async () => {
    await act(async () => void show());
    await press("standard");
    expect(text()).toBe(STANDARD);
    expect(screen.getByTestId("other").textContent).toBe(dictionaries.ar.Cancel);
    expect(screen.getByTestId("unknown").textContent).toBe("NoSuchKeyAnywhere");
    expect(saved.get("autoflow-arabic")).toBe("standard");
    expect(state()).toBe("ar true rtl standard");
    expect(document.documentElement.lang).toBe("ar");
    expect(document.documentElement.dir).toBe("rtl");
  });

  test("a saved choice comes back on the next visit", async () => {
    saved.set("autoflow-arabic", "standard");
    await act(async () => void show());
    expect(text()).toBe(STANDARD);
  });

  test("English does not download it, and the choice survives a stay in English", async () => {
    saved.set("autoflow-arabic", "standard").set("autoflow-locale", "en");
    await act(async () => void show());
    expect(text()).toBe(dictionaries.en.Save);
    expect(load).not.toHaveBeenCalled();
    await press("ar");
    expect(text()).toBe(STANDARD);
  });

  test("going back to the present Arabic is remembered, and a second choice does not download again", async () => {
    await act(async () => void show());
    await press("standard");
    await press("jordanian");
    expect(text()).toBe(JORDANIAN);
    expect(saved.get("autoflow-arabic")).toBe("jordanian");
    await press("standard");
    expect(text()).toBe(STANDARD);
    expect(load).toHaveBeenCalledTimes(1);
  });

  test("while it loads the present Arabic shows, and that is what the page says is on", async () => {
    let arrive: (texts: Record<string, string>) => void = () => {};
    load.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
    saved.set("autoflow-arabic", "standard");
    await act(async () => void show());
    expect(text()).toBe(JORDANIAN);
    expect(state()).toBe("ar true rtl jordanian");
    expect(standard()).toBe("loading");
    await act(async () => arrive({ Save: STANDARD }));
    expect(text()).toBe(STANDARD);
    expect(state()).toBe("ar true rtl standard");
    expect(standard()).toBe("idle");
  });

  test.each(["jordanian", "en"])("choosing %s while it loads wins over the texts that arrive later", async (other) => {
    let arrive: (texts: Record<string, string>) => void = () => {};
    load.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
    await act(async () => void show());
    await press("standard");
    await press(other);
    expect(standard()).toBe("idle");
    await act(async () => arrive({ Save: STANDARD }));
    expect(text()).toBe(other === "en" ? dictionaries.en.Save : JORDANIAN);
    expect(standard()).toBe("idle");
  });

  test("a failure that arrives after another choice is not reported", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    let fail: (error: Error) => void = () => {};
    load.mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    await act(async () => void show());
    await press("standard");
    await press("jordanian");
    await act(async () => fail(new Error("offline")));
    expect(standard()).toBe("idle");
    logged.mockRestore();
  });

  test("when it cannot be loaded the present Arabic stays and is what is marked, and choosing again tries again", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    load.mockRejectedValueOnce(new Error("offline"));
    await act(async () => void show());
    await press("standard");
    expect(text()).toBe(JORDANIAN);
    expect(state()).toBe("ar true rtl jordanian");
    expect(saved.get("autoflow-arabic")).toBe("standard");
    expect(standard()).toBe("failed");
    expect(load).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalled();
    await press("standard");
    expect(text()).toBe(STANDARD);
    expect(standard()).toBe("idle");
    logged.mockRestore();
  });

  test("a browser that blocks localStorage still shows the page and lets the language change", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const blocked = () => { throw new DOMException("blocked", "SecurityError"); };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    await act(async () => void show());
    expect(text()).toBe(JORDANIAN);
    expect(document.documentElement.dir).toBe("rtl");
    await press("standard");
    expect(text()).toBe(STANDARD);
    await press("en");
    expect(text()).toBe(dictionaries.en.Save);
    expect(document.documentElement.dir).toBe("ltr");
    logged.mockRestore();
  });
});
