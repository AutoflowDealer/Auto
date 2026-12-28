import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { mainNavigation } from "@/lib/navigation";
import { PageFinder } from "./PageFinder";

afterEach(() => vi.unstubAllGlobals());

async function finds(saved: Record<string, string>, term: string) {
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
  render(
    <LanguageProvider>
      <PageFinder items={mainNavigation} renderItem={(item) => <li key={item.href}>{item.href}</li>}>{null}</PageFinder>
    </LanguageProvider>,
  );
  if (saved["autoflow-arabic"]) await screen.findByPlaceholderText("البحث عن صفحة");
  await act(async () => void fireEvent.change(screen.getByRole("searchbox"), { target: { value: term } }));
  return screen.queryAllByRole("listitem").map((item) => item.textContent);
}

test.each(["المصروفات", "المصاريف", "Expenses"])("with Standard Arabic on, %s finds the page", async (term) => {
  expect(await finds({ "autoflow-arabic": "standard" }, term)).toContain("/expenses");
});

test("a name that only Standard Arabic uses finds its page there and nowhere else", async () => {
  expect(await finds({ "autoflow-arabic": "standard" }, "العملاء المحتملون")).toEqual(["/leads"]);
  cleanup();
  expect(await finds({}, "العملاء المحتملون")).toEqual([]);
});

test.each(["المصاريف", "Expenses"])("with the usual Arabic, %s finds the page", async (term) => {
  expect(await finds({}, term)).toContain("/expenses");
});
