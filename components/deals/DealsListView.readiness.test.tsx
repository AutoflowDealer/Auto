// @vitest-environment jsdom
import { useEffect } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { dictionaries, type Locale } from "@/lib/i18n/dictionaries";
import { DealRowFiguresContext } from "./dealFigures";
import { DealsListView } from "./DealsListView";
import { dealRowFor, servedFigures, WHOLE } from "./dealTestRows";
import type { DealRow, RowFigures } from "./dealTypes";

/** Browser boundary: only explicitly intersected targets become near, unlike jsdom's fallback. */
class ControlledIntersectionObserver {
  static targets = new Map<Element, ControlledIntersectionObserver>();
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) { ControlledIntersectionObserver.targets.set(target, this); }
  disconnect() {
    for (const [target, observer] of ControlledIntersectionObserver.targets) {
      if (observer === this) ControlledIntersectionObserver.targets.delete(target);
    }
  }
  static intersect(target: Element) {
    const observer = this.targets.get(target);
    if (!observer) return; // A latched near target has already disconnected.
    observer.callback([{ target, isIntersecting: true } as IntersectionObserverEntry], observer as unknown as IntersectionObserver);
  }
}

const figures = servedFigures({ consigned: true, stages: [{ key: "APPLICATION", state: "CURRENT" }] });

function deal(key: string): DealRow {
  return dealRowFor({
    key, href: `/org1/applications/${key}/deal`, customerName: key, amountLabel: null,
    source: { kind: "APPLICATION", id: key },
  });
}

afterEach(() => {
  cleanup();
  ControlledIntersectionObserver.targets.clear();
  vi.unstubAllGlobals();
});

// The name is the regression scenario's (deals-responsive-figures-shared-lazy-read). A deal was once
// painted as a card and again as a table row; it is one row now, at every width, so its two "copies"
// are the line and the details opened under it, and they share the one read.
test("SCRUM-925: either responsive copy resolves shared lazy figures in EN and AR", () => {
  for (const locale of ["en", "ar"] as const) {
    checkSharedRead(locale);
    cleanup();
    ControlledIntersectionObserver.targets.clear();
  }
});

function checkSharedRead(locale: Locale) {
  vi.stubGlobal("IntersectionObserver", ControlledIntersectionObserver);
  const dictionary: Readonly<Record<string, string>> = dictionaries[locale];
  const active = new Map<string, number>();
  // The supplied hook is the live subscription boundary; count active reads,
  // rather than renders (React may render an enabled hook more than once).
  const useFigures = vi.fn(function useFigures(row: DealRow, enabled: boolean): RowFigures {
    useEffect(() => {
      if (!enabled) return;
      active.set(row.source.id, (active.get(row.source.id) ?? 0) + 1);
      return () => { active.set(row.source.id, (active.get(row.source.id) ?? 0) - 1); };
    }, [row.source.id, enabled]);
    return enabled ? figures : undefined;
  });
  render(
    <DealRowFiguresContext.Provider value={useFigures}>
      <div dir={locale === "ar" ? "rtl" : "ltr"}>
        <DealsListView rows={[deal("near"), deal("far")]} paging={WHOLE} t={(key) => dictionary[key] ?? key} locale={locale} />
      </div>
    </DealRowFiguresContext.Provider>
  );
  const readsOf = (id: string) => useFigures.mock.calls.filter(([row, enabled]) => row.source.id === id && enabled);
  expect(screen.getAllByTestId("deal-row-near")).toHaveLength(1);
  expect(readsOf("near")).toHaveLength(0);

  const near = screen.getByTestId("deal-row-near");
  act(() => ControlledIntersectionObserver.intersect(near));
  expect(active.get("near")).toBe(1);
  fireEvent.click(within(near).getByRole("button"));

  expect(near.querySelectorAll(".animate-pulse")).toHaveLength(0);
  expect(within(near).queryAllByText(dictionary.DealsFigureLoading)).toHaveLength(0);
  expect(near.querySelector('[data-fact="price"] bdi[dir="ltr"]')?.textContent).toBe("15,000");
  expect(near.querySelector('[data-fact="net-profit"] bdi[dir="ltr"]')?.textContent).toBe("640.500");
  // Opening the details keeps the row's read rather than starting a second one.
  expect(active.get("near")).toBe(1);

  expect(readsOf("far")).toHaveLength(0);
  expect(active.has("far")).toBe(false);
  expect(within(screen.getByTestId("deal-row-far")).getByText(dictionary.DealsFigureLoading)).toBeTruthy();
}

test("SCRUM-925: rows retain deal order after filtering and live sorting", () => {
  const first = { ...deal("first"), since: 3 };
  const second = { ...deal("second"), since: 2 };
  const third = { ...deal("third"), since: 1 };
  const list = (rows: DealRow[]) => <DealsListView rows={rows} paging={WHOLE} t={(key) => key} />;
  const order = () => screen.getAllByTestId(/^deal-row-(first|second|third)$/).map((row) => row.dataset.testid);
  const view = render(list([first, second, third]));
  const search = screen.getByRole("textbox", { name: "SearchDeals" });
  fireEvent.change(search, { target: { value: "second" } });
  expect(order()).toEqual(["deal-row-second"]);
  fireEvent.change(search, { target: { value: "" } });
  expect(order()).toEqual(["deal-row-first", "deal-row-second", "deal-row-third"]);
  view.rerender(list([first, second, { ...third, since: 4 }]));
  expect(order()).toEqual(["deal-row-third", "deal-row-first", "deal-row-second"]);
});
