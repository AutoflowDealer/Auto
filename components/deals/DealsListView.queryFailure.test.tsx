// @vitest-environment jsdom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { dictionaries, type Locale } from "@/lib/i18n/dictionaries";
import { DealRowFiguresContext, type UseDealRowFigures } from "./dealFigures";
import { DealsListView } from "./DealsListView";
import { dealRowFor, servedFigures, WHOLE } from "./dealTestRows";

const goodFigures = servedFigures({ stages: [{ key: "APPLICATION", state: "CURRENT" }] });

function deal(key: string, org: string) {
  return dealRowFor({
    key, href: `/${org}/applications/${key}/deal`, customerName: key, amountLabel: null,
    dealNumber: key === "affected" ? 123 : 124, source: { kind: "APPLICATION", id: key },
  });
}

function list(useFigures: UseDealRowFigures, locale: Locale, org = "org1") {
  const dictionary: Readonly<Record<string, string>> = dictionaries[locale];
  return (
    <MoneySurfaceErrorBoundary fallback={<p data-testid="dashboard-error">Dashboard failed</p>}>
      <DealRowFiguresContext.Provider value={useFigures}>
        <div dir={locale === "ar" ? "rtl" : "ltr"}>
          <DealsListView rows={[deal("affected", org), deal("healthy", org)]} paging={WHOLE}
            t={(key) => dictionary[key] ?? key} locale={locale} />
        </div>
      </DealRowFiguresContext.Provider>
    </MoneySurfaceErrorBoundary>
  );
}

function openRow(key: string) {
  const row = screen.getByTestId(`deal-row-${key}`);
  fireEvent.click(within(row).getByRole("button"));
  return row;
}
const profitOf = (row: HTMLElement) => row.querySelector('[data-fact="net-profit"] dd')?.textContent ?? "";
const priceOf = (row: HTMLElement) => row.querySelector('[data-fact="price"]')?.textContent ?? "";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const states = ["missing endpoint", "ordinary error", "loading", "null", "success"] as const;
test.each((["en", "ar"] as const).flatMap((locale) => states.map((state) => ({ locale, state }))))(
  "SCRUM-917 $locale: $state affects only its row",
  ({ locale, state }) => {
    // The injected hook is the subscription seam. Thrown query errors happen
    // during render, before a backend handler can return its null fallback.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const useFigures: UseDealRowFigures = (row) => {
      if (row.key === "healthy" || state === "success") return goodFigures;
      if (state === "loading") return undefined;
      if (state === "null") return null;
      throw new Error(state === "missing endpoint"
        ? "Could not find public function for 'dealListRow:figures'"
        : "Synthetic authorization failure");
    };
    render(list(useFigures, locale));
    expect(screen.queryByTestId("dashboard-error")).toBeNull();
    const affected = openRow("affected");
    const healthy = openRow("healthy");
    expect(profitOf(healthy)).toContain("640.500");
    expect(priceOf(healthy)).toContain("15,000");
    expect(within(affected).getByTestId("deal-row-number").textContent).toBe("D-000123");
    expect(within(affected).getByRole("link").getAttribute("href")).toBe("/org1/applications/affected/deal");
    const unread = dictionaries[locale].WorkTurnUnknown;
    if (state === "loading") {
      expect(priceOf(affected)).toContain(dictionaries[locale].DealsFigureLoading);
      expect(affected.textContent).not.toContain(unread);
    } else if (state === "success") {
      expect(profitOf(affected)).toContain("640.500");
    } else {
      expect(priceOf(affected)).toContain(unread);
      expect(profitOf(affected)).toBe(unread);
      expect(affected.textContent).not.toContain("Could not find");
      expect(affected.textContent).not.toContain("Synthetic authorization");
    }
    fireEvent.change(screen.getByRole("textbox", { name: dictionaries[locale].SearchDeals }), { target: { value: "healthy" } });
    expect(screen.queryByTestId("deal-row-affected")).toBeNull();
    expect(screen.getByTestId("deal-row-healthy")).toBeTruthy();
  }
);

test("SCRUM-917: switching org with the same row key clears a failed row", () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const useFigures: UseDealRowFigures = (row) => {
    if (row.key === "affected" && row.href.startsWith("/org1/")) throw new Error("Synthetic failure");
    return goodFigures;
  };
  const view = render(list(useFigures, "en"));
  expect(priceOf(screen.getByTestId("deal-row-affected"))).toContain(dictionaries.en.WorkTurnUnknown);
  view.rerender(list(useFigures, "en", "org2"));
  expect(priceOf(screen.getByTestId("deal-row-affected"))).toContain("15,000");
});

test("SCRUM-917: unmounting unseen rows disconnects their viewport observers", () => {
  const observers: { observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
  vi.stubGlobal("IntersectionObserver", class {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor() { observers.push(this); }
  });
  const view = render(list(() => undefined, "en"));
  expect(observers).toHaveLength(2);
  expect(observers.every((observer) => observer.observe.mock.calls.length === 1)).toBe(true);
  view.unmount();
  expect(observers.every((observer) => observer.disconnect.mock.calls.length > 0)).toBe(true);
});
