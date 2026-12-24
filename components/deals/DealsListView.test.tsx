// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { DealRowFiguresContext } from "./dealFigures";
import { DealsListView } from "./DealsListView";
import { dealRowFor, PARTIAL, servedFigures, WHOLE } from "./dealTestRows";
import type { DealRow, RowFigures } from "./dealTypes";

const en: Readonly<Record<string, string>> = dictionaries.en;
const ar: Readonly<Record<string, string>> = dictionaries.ar;
const t = (key: string) => en[key] ?? key;

const handover = dealRowFor();
const decision = dealRowFor({
  key: "app_2", href: "/org1/applications/app_2/deal", customerName: "Second",
  reason: "AWAITING_DECISION", waitingOn: "OTHERS", statusLabel: "Under review",
});
const cash = dealRowFor({
  key: "sale_1", href: "/org1/sales/sale_1/deal", kind: "CASH", customerName: "Cash Buyer", financierLabel: null,
  reason: "CASH_PENDING", statusLabel: "Pending", sinceKind: "SALE_DATE",
});
const finished = dealRowFor({
  key: "app_3", href: "/org1/applications/app_3/deal", customerName: "Finished Customer",
  reason: null, waitingOn: "NONE", statusLabel: "Closed", statusTone: "done",
});
const silent = dealRowFor({
  key: "sale_2", href: "/org1/sales/sale_2/deal", customerName: "Unknown Customer", financierLabel: null,
  reason: null, waitingOn: "NONE", statusLabel: "Completed", statusTone: "done", applicationUnread: true,
});
const all = [finished, silent, cash, decision, handover];

function renderList(props: Partial<React.ComponentProps<typeof DealsListView>> = {}, figures?: RowFigures) {
  return render(
    <DealRowFiguresContext.Provider value={() => figures}>
      <DealsListView rows={all} paging={WHOLE} t={t} {...props} />
    </DealRowFiguresContext.Provider>
  );
}

const group = (name: string) => screen.getByRole("region", { name });
const headline = () => document.getElementById("deals-status")?.textContent;
/** jsdom opens a <details> without the event the browser sends with it. */
function openFinished() {
  const closed = screen.getByText("Finished or stopped").closest("details");
  if (!closed) throw new Error("no closed group");
  closed.open = true;
  fireEvent(closed, new Event("toggle"));
}
const fact = (row: HTMLElement, name: string) => row.querySelector(`[data-fact="${name}"]`);
function openDetails(key = "app_1") {
  const row = screen.getByTestId(`deal-row-${key}`);
  fireEvent.click(within(row).getByRole("button", { name: /^Details: / }));
  return row;
}

afterEach(cleanup);

describe("which deal needs whom", () => {
  test("each deal is once on the page, in the group of whose turn it is, with what it needs in words", () => {
    renderList();
    const ours = within(group("Needs work from us")).getAllByRole("listitem");
    expect(ours.map((row) => row.dataset.testid)).toEqual(["deal-row-app_1", "deal-row-sale_1"]);
    expect(fact(ours[0], "need")?.textContent).toBe("Approved: handover and closing are left");
    expect(fact(ours[0], "who")?.textContent).toBe("Salesperson: Sales One");

    const others = screen.getByTestId("deal-row-app_2");
    expect(group("Waiting on the finance company or others").contains(others)).toBe(true);
    expect(fact(others, "who")?.textContent).toBe("With Jordan Auto Finance");

    // A completed sale whose application was not served is not called finished, and gets no reason.
    const unknown = screen.getByTestId("deal-row-sale_2");
    expect(group("We could not tell where it stands").contains(unknown)).toBe(true);
    expect(fact(unknown, "need")?.textContent).toBe("The records do not say what it needs");
    expect(fact(unknown, "who")?.textContent).toBe("Status: Completed");
  });

  test("finished deals are closed away, still reachable, and a search that finds one opens them", () => {
    renderList();
    expect(screen.queryByText("Finished Customer")).toBeNull();
    openFinished();
    expect(screen.getByText("Finished Customer")).toBeTruthy();
    cleanup();

    renderList();
    fireEvent.change(screen.getByRole("textbox", { name: t("SearchDeals") }), { target: { value: "finished" } });
    expect(screen.getByText("Finished Customer")).toBeTruthy();
    expect(screen.queryByText("Cash Buyer")).toBeNull();
  });

  test("the payment choice and the search narrow the rows, not the sentence above them", () => {
    renderList();
    const before = headline();
    fireEvent.click(within(screen.getByRole("group", { name: t("WorkShow") })).getByRole("button", { name: "Cash" }));
    expect(screen.getAllByTestId(/^deal-row-(app|sale)_/).map((row) => row.dataset.testid)).toEqual(["deal-row-sale_1"]);
    fireEvent.change(screen.getByRole("textbox", { name: t("SearchDeals") }), { target: { value: "nobody" } });
    expect(screen.getByText("No deal matches.")).toBeTruthy();
    expect(headline()).toBe(before);
  });

  test("each row has exactly one link, named after its deal, to the one deal page (SCRUM-694)", () => {
    renderList();
    openFinished();
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href")).sort()).toEqual(all.map((row) => row.href).sort());
    expect(screen.getByRole("link", { name: `${t("OpenDealRow")}: Cash Buyer · 2024 Kia Sportage` }).getAttribute("href")).toBe(
      "/org1/sales/sale_1/deal"
    );
  });

  test("shows each deal's number and finds a deal by it, typed any way staff say it (SCRUM-808)", () => {
    renderList({
      rows: [
        dealRowFor({ key: "app_1", customerName: "Numbered", dealNumber: 123 }),
        dealRowFor({ key: "app_2", customerName: "Other", dealNumber: 1234 }),
        dealRowFor({ key: "app_3", customerName: "Unnumbered" }),
      ],
    });
    const numbers = screen.getAllByTestId("deal-row-number");
    expect(numbers.map((number) => number.textContent)).toEqual(["D-000123", "D-001234"]);
    expect(numbers[0].getAttribute("dir")).toBe("ltr");
    // An exact number, not a substring: "123" is not deal 1234.
    for (const typed of ["123", "D-000123", "d123", "#123", "١٢٣"]) {
      fireEvent.change(screen.getByRole("textbox", { name: t("SearchDeals") }), { target: { value: typed } });
      expect(screen.getByText("Numbered")).toBeTruthy();
      expect(screen.queryByText("Other")).toBeNull();
      expect(screen.queryByText("Unnumbered")).toBeNull();
    }
  });
});

describe("a count is a total only when both sources were read whole (SCRUM-603-2)", () => {
  test("read whole: the sentence gives the number of deals, and nothing more is offered", () => {
    renderList();
    expect(screen.getByText("4 open deals")).toBeTruthy();
    expect(headline()).toContain("2 deals need us.");
    expect(screen.getByText("5 in all")).toBeTruthy();
    expect(screen.queryByRole("button", { name: t("LoadMore") })).toBeNull();
  });

  test("more to load: the sentence speaks of what is shown, and the way to the rest stays", () => {
    const onLoadMore = vi.fn();
    renderList({ paging: { ...PARTIAL, onLoadMore } });
    expect(headline()).toContain("Of those shown so far, 2 deals need us.");
    expect(screen.queryByText(/\d open deals?/)).toBeNull();
    expect(screen.getByText("5 shown so far, and there are more")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: t("LoadMore") }));
    expect(onLoadMore).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["more can be loaded", PARTIAL],
    ["a page is on its way", { ...PARTIAL, canLoadMore: false, loadingMore: true }],
    ["nothing can be pressed right now", { ...PARTIAL, canLoadMore: false }],
  ])("nothing needs us among the rows, but %s: never 'nothing needs us'", (_name, paging) => {
    renderList({ rows: [decision], paging });
    expect(headline()).toContain("Of those shown so far, none is marked as needing us.");
    expect(headline()).not.toContain("Nothing needs us now.");
    expect(screen.queryByText(/in all$/)).toBeNull();
    expect(screen.getByRole("button", { name: t("LoadMore") }).hasAttribute("disabled")).toBe(!paging.canLoadMore);
  });

  test("nothing needs us, and all was read: only then is it said", () => {
    renderList({ rows: [decision, finished] });
    expect(headline()).toContain("Nothing needs us now.");
  });

  test("a deal nobody can place keeps the sentence from saying all is well", () => {
    renderList({ rows: [decision, silent] });
    expect(headline()).toContain("We could not tell where 1 deal stands.");
    expect(headline()).not.toContain("Nothing needs us now.");
  });

  test("loading says it is loading and claims nothing", () => {
    renderList({ rows: undefined, paging: { ...PARTIAL, canLoadMore: false } });
    expect(screen.getByRole("status").textContent).toBe(t("LoadingDeals"));
    expect(headline()).toBeUndefined();
    expect(document.body.textContent).toBe(t("LoadingDeals"));
  });

  test("no rows: 'no deals' only once all was read", () => {
    renderList({ rows: [] });
    expect(screen.getByText("No deals yet.")).toBeTruthy();
    cleanup();
    renderList({ rows: [], paging: PARTIAL });
    expect(screen.queryByText("No deals yet.")).toBeNull();
    expect(screen.getByText("No deal is shown yet, and there is more to load.")).toBeTruthy();
    expect(screen.getByRole("button", { name: t("LoadMore") })).toBeTruthy();
  });

  test("a search without a match says what was searched while more can load", () => {
    renderList({ paging: PARTIAL });
    fireEvent.change(screen.getByRole("textbox", { name: t("SearchDeals") }), { target: { value: "nobody" } });
    expect(screen.queryByText("No deal matches.")).toBeNull();
    expect(screen.getByText(/No match among those shown so far/)).toBeTruthy();
  });
});

describe("a row's facts are the server's", () => {
  test("price on the row; step, profit and the rest in its details, as served", () => {
    renderList(
      { rows: [dealRowFor({ amountLabel: null, dealNumber: 123 })] },
      servedFigures({ consigned: true, netProfitMinor: -125_000 })
    );
    const row = screen.getByTestId("deal-row-app_1");
    expect(fact(row, "price")?.textContent).toBe("Selling price: 15,000 JOD");
    expect(fact(row, "net-profit")).toBeNull();
    openDetails();
    expect(fact(row, "step")?.querySelector("[data-blocked]")?.textContent).toBe(
      `${t("StageCreditDecision")}${t("StageStateBlocked")}`
    );
    expect(fact(row, "consigned")).not.toBeNull();
    expect(fact(row, "financier")?.textContent).toBe("Jordan Auto Finance");
    const profit = fact(row, "net-profit")?.querySelector("dd");
    expect(profit?.textContent).toBe("-125 JOD");
    expect(profit?.querySelector("[data-negative]")).not.toBeNull();
  });

  test.each([
    ["CostAccessRequired", "DealsFigureNeedsCostAccess", true],
    ["FinanceAccessRequired", "DealsFigureNeedsFinanceAccess", true],
    ["ProfitNotCalculable", "DealsFigureNotCalculable", false],
  ])("a withheld net profit (%s) says why, and never shows a number", (reason, hint, locked) => {
    renderList({ rows: [handover] }, servedFigures({ netProfitMinor: null, netProfitReason: reason }));
    const profit = fact(openDetails(), "net-profit")?.querySelector("dd");
    expect(profit?.textContent).toBe(t(hint));
    expect(profit?.textContent).not.toMatch(/\d/);
    expect(profit?.querySelector("svg") !== null).toBe(locked);
  });

  test("a price the server withheld is locked, and one it could not serve is 'could not check': neither is a zero", () => {
    const row = dealRowFor({ amountLabel: null });
    renderList({ rows: [row] }, servedFigures({ sellingPriceMinor: null, sellingPriceReason: "FinanceAccessRequired" }));
    expect(fact(screen.getByTestId("deal-row-app_1"), "price")?.textContent).toBe(
      `Selling price: ${t("DealsFigureNeedsFinanceAccess")}`
    );
    cleanup();
    renderList({ rows: [row] }, null);
    expect(fact(screen.getByTestId("deal-row-app_1"), "price")?.textContent).toBe(`Selling price: ${t("WorkTurnUnknown")}`);
  });

  test("while a row's facts load it says so", () => {
    renderList({ rows: [dealRowFor({ amountLabel: null })] }, undefined);
    expect(fact(screen.getByTestId("deal-row-app_1"), "price")?.textContent).toContain(t("DealsFigureLoading"));
    expect(fact(openDetails(), "step")?.textContent).toContain(t("DealsFigureLoading"));
  });

  test("the date is named for what it is, in the reader's language (SCRUM-694)", () => {
    renderList({ rows: [handover, cash] });
    expect(fact(openDetails("app_1"), "date")?.textContent).toMatch(/^Last update.*Sep/);
    expect(fact(openDetails("sale_1"), "date")?.textContent).toMatch(/^Sale date/);
    expect(document.body.textContent).not.toMatch(/waiting (for|since) \d/i);
    cleanup();
    const arabic = (key: string) => ar[key] ?? key;
    render(<DealsListView rows={[handover]} paging={WHOLE} t={arabic} locale="ar" />);
    const row = screen.getByTestId("deal-row-app_1");
    fireEvent.click(within(row).getByRole("button"));
    expect(fact(row, "date")?.textContent).toMatch(/^آخر تحديث/);
    expect(fact(row, "date")?.textContent).not.toMatch(/Sep/);
  });
});
