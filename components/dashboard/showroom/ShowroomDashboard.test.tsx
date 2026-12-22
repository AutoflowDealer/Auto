import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
    useQueries: (queries: Record<string, { query: never; args: unknown }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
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
  useOrgSettings: () => ({ currency: "JOD", timezone: "Asia/Amman", enabledPaymentTypes: ["CASH", "INSTALLMENT"] }),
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
const nothingWaiting ={ payouts: { items: [], complete: true }, deliveries: { items: [], complete: true } };
const noQuietLeads = { activeCount: 4, quietCount: 0, unassignedQuietCount: 0, longestQuietDays: null, complete: true };
const noAgedStock = {
  availableCount: 3, cars: [], agedCount: 0, askingTotal: null, pricedCount: 0, currency: "JOD", complete: true,
};

const owner = { roleName: "OWNER", isSystemOwnerRole: true, permissions: [] };
const withPermissions = (...permissions: string[]) => ({ roleName: "Viewer", isSystemOwnerRole: false, permissions });

function show(member: object = owner) {
  return render(<ShowroomDashboard orgId={"org" as Id<"organizations">} member={member as never} />);
}
const askedFor = (name: string) => state.asked.some((query) => query.name === name);
const hrefOf = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.locale = "en";
  state.asked = [];
  state.answers = {
    "dashboardShowroom:soldCars": {
      current: month(12, [sold("sale-now", "NanoBox")]),
      previous: month(11, [sold("sale-a", "T03", true), sold("sale-b", "EV3")]),
      today: 22,
      daysLeft: 9,
    },
    "dashboardShowroom:waitingDeals": nothingWaiting,
    "dashboardShowroom:quietLeads": noQuietLeads,
    "dashboardShowroom:agingStock": noAgedStock,
    "reports:getSalesAndProfitReport": { totalRevenue: 9800, unknownMarginSaleCount: 0 },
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
  expect(first.textContent).toContain("Finance pending");
  expect(second.textContent).toContain("17 Nov");
  expect(second.textContent).not.toContain("Finance pending");
});

test("a deal ready for delivery joins this month's row once, even after its sale is recorded", () => {
  const ready = delivery("9", { salespersonName: "Sami" });
  const alreadySold = delivery("10", { saleId: "sale-now" });
  state.answers["dashboardShowroom:waitingDeals"] = {
    payouts: { items: [], complete: true },
    deliveries: { items: [ready, alreadySold], complete: true },
  };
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
  state.answers["dashboardShowroom:waitingDeals"] = {
    payouts: { items: [], complete: true },
    deliveries: { items: [delivery("9"), delivery("10", { handedOver: true, salespersonName: "Sami" })], complete: true },
  };
  show();
  expect(screen.getByText("Changan Model 9 is ready for delivery")).toBeTruthy();
  expect(hrefOf("Deliver car")).toBe("/org/applications/app-9/deal?stage=HANDOVER");
  const closing = screen.getByText("Changan Model 10 delivered, deal not closed yet");
  // The approval date is not the delivery date, so none is given.
  expect(closing.parentElement?.textContent).toMatch(/yetWith Sami, 11,100(\.000)? JOD$/);
  expect(hrefOf("Open deal")).toBe("/org/applications/app-10/deal");
  const drawn = within(screen.getByRole("list", { name: /December/ })).getByRole("link", { name: /Model 10/ });
  expect(drawn.textContent).toContain("Deal not closed");
  expect(drawn.textContent).not.toContain("Awaiting delivery");
});

test("every payout car opens its own deal and the button opens the oldest", () => {
  state.answers["dashboardShowroom:waitingDeals"] = {
    payouts: { items: [waiting("new", "sale-new", 5), waiting("old", null, 28)], complete: true },
    deliveries: { items: [], complete: true },
  };
  show();
  expect(screen.getByText("Finance payout not confirmed on 2 deals")).toBeTruthy();
  expect(hrefOf(/Model old.*28 days/)).toBe("/org/applications/app-old/deal?stage=DISBURSEMENT");
  expect(hrefOf(/Model new.*5 days/)).toBe("/org/sales/sale-new/deal?stage=DISBURSEMENT");
  expect(hrefOf("Confirm payout")).toBe("/org/applications/app-old/deal?stage=DISBURSEMENT");
  expect(screen.getByText(/Company old/).closest("p")?.textContent).toMatch(/Company old 11,100(\.000)? JOD, Company new/);
});

test("a withheld price leaves the row standing without a figure", () => {
  state.answers["dashboardShowroom:waitingDeals"] = {
    payouts: { items: [waiting("old", null, 28)], complete: true },
    deliveries: { items: [], complete: true },
  };
  state.answers["dealListRow:figures"] = null;
  show();
  const detail = screen.getByText(/Company old/).closest("p");
  expect(detail?.textContent).toBe("Changan Model old, Company old");
});

test("someone who may only look is offered the deal and the list, not the action", () => {
  state.answers["dashboardShowroom:waitingDeals"] = {
    payouts: { items: [waiting("old", null, 28)], complete: true },
    deliveries: { items: [delivery("9")], complete: true },
  };
  state.answers["dashboardShowroom:quietLeads"] = {
    activeCount: 18, quietCount: 16, unassignedQuietCount: 0, longestQuietDays: 67, complete: true,
  };
  show(withPermissions("view:sales", "view:leads"));
  expect(screen.getAllByRole("link", { name: "Open deal" })).toHaveLength(2);
  expect(hrefOf("Open list")).toBe("/org/leads?scope=quiet");
  for (const action of ["Confirm payout", "Deliver car", "Assign"]) {
    expect(screen.queryByRole("link", { name: action })).toBeNull();
  }
  expect(screen.queryByRole("button", { name: "New sale" })).toBeNull();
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
  state.answers["reports:getSalesAndProfitReport"] = { totalRevenue: 9800, unknownMarginSaleCount: 2 };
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

test("a failed read says so, never that all is clear, and can be tried again", () => {
  state.answers["dashboardShowroom:quietLeads"] = new Error("Synthetic failure");
  show();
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
  show();
  expect(screen.getByRole("alert").textContent).toContain("Unavailable");
  expect(screen.queryByText(/You have not sold/)).toBeNull();
  expect(screen.getByRole("heading", { name: "Needs your attention" })).toBeTruthy();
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
    availableCount: 14, agedCount: 0, askingTotal: 176_200, pricedCount: 2, currency: "JOD", complete: true,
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
  expect(screen.getByText("120 of 300 customers have gone quiet")).toBeTruthy();
  expect(container.querySelector("[data-person]")).toBeNull();
  expect(container.querySelector("[data-share-bar]")).toBeTruthy();
});

test("a busy month keeps every car reachable and named", () => {
  const cars = Array.from({ length: 40 }, (_, index) => sold(`s${index}`, "E-Star", index === 0));
  state.answers["dashboardShowroom:soldCars"] = {
    current: month(12, cars), previous: month(11, []), today: 22, daysLeft: 9,
  };
  show();
  const december = screen.getByRole("list", { name: /December.*40 cars/ });
  const links = within(december).getAllByRole("link");
  expect(links.map((link) => link.getAttribute("href"))).toEqual(
    cars.slice(0, 36).map((one) => `/org/sales/${one.saleId}/deal`),
  );
  expect(links[0].getAttribute("aria-label")).toBe("Changan E-Star 2025 · 17 Nov · Finance pending");
  expect(hrefOf("And 4 more")).toBe("/org/deals");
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
  expect(screen.getByText("One more would match November.")).toBeTruthy();
  expect(view.container.querySelector("[data-car='idle']")).toBeNull();

  serverHasAnswered = true;
  view.rerender(<ShowroomDashboard orgId={"org" as Id<"organizations">} member={owner as never} />);
  expect(screen.getByText("One car would match December.")).toBeTruthy();
  // The old subscription is let go once the new one has answered.
  state.asked = [];
  view.rerender(<ShowroomDashboard orgId={"org" as Id<"organizations">} member={owner as never} />);
  const stillAsked = state.asked.filter((query) => query.name === "dashboardShowroom:soldCars").map((query) => query.args);
  expect(new Set(stillAsked.map((args) => JSON.stringify(args)))).toEqual(
    new Set([JSON.stringify({ orgId: "org", refreshKey: keys[1] })]),
  );
});

test("Arabic reads as Arabic with Latin digits", () => {
  state.locale = "ar";
  show();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("الثلاثاء، 22 ديسمبر");
  expect(screen.getAllByRole("heading", { level: 2 })[0].textContent).toBe(
    "بعت سيارة واحدة هذا الشهر. سيارة واحدة تفصلك عن نوفمبر.",
  );
  expect(screen.getByText("لا شيء يحتاج متابعتك الآن.")).toBeTruthy();
});
