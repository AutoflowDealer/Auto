import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { ShowroomDashboard } from "./ShowroomDashboard";

const NOW = Date.UTC(2026, 11, 22, 9);
const DAY = 86_400_000;
const state = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  /** What each query answers; an Error is a failed read, a missing name is still loading. */
  answers: {} as Record<string, unknown>,
  asked: [] as { name: string; args: unknown }[],
  /** Queries the page stopped subscribing to, in order; `closed` is the set just replaced. */
  dropped: [] as string[],
  closed: [] as string[],
  /** Null is what the server answers someone without view:settings. */
  settings: null as object | null,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: unknown) => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    state.asked.push({ name, args });
    const answer = state.answers[name];
    return typeof answer === "function" ? answer(args) : answer;
  };
  return {
    useQuery: (ref: never, args: unknown) => {
      const result = read(ref, args);
      if (result instanceof Error) throw result;
      return result;
    },
    useQueries: (queries: Record<string, { query: never; args: unknown }>) => {
      const names = Object.values(queries).map(({ query }) => getFunctionName(query)).join();
      useEffect(() => {
        const live = names.split(",");
        state.dropped.push(...state.closed.filter((name) => !live.includes(name)));
        return () => { state.closed = live; };
      }, [names]);
      return Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)]));
    },
    usePaginatedQuery: (ref: never, args: unknown) => {
      read(ref, args);
      return { results: [], status: "Exhausted", loadMore: vi.fn() };
    },
  };
});
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: state.locale,
    t: (key: keyof typeof dictionaries.en) => dictionaries[state.locale][key] ?? key,
  }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({
  useOrgSettings: () => state.settings,
}));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ canManageFinance: true }) }));

const car = (model: string) => ({ make: "Changan", model, year: 2025 });
const sold = (id: string, model: string, payoutPending = false) => ({
  saleId: id, applicationId: null, vehicle: car(model), saleDate: Date.UTC(2026, 10, 17), dealNumber: 1, payoutPending,
});
const month = (number: number, cars: ReturnType<typeof sold>[], complete = true) => ({
  year: 2026, month: number, start: Date.UTC(2026, number - 1, 1), end: Date.UTC(2026, number, 1) - 1, cars, complete,
});
const waiting = (id: string, saleId: string | null, days: number) => ({
  applicationId: `app-${id}`, saleId, dealNumber: 2, vehicle: car(`Model ${id}`),
  companyName: `Company ${id}`, companyLabelKey: null, since: NOW - days * DAY,
});
const delivery = (id: string, facts: object = {}) => ({
  ...waiting(id, null, 3), salespersonName: null, handedOver: false, ...facts,
});
const waitingDeals = (payouts: object[], deliveries: object[]) => ({
  payouts: { items: payouts, complete: true }, deliveries: { items: deliveries, complete: true },
});
const noQuietLeads = { activeCount: 4, quietCount: 0, unassignedQuietCount: 0, longestQuietDays: null, complete: true };
const noAgedStock = {
  availableCount: 3, cars: [], agedCount: 0, askingTotal: null, pricedCount: 0, currency: "JOD", complete: true,
};
const payments = (late: number, due: number, cheques: number, facts: object = {}) => ({
  overdueReceivables: { count: late, amount: late * 1800 },
  collectionsDueToday: { count: due, amount: due * 700 },
  chequesDueThisWeek: { count: cheques, amount: cheques * 250 },
  truncated: false, currency: "JOD", ...facts,
});
/** A month's report: this many sales, this many of them left out of the total. */
const report = (totalRevenue: number, sales: number, unknownMarginSaleCount: number) => ({
  totalRevenue, unknownMarginSaleCount, sales: Array.from({ length: sales }, (_, index) => ({ _id: `row-${index}` })),
});

const owner = { roleName: "OWNER", isSystemOwnerRole: true, permissions: [] };
const withPermissions = (...permissions: string[]) => ({ roleName: "Viewer", isSystemOwnerRole: false, permissions });

const page = (member: object) => <ShowroomDashboard orgId={"org" as Id<"organizations">} member={member as never} />;
const show = (member: object = owner) => render(page(member));
/** A failed read is asked again once by itself before it says so. */
const showFailed = () => { const view = show(); minutes(0.05); return view; };
const line =(text: string) => screen.getByText((_text, element) => element?.tagName === "P" && element.textContent === text);
const redraw = (view: ReturnType<typeof show>) => view.rerender(page(owner));
/** Amounts hold their currency with a space that does not break. */
const plainSpaces = (element: Element | null) => element?.textContent?.replace(/\u00a0/g, " ");
const askedFor = (name: string) => state.asked.some((query) => query.name === name);
const hrefOf = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.locale = "en";
  Object.assign(state, { asked: [], dropped: [], closed: [] });
  state.settings = { currency: "JOD", timezone: "Asia/Amman", enabledPaymentTypes: ["CASH", "INSTALLMENT"] };
  state.answers = {
    "dashboardShowroom:soldCars": {
      current: month(12, [sold("sale-now", "NanoBox")]),
      previous: month(11, [sold("sale-a", "T03", true), sold("sale-b", "EV3")]),
      today: 22,
      daysLeft: 9,
    },
    "dashboardShowroom:waitingDeals": waitingDeals([], []),
    "dashboardShowroom:quietLeads": noQuietLeads,
    "dashboardShowroom:agingStock": noAgedStock,
    "dashboard:todayForRole": payments(0, 0, 0),
    "reports:getSalesAndProfitReport": report(9800, 1, 0),
    "dashboard:dataQualityStats": { customersMissingPhone: 0, customersMissingEmail: 0, vehiclesWithVinWarning: 0 },
    "dealListRow:figures": { sellingPriceMinor: 11_100_000, currency: "JOD" },
    "dashboardLiquidity:liquidity": null,
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("each sold car opens its own deal and says when its finance is not confirmed", () => {
  show();
  const november = screen.getByRole("list", { name: /November/ });
  const [first, second] = within(november).getAllByRole("link");
  expect(first.getAttribute("href")).toBe("/org/sales/sale-a/deal");
  expect(first.textContent).toContain("Payout not confirmed");
  expect(second.textContent).toContain("17 Nov");
  expect(second.textContent).not.toContain("Payout not confirmed");
});

test("a deal ready for delivery joins this month's row once, even after its sale is recorded", () => {
  const ready = delivery("9", { salespersonName: "Sami" });
  const alreadySold = delivery("10", { saleId: "sale-now" });
  state.answers["dashboardShowroom:waitingDeals"] = waitingDeals([], [ready, alreadySold]);
  const { container } = show();
  const december = screen.getByRole("list", { name: /December/ });
  const links = within(december).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "/org/sales/sale-now/deal",
    "/org/applications/app-9/deal?stage=HANDOVER",
  ]);
  expect(links[1].textContent).toContain("Awaiting delivery");
  // Two cars last month, two drawn this month: nothing left to outline.
  expect(container.querySelector("[data-car='outline']")).toBeNull();
});

test("a delivered car is never called ready: its row opens the deal to close it", () => {
  const delivered = delivery("10", { handedOver: true, salespersonName: "Sami" });
  state.answers["dashboardShowroom:waitingDeals"] = waitingDeals([], [delivery("9"), delivered]);
  show();
  expect(line("Changan Model 9 is ready for delivery")).toBeTruthy();
  expect(hrefOf("Hand it over")).toBe("/org/applications/app-9/deal?stage=HANDOVER");
  const closing = line("Changan Model 10 delivered, deal not closed yet");
  // The approval date is not the delivery date, so none is given.
  expect(closing.parentElement?.textContent).toMatch(/yetWith Sami, 11,100(\.000)? JOD$/);
  expect(hrefOf("Open deal")).toBe("/org/applications/app-10/deal");
  const drawn = within(screen.getByRole("list", { name: /December/ })).getByRole("link", { name: /Model 10/ });
  expect(drawn.textContent).toContain("Deal not closed");
  expect(drawn.textContent).not.toContain("Awaiting delivery");
});

test("every payout car opens its own deal and the button opens the oldest", () => {
  state.answers["dashboardShowroom:waitingDeals"] = waitingDeals([waiting("new", "sale-new", 5), waiting("old", null, 28)], []);
  show();
  expect(screen.getByText("Finance payout not confirmed yet on 2 deals")).toBeTruthy();
  expect(hrefOf(/Model old.*28 days/)).toBe("/org/applications/app-old/deal?stage=DISBURSEMENT");
  expect(hrefOf(/Model new.*5 days/)).toBe("/org/sales/sale-new/deal?stage=DISBURSEMENT");
  expect(hrefOf("Confirm payout")).toBe("/org/applications/app-old/deal?stage=DISBURSEMENT");
  expect(screen.getByText(/Company old/).closest("p")?.textContent).toMatch(/Company old 11,100(\.000)? JOD, Company new/);
});

test("a withheld price leaves the row standing without a figure", () => {
  state.answers["dashboardShowroom:waitingDeals"] = waitingDeals([waiting("old", null, 28)], []);
  state.answers["dealListRow:figures"] = null;
  show();
  const detail = screen.getByText(/Company old/).closest("p");
  expect(detail?.textContent).toBe("Changan Model old, Company old");
});

test("someone who may only look is offered the deal and the list, not the action", () => {
  state.answers["dashboardShowroom:waitingDeals"] = waitingDeals([waiting("old", null, 28)], [delivery("9")]);
  state.answers["dashboardShowroom:quietLeads"] = {
    activeCount: 18, quietCount: 16, unassignedQuietCount: 0, longestQuietDays: 67, complete: true,
  };
  show(withPermissions("view:sales", "view:leads"));
  expect(screen.getAllByRole("link", { name: "Open deal" })).toHaveLength(2);
  expect(hrefOf("Open list")).toBe("/org/leads?scope=quiet");
  for (const action of ["Confirm payout", "Hand it over", "Assign them"]) {
    expect(screen.queryByRole("link", { name: action })).toBeNull();
  }
  expect(screen.queryByRole("link", { name: "New sale" })).toBeNull();
});

test("nothing is asked for that the person may not see", () => {
  show(withPermissions("view:sales", "view:reports"));
  expect(askedFor("dashboardShowroom:soldCars")).toBe(true);
  // Revenue needs the cost-price permission too, and is left out rather than shown as zero.
  for (const name of [
    "dashboardShowroom:quietLeads",
    "dashboardShowroom:agingStock",
    "reports:getSalesAndProfitReport",
    "dashboardLiquidity:liquidity",
  ]) expect(askedFor(name), name).toBe(false);
  expect(screen.queryByText(/JOD/)).toBeNull();
});

test("a manager without reports access does not subscribe to cash", () => {
  show({ roleName: "Manager", isSystemOwnerRole: false, permissions: ["view:sales"] });
  expect(askedFor("dashboardLiquidity:liquidity")).toBe(false);
  cleanup();
  show({ roleName: "Manager", isSystemOwnerRole: false, permissions: ["view:sales", "view:reports"] });
  expect(askedFor("dashboardLiquidity:liquidity")).toBe(true);
});

test("each month's revenue is the report's own figure for that month's dates", () => {
  state.answers["reports:getSalesAndProfitReport"] = report(9800, 5, 2);
  show();
  const ranges = state.asked.filter((query) => query.name === "reports:getSalesAndProfitReport").map((query) => query.args);
  expect(ranges).toContainEqual({ orgId: "org", startDate: Date.UTC(2026, 11, 1), endDate: Date.UTC(2027, 0, 1) - 1 });
  expect(ranges).toContainEqual({ orgId: "org", startDate: Date.UTC(2026, 10, 1), endDate: Date.UTC(2026, 11, 1) - 1 });
  expect(screen.getAllByText("9,800")).toHaveLength(2);
  expect(screen.getAllByText("Incomplete total")).toHaveLength(2);
});

test("a revenue report that is refused shows no figure", () => {
  state.answers["reports:getSalesAndProfitReport"] = null;
  show();
  expect(screen.getByRole("list", { name: /December/ })).toBeTruthy();
  expect(screen.queryByText("0")).toBeNull();
  expect(screen.queryByText(/JOD/)).toBeNull();
});

test("a month whose every sale is left out of the report has no figure, while a real zero stays zero", () => {
  state.answers["reports:getSalesAndProfitReport"] = ({ startDate }: { startDate: number }) =>
    startDate === Date.UTC(2026, 11, 1) ? report(0, 3, 3) : report(0, 0, 0);
  show();
  const [december, november] = screen.getAllByText("Revenue").map((label) => label.parentElement?.textContent);
  expect(december).toBe("Revenue Unavailable");
  expect(november).toBe("Revenue 0 JOD");
  expect(screen.queryByText("Incomplete total")).toBeNull();
});

test("a failed month's revenue can be tried again, and a new month starts without the old failure", () => {
  let december: unknown = new Error("Synthetic failure");
  state.answers["reports:getSalesAndProfitReport"] = ({ startDate }: { startDate: number }) =>
    startDate === Date.UTC(2026, 11, 1) ? december : report(7300, 2, 0);
  const view = show();
  expect(screen.getAllByText("7,300")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Unavailable");
  // The row for "this month" now shows January, whose report did not fail.
  state.answers["dashboardShowroom:soldCars"] = {
    current: { ...month(1, []), year: 2027, start: Date.UTC(2027, 0, 1) }, previous: month(11, []), today: 1, daysLeft: 30,
  };
  redraw(view);
  expect(screen.queryByRole("alert")).toBeNull();
  cleanup();
  state.answers["dashboardShowroom:soldCars"] = { current: month(12, []), previous: month(11, []), today: 22, daysLeft: 9 };
  show();
  december = report(9800, 1, 0);
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }));
  expect(screen.getByText("9,800")).toBeTruthy();
});

test("late customer payments come first, open the receivables and stop the all clear", () => {
  state.answers["dashboard:todayForRole"] = payments(3, 1, 2);
  state.answers["dashboardShowroom:quietLeads"] = { ...noQuietLeads, activeCount: 9, quietCount: 5, longestQuietDays: 8 };
  show();
  const [first] = within(screen.getByRole("region", { name: "Needs you" })).getAllByRole("listitem");
  expect(first.textContent).toContain("3 payments are late");
  expect(plainSpaces(first)).toContain("5,400 JOD, 1 payment due today, 2 cheques due this week");
  expect(within(first).getByRole("link", { name: "View payments" }).getAttribute("href")).toBe("/org/accounting/dues");
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
});

test.each([
  ["due today", payments(0, 2, 1), "2 payments due today", "1,400 JOD, 1 cheque due this week"],
  // The server adds cheques up whatever their currency, so their sum is never shown.
  ["cheques", payments(0, 0, 4), "4 cheques due this week", undefined],
])("without anything more urgent the payments row is titled by %s", (_case, answer, title, detail) => {
  state.answers["dashboard:todayForRole"] = answer;
  show();
  expect(plainSpaces(screen.getByText(title).nextElementSibling)).toBe(detail);
});

test("payments that hit the reading limit are a floor without amounts", () => {
  state.answers["dashboard:todayForRole"] = payments(2000, 0, 6, { truncated: true });
  show();
  const title = screen.getByText("At least 2000 payments are late");
  expect(title.nextElementSibling?.textContent).toBe("At least 6 cheques due this week");
  expect(title.parentElement?.textContent).not.toContain("JOD");
});

test("customer payments follow view:finance, and all is clear only once they are read", () => {
  state.answers["dashboard:todayForRole"] = payments(3, 0, 0);
  show(withPermissions("view:sales", "view:leads", "view:vehicles"));
  expect(askedFor("dashboard:todayForRole")).toBe(false);
  expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
  cleanup();
  show(withPermissions("view:finance"));
  expect(screen.getByText("3 payments are late")).toBeTruthy();
  cleanup();
  state.answers["dashboard:todayForRole"] = undefined;
  show();
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
  cleanup();
  state.answers["dashboard:todayForRole"] = new Error("Synthetic failure");
  showFailed();
  expect(screen.getByRole("alert").textContent).toContain("Customer payments Unavailable");
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
});

test("New sale is offered only to someone who may both open the sales page and record a sale", () => {
  for (const permissions of [["create:sales"], ["view:sales"], ["view:sales", "create:sales"]]) {
    show(withPermissions(...permissions));
    expect(screen.queryAllByRole("link", { name: "New sale" }).length, permissions.join()).toBe(permissions.length - 1);
    cleanup();
  }
});

test("without settings the day is the server's and the currency one the person was already given", () => {
  // 01:30 on the 23rd in Amman, still the 22nd where the dealership is.
  vi.setSystemTime(Date.UTC(2026, 11, 22, 22, 30));
  state.settings = null;
  state.answers["dashboardShowroom:agingStock"] = { ...noAgedStock, currency: "USD" };
  show(withPermissions("view:sales", "view:reports", "view:cost_price", "view:vehicles"));
  expect(screen.getByRole("heading", { level: 1, name: "Dashboard: Tuesday, 22 December" })).toBeTruthy();
  expect(screen.getByText("9 days left this month")).toBeTruthy();
  expect(screen.getAllByText("Revenue")[0].parentElement?.textContent).toBe("Revenue 9,800 USD");
  cleanup();
  // Stock is still loading, so its currency may yet come: no figure and no verdict.
  state.answers["dashboardShowroom:agingStock"] = undefined;
  show(withPermissions("view:sales", "view:reports", "view:cost_price", "view:vehicles"));
  expect(screen.queryByText(/9,800|Unavailable/)).toBeNull();
  cleanup();
  // Nothing this person may read states a currency.
  show(withPermissions("view:sales", "view:reports", "view:cost_price"));
  expect(screen.getAllByText("Revenue")[0].parentElement?.textContent).toBe("Revenue Unavailable");
  expect(screen.queryByText(/9,800/)).toBeNull();
});

test("loading and all clear are said once in one polite region, not again on every refresh", () => {
  state.answers["dashboardShowroom:quietLeads"] = undefined;
  const view = show();
  const region = within(screen.getByRole("region", { name: "Needs you" })).getByRole("status");
  expect(region.textContent).toBe("Loading...");
  state.answers["dashboardShowroom:quietLeads"] = noQuietLeads;
  redraw(view);
  expect(region.isConnected).toBe(true);
  expect(region.textContent).toBe("Nothing needs you right now.");
  const changes = new MutationObserver(() => {});
  changes.observe(region, { childList: true, characterData: true, subtree: true });
  act(() => { vi.advanceTimersByTime(3 * 60 * 60_000); });
  expect(changes.takeRecords()).toEqual([]);
  changes.disconnect();
});

test("a failed read says so, never that all is clear, and can be tried again", () => {
  state.answers["dashboardShowroom:quietLeads"] = new Error("Synthetic failure");
  showFailed();
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain("Unavailable");
  expect(alert.textContent).not.toContain("Synthetic failure");
  state.answers["dashboardShowroom:quietLeads"] = noQuietLeads;
  fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
  act(() => { vi.advanceTimersByTime(1); });
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
});

test("a failed sales read leaves the rest of the page standing", () => {
  state.answers["dashboardShowroom:soldCars"] = new Error("Synthetic failure");
  showFailed();
  expect(screen.getByRole("alert").textContent).toContain("Unavailable");
  expect(screen.queryByText(/You have not sold/)).toBeNull();
  expect(screen.getByRole("heading", { name: "Needs you" })).toBeTruthy();
});

test("a read that stopped at its cap is never an empty list or a full count", () => {
  state.answers["dashboardShowroom:quietLeads"] = { ...noQuietLeads, complete: false };
  state.answers["dashboardShowroom:agingStock"] = {
    ...noAgedStock, cars: [{ vehicleId: "v", ...car("E-Star"), ageDays: 45 }], askingTotal: 5000, complete: false,
  };
  show();
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
  expect(screen.getAllByText(/there may be more/)).toHaveLength(2);
  expect(screen.getByText("At least 1 car reaches 60 days")).toBeTruthy();
  expect(screen.queryByText(/5,000/)).toBeNull();
});

test("cars reaching 60 days open the stock list narrowed to those cars", () => {
  state.answers["dashboardShowroom:agingStock"] = {
    thresholdDateUtc: Date.UTC(2027, 0, 11), availableCount: 14, agedCount: 0, askingTotal: 176_200, pricedCount: 2, currency: "JOD", complete: true,
    cars: [{ vehicleId: "v1", ...car("E-Star"), ageDays: 44 }, { vehicleId: "v2", ...car("NanoBox"), ageDays: 40 }],
  };
  show();
  const title = screen.getByText("2 of 14 cars reach 60 days");
  expect(title.parentElement?.textContent).toMatch(/By 11 January, asking 176,200(\.000)?\sJOD/);
  expect(hrefOf("Review prices")).toBe("/org/vehicles?status=AVAILABLE&sort=oldest&minAge=40");
});

const gaps = { customersMissingPhone: 12, customersMissingEmail: 5, vehiclesWithVinWarning: 1 };

test("records with gaps stay separate counts, each opening the list that holds them", () => {
  state.answers["dashboard:dataQualityStats"] = gaps;
  show();
  expect(hrefOf("12 customers without a phone, 5 customers without an email")).toBe("/org/customers");
  expect(hrefOf("1 car VIN to check")).toBe("/org/vehicles");
});

test("records with gaps follow the person's own access and are gone at zero", () => {
  state.answers["dashboard:dataQualityStats"] = gaps;
  show(withPermissions("view:vehicles"));
  expect(screen.queryByText(/without a phone/)).toBeNull();
  expect(screen.getByRole("link", { name: "1 car VIN to check" })).toBeTruthy();
  cleanup();
  state.asked = [];
  show(withPermissions("view:sales", "view:leads"));
  expect(askedFor("dashboard:dataQualityStats")).toBe(false);
  cleanup();
  state.answers["dashboard:dataQualityStats"] = { customersMissingPhone: 0, customersMissingEmail: 0, vehiclesWithVinWarning: 0 };
  show();
  expect(screen.queryByText("Records to check:")).toBeNull();
});

test.each([["refused", null], ["failed", new Error("Synthetic failure")]])(
  "a %s records read says unavailable and never none",
  (_case, answer) => {
    state.answers["dashboard:dataQualityStats"] = answer;
    show();
    expect(screen.getByText("Records to check: Unavailable")).toBeTruthy();
    expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
  },
);

test("large counts become a bar instead of hundreds of pictures", () => {
  state.answers["dashboardShowroom:quietLeads"] = {
    activeCount: 300, quietCount: 120, unassignedQuietCount: 0, longestQuietDays: 67, complete: true,
  };
  const { container } = show();
  expect(screen.getByText("120 of 300 leads have gone quiet")).toBeTruthy();
  expect(container.querySelector("[data-person]")).toBeNull();
  expect(container.querySelector("[data-share-bar]")).toBeTruthy();
});

test("a busy month keeps every car reachable and named", () => {
  const cars = Array.from({ length: 40 }, (_, index) => sold(`s${index}`, "E-Star", index === 0));
  state.answers["dashboardShowroom:soldCars"] = { current: month(12, cars), previous: month(11, []), today: 22, daysLeft: 9 };
  show();
  const december = screen.getByRole("list", { name: /December.*40 cars/ });
  const links = within(december).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual(
    cars.slice(0, 36).map((one) => `/org/sales/${one.saleId}/deal`),
  );
  expect(links[0].getAttribute("aria-label")).toBe("Changan E-Star 2025 · 17 Nov · Payout not confirmed");
  expect(hrefOf("And 4 more")).toBe("/org/deals");
});

/** Like Convex's client: re-asked, it repeats the same object until the server answers; each read of a failure is a new Error. */
function answerPaymentsAgain(last: unknown) {
  const server = { answer: undefined as unknown };
  state.answers["dashboard:todayForRole"] = () => {
    if (state.dropped.includes("dashboard:todayForRole")) last = server.answer ?? last;
    return last instanceof Error ? new Error(last.message) : last;
  };
  return server;
}
const paymentsDropped = () => state.dropped.filter((name) => name === "dashboard:todayForRole");
const minutes = (count: number) => act(() => { vi.advanceTimersByTime(count * 60_000); });

test("the next quiet lead refreshes only the lead count between hourly dashboard reads", () => {
  const keys = new Set<number>();
  state.answers["dashboardShowroom:quietLeads"] = ({ refreshKey }: { refreshKey: number }) => {
    keys.add(refreshKey);
    return keys.size === 1
      ? { ...noQuietLeads, nextQuietAt: NOW + 120_000 }
      : { ...noQuietLeads, quietCount: 1, longestQuietDays: 7 };
  };
  show(withPermissions("view:sales", "view:leads", "view:vehicles"));
  minutes(1);
  expect(keys.size).toBe(1);
  minutes(1);
  expect(keys.size).toBe(2);
  expect(hrefOf("Open list")).toBe("/org/leads?scope=quiet");
  minutes(1);
  expect(keys.size).toBe(2);
  for (const name of ["dashboardShowroom:soldCars", "dashboardShowroom:agingStock"]) {
    const asked = state.asked.filter((call) => call.name === name).map((call) => JSON.stringify(call.args));
    expect(new Set(asked).size).toBe(1);
  }
});

test.each([
  ["nothing owed", payments(0, 0, 0), "Nothing needs you right now."],
  ["late payments", payments(3, 0, 0), "3 payments are late"],
])("yesterday's answer of %s is gone at midnight and asked again a minute later", (_case, yesterday, sentence) => {
  // 23:59:30 in Amman, so the clock ticks at half past each minute.
  vi.setSystemTime(Date.UTC(2026, 11, 22, 20, 59, 30));
  const server = answerPaymentsAgain(yesterday);
  const view = show();
  const placeholders = () => view.container.querySelectorAll("[aria-labelledby=showroom-attention] li[aria-hidden]").length;
  expect(screen.getByText(sentence)).toBeTruthy();
  // At 00:00:30 nothing is asked yet; from 00:01:30 the client repeats yesterday's object.
  for (const asked of [0, 1, 1]) {
    minutes(1);
    expect(paymentsDropped().length).toBe(asked);
    expect(screen.queryByText(sentence)).toBeNull();
    expect(placeholders()).toBe(1);
  }
  server.answer = structuredClone(yesterday);
  redraw(view);
  expect(screen.getByText(sentence)).toBeTruthy();
  expect(placeholders()).toBe(0);
  minutes(30);
  expect(paymentsDropped()).toEqual(["dashboard:todayForRole"]);
});

test.each([
  [payments(0, 0, 0), "Nothing needs you right now."],
  [payments(3, 0, 0), "3 payments are late"],
])("the hourly look at payments keeps the last answer on screen until the new one arrives", (before, sentence) => {
  const server = answerPaymentsAgain(before);
  const view = show();
  for (const step of [60, 1, 1]) {
    minutes(step);
    expect(screen.getByText(sentence)).toBeTruthy();
  }
  expect(paymentsDropped()).toEqual(["dashboard:todayForRole"]);
  server.answer = payments(4, 0, 0);
  redraw(view);
  expect(screen.getByText("4 payments are late")).toBeTruthy();
  expect(screen.queryByText(sentence)).toBeNull();
});

test("payments that failed can be tried again without showing an older answer", () => {
  const server = answerPaymentsAgain(payments(3, 0, 0));
  server.answer = new Error("Synthetic failure");
  const view = show();
  for (const step of [61, 1, 1]) minutes(step);
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }));
  minutes(1);
  expect(screen.queryByText("3 payments are late")).toBeNull();
  expect(screen.queryByText("Nothing needs you right now.")).toBeNull();
  server.answer = payments(2, 0, 0);
  redraw(view);
  expect(screen.getByText("2 payments are late")).toBeTruthy();
});

test("leaving the page while a read is being asked again leaves no timer behind", () => {
  state.answers["dashboardShowroom:quietLeads"] = new Error("Synthetic failure");
  const retried = showFailed();
  fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" }));
  retried.unmount();
  expect(vi.getTimerCount()).toBe(0);
  const refreshed = show();
  minutes(61);
  expect(paymentsDropped()).toEqual(["dashboard:todayForRole"]);
  refreshed.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("a page left open rolls into the new month without losing what is on screen", () => {
  // 23:58 on 31 December in Amman.
  vi.setSystemTime(Date.UTC(2026, 11, 31, 20, 58));
  const december = state.answers["dashboardShowroom:soldCars"];
  const january = {
    current: { ...month(1, []), year: 2027 }, previous: month(12, [sold("sale-now", "NanoBox")]), today: 1, daysLeft: 30,
  };
  const keys: number[] = [];
  let serverHasAnswered = false;
  state.answers["dashboardShowroom:soldCars"] = ({ refreshKey }: { refreshKey: number }) => {
    if (!keys.includes(refreshKey)) keys.push(refreshKey);
    if (refreshKey === keys[0]) return december;
    return serverHasAnswered ? january : undefined;
  };
  const view = show();
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(keys).toHaveLength(1);

  act(() => { vi.advanceTimersByTime(60_000); });
  expect(keys).toHaveLength(2);
  // The new answer is still on its way: December stays, and no skeleton shows.
  expect(screen.getByText(/One more would match November\.$/)).toBeTruthy();
  expect(view.container.querySelector("[data-car='idle']")).toBeNull();

  serverHasAnswered = true;
  redraw(view);
  expect(screen.getByText(/One car would match December\.$/)).toBeTruthy();
  // The old subscription is let go once the new one has answered.
  state.asked = [];
  redraw(view);
  const stillAsked = state.asked.filter((query) => query.name === "dashboardShowroom:soldCars").map((query) => JSON.stringify(query.args));
  expect(new Set(stillAsked)).toEqual(new Set([JSON.stringify({ orgId: "org", refreshKey: keys[1] })]));
});

test("Arabic reads as Arabic with Latin digits", () => {
  state.locale = "ar";
  show();
  expect(screen.getByRole("heading", { level: 1, name: "الرئيسية: الثلاثاء، 22 ديسمبر" })).toBeTruthy();
  expect(screen.getAllByRole("heading", { level: 2 })[0].textContent).toBe(
    "بعت سيارة وحدة هالشهر. سيارة وحدة بتفصلك عن نوفمبر.",
  );
  expect(screen.getByText("ما في شي محتاجك هلأ.")).toBeTruthy();
});
