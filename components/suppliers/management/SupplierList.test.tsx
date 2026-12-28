import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  account, asked, AT, BALANCES, balancesOf, list, named, NAMES, namesOf, ORG, resetServer, SEARCH, server, side,
} from "./__fixtures__/suppliersServer";
import { leadOfList, linkTo, openBalances, openList, openRow, text, textOf } from "./__fixtures__/openSuppliers";

vi.mock("convex/react", async () => (await import("./__fixtures__/suppliersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/suppliersServer")).nextNavigation);

const failed = () => new Error("synthetic failure");
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const rowOf = (name: string) => textOf(screen.getByRole("link", { name }).closest("li"));
const rows = () => [...document.querySelectorAll("li a")].map((link) => link.textContent);
/** Twelve suppliers to whom nothing is owed. */
const settled = Array.from({ length: 12 }, (_, at) => account(`Clear ${at}`));
const late = (name: string, minor: number, day: string) =>
  account(name, [side({ payableMinor: minor, overduePayableMinor: minor, oldestDueDate: day })]);

beforeEach(() => {
  resetServer();
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  // React reports every read that fails in these tests.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the top of the list", () => {
  test("names the supplier who has waited longest, how late we are, and opens their account", () => {
    list([named("Aroma")], [late("Aroma", 2_000_000, "2026-12-19"), ...settled.slice(0, 4), late("Bloom", 9_500_500, "2026-12-12")]);
    openList();
    expect(leadOfList()).toContain("We owe Bloom 9,500.500 JOD, 10 days late.");
    expect(linkTo("Open their account")).toBe(`/${ORG}/suppliers/bloom`);
  });

  test("nothing is said about all suppliers until every account was read", () => {
    list([named("Aroma")], settled);
    const read = server.answers[BALANCES];
    server.answers[BALANCES] = (args) => (args.cursor === "10" ? undefined : read(args));
    const page = openList();
    expect(text()).not.toMatch(/no (supplier has an )?open amount/i);
    expect(screen.getByText("Checking what we owe…")).toBeTruthy();

    page.changed(() => { server.answers[BALANCES] = balancesOf([...settled, account("Unread", [], false)]); });
    expect(leadOfList()).toContain("No open amount we owe among the suppliers we have checked so far.");
    expect(leadOfList()).toContain("One of them could not be read in full.");
    expect(text()).not.toContain("No supplier has an open amount we owe.");

    page.changed(() => { server.answers[BALANCES] = (args) => (args.cursor === "10" ? failed() : read(args)); });
    expect(leadOfList()).toContain("Then we could not read on.");
    expect(text()).not.toContain("No supplier has an open amount we owe.");

    page.changed(() => { server.answers[BALANCES] = read; });
    expect(leadOfList()).toContain("No supplier has an open amount we owe.");
    expect(leadOfList()).toContain("Older records that are not linked to a supplier are not counted here.");
    expect(leadOfList()).toContain("All 12 accounts were checked.");
  });

  test("checks 25 at a time, and the next ones start where the last answer stopped", () => {
    const many = Array.from({ length: 27 }, (_, at) => account(`Clear ${at}`));
    list([named("Aroma")], [...many, late("Zain", 1_000, "2026-12-21")]);
    openList();
    expect(leadOfList()).toContain("25 accounts were checked. There are more.");
    expect(leadOfList()).toContain("As of 22 Dec");
    expect(text()).not.toContain("Zain");
    press("Check the next ones");
    expect(asked(BALANCES).map(({ cursor }) => cursor)).toEqual([null, "5", "10", "15", "20", "25"]);
    expect(leadOfList()).toContain("We owe Zain 1 JOD, one day late.");
    press("Back to the ones before");
    expect(leadOfList()).toContain("25 accounts were checked.");
  });

  test("a failed check says so and is asked again, while the names stay", () => {
    list([named("Aroma")], []);
    server.answers[BALANCES] = failed;
    openList();
    expect(screen.getByRole("alert").textContent).toContain("We could not check what we owe.");
    expect(rowOf("Aroma")).toContain("Not checked yet");
    expect(text()).not.toMatch(/synthetic|No supplier has an open amount|No open account/);
  });

  test("without the cost permission no balance is asked for", () => {
    list([named("Aroma")], [late("Aroma", 2_000_000, "2026-12-19")]);
    server.permissions = ["view:finance", "manage:finance"];
    openList();
    expect(asked(BALANCES)).toEqual([]);
    expect(text()).toContain("Supplier accounts are with the accountant and the owner.");
    expect(rowOf("Aroma")).not.toMatch(/JOD|checked|open account/);
    expect(screen.queryByRole("button", { name: "We owe" })).toBeNull();
  });
});

describe("a supplier in the list", () => {
  test("what we owe and what they owe us stay two amounts", () => {
    list([named("Bloom")], [
      account("Bloom", [
        side({ payableMinor: 6_000_001, receivableMinor: 500_000, netMinor: 5_500_001, overduePayableMinor: 6_000_001, disputedPayableMinor: 250_000, oldestDueDate: "2026-12-12" }),
        side({ currency: "USD", receivableMinor: 7_500, netMinor: -7_500 }),
      ]),
    ]);
    openList();
    const row = rowOf("Bloom");
    expect(row).toContain("We owe 6,000.001 JOD");
    expect(row).toContain("They owe us 500 JOD");
    expect(row).toContain("They owe us 75 USD");
    expect(row).toContain("250 JOD of it is in dispute");
    expect(text()).not.toMatch(/5,500|6,500/);
    // The oldest due day may be theirs, so no days are counted from it.
    expect(row).toContain("Late");
    expect(text()).not.toContain("days late");
  });

  test("an account that was not read whole shows no amount, and one that was not checked says so", () => {
    list([named("Bloom"), named("Aroma")], [account("Bloom", [], false)]);
    openList();
    expect(rowOf("Bloom")).toContain("We could not read all of it");
    expect(rowOf("Aroma")).toContain("Not checked yet");
    expect(text()).not.toContain("No open account");
  });
});

describe("the filters", () => {
  const some = () => list(
    [named("Aroma"), named("Bloom"), named("Closed", { status: "INACTIVE" })],
    [late("Aroma", 2_000_000, "2026-12-19"), account("Bloom", [side({ payableMinor: 10_000 })]), account("Closed", [side({ receivableMinor: 5_000 })])],
  );

  test("by money show the accounts that were read, stopped suppliers among them", () => {
    some();
    openList();
    expect(rows()).toEqual(["Aroma", "Bloom"]);
    press("We owe");
    expect(rows()).toEqual(["Aroma", "Bloom"]);
    press("Late");
    expect(rows()).toEqual(["Aroma"]);
    press("They owe us");
    expect(rows()).toEqual(["Closed"]);
    press("Stopped");
    expect(rows()).toEqual(["Closed"]);
    expect(asked(NAMES).at(-1)).toEqual({ orgId: ORG, status: "INACTIVE" });
  });

  test("say 'none' only when every account was read", () => {
    list([named("Aroma")], settled);
    const read = server.answers[BALANCES];
    server.answers[BALANCES] = (args) => (args.cursor === "5" ? failed() : read(args));
    const page = openList();
    press("Late");
    expect(text()).toContain("None among the accounts we have checked so far.");
    expect(text()).not.toContain("Nothing is late.");
    page.changed(() => { server.answers[BALANCES] = read; });
    expect(text()).toContain("Nothing is late.");
  });

  test("typing a name while one is on searches every supplier by name", () => {
    some();
    server.answers[SEARCH] = () => ({ rows: [named("Bloom")], truncated: false });
    openList();
    press("Late");
    vi.useFakeTimers({ now: AT });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "blo" } });
    act(() => { vi.advanceTimersByTime(250); });
    expect(asked(SEARCH)).toEqual([{ orgId: ORG, query: "blo" }]);
    expect(rows()).toEqual(["Bloom"]);
    press("Late");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(rows()).toEqual(["Aroma"]);
  });
});

test("the address that notices link to opens the list on what we owe", () => {
  list([named("Aroma"), named("Clear 1")], [late("Aroma", 2_000_000, "2026-12-19"), ...settled]);
  openBalances();
  expect(screen.getByRole("button", { name: "We owe" }).getAttribute("aria-pressed")).toBe("true");
  expect(rows()).toEqual(["Aroma"]);
});

test("a name with its tax number, and when a supplier is paid, are in reach", () => {
  list([named("Bloom", { legalName: "Bloom Trading LLC", taxId: "1234", taxJurisdiction: "JO" })], []);
  server.answers[NAMES] = namesOf([named("Bloom", { legalName: "Bloom Trading LLC", taxId: "1234", taxJurisdiction: "JO" })], "CanLoadMore");
  openList();
  expect(rowOf("Bloom")).toContain("Bloom Trading LLC");
  expect(rowOf("Bloom")).toContain("JO · 1234");
  expect(within(openRow("When is a supplier paid?")).getByText("We owe nothing for a car a supplier left with us until it sells.")).toBeTruthy();
});
