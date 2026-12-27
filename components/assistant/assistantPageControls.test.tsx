import { afterEach, beforeEach, test, expect, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Checkbox } from "@/components/ui/checkbox";
import { assistantNavigation } from "./assistantNavigation";
import { screenCommand, applyScreenReview } from "./screenCommands";

const access = assistantNavigation("shop", ["view:payroll"], false);
beforeEach(() => {
  history.replaceState(null, "", "/shop/payroll");
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([
    new DOMRect(1, 1, 200, 40),
  ] as unknown as DOMRectList);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});
function activate(name: string) {
  const list = screenCommand("controls " + name, access, false);
  const review = screenCommand("use 1", access, false, list.listing).review;
  if (!review) throw Error("Control not resolved: " + name);
  act(() => {
    expect(applyScreenReview(review, access)).toBe(true);
  });
}
test("the site's shared tabs select exactly once after a separate confirmation", () => {
  const select = vi.fn();
  render(
    <LanguageProvider>
      <main>
        <Tabs defaultValue="history" onValueChange={select}>
          <TabsList data-assistant-tabs="">
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="monthly">Monthly</TabsTrigger>
          </TabsList>
          <TabsContent value="history">Previous period</TabsContent>
          <TabsContent value="monthly">Current period</TabsContent>
        </Tabs>
      </main>
    </LanguageProvider>,
  );
  activate("Monthly");
  expect(select).toHaveBeenCalledExactlyOnceWith("monthly");
  expect(screen.getByRole("tabpanel").textContent).toContain("Current period");
});
test("a checkbox can be operated by the visible associated label", () => {
  const change = vi.fn();
  render(
    <main>
      <label htmlFor="check">Include previous month</label>
      <Checkbox data-assistant-fields="" id="check" onCheckedChange={change} />
    </main>,
  );
  activate("Include previous month");
  expect(change).toHaveBeenCalledExactlyOnceWith(true);
});
