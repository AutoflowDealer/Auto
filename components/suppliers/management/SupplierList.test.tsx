import { readFileSync } from "node:fs";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  account, asked, AT, BALANCES, balancesOf, list, named, NAMES, namesOf, ORG, resetServer, SEARCH, server, side,
} from "./__fixtures__/suppliersServer";
import { leadOfList, linkTo, openBalances, openList, openRow, text, textOf } from "./__fixtures__/openSuppliers";

vi.mock("convex/react", async () => (await import("./__fixtures__/suppliersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/suppliersServer")).nextNavigation);

const NONE_LATE = "No recorded due date for what we owe has passed.";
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
    expect(leadOfList()).toContain("We owe Bloom 9,500.500 JOD that is late. The oldest of it is 10 days late.");
    expect(linkTo("Open their account")).toBe(`/${ORG}/suppliers/bloom`);
  });

  // The server adds up a supplier's amounts and sends one day, that of the oldest: neither may be said of the other.
  test("an amount is never given the age of its oldest part", () => {
    list([named("Bloom"), named("Cedar")], [
      late("Bloom", 200_000, "2026-12-12"),
      account("Cedar", [side({ payableMinor: 300_000, overduePayableMinor: 100_000, oldestDueDate: "2026-12-19" })]),
    ]);
    openList();
    expect(leadOfList()).not.toMatch(/200 JOD, 10 days late/);
    expect(rowOf("Bloom")).toContain("All of it is late · The oldest is 10 days late");
    expect(rowOf("Cedar")).toContain("100 JOD of it is late · The oldest is 3 days late");
  });

  // A row does not say whether amounts without a recorded day stand beside the oldest one, and only 25 accounts are read.
  test("before anything is late, the day is the earliest recorded one, and nobody is said to be next", () => {
    const later = Array.from({ length: 24 }, (_, at) => account(`Later ${at}`, [side({ payableMinor: 100_000, oldestDueDate: "2027-01-20" })]));
    const bloom = account("Bloom", [side({ payableMinor: 200_000, oldestDueDate: "2026-12-30" })]);
    list([named("Bloom")], [...later, bloom, account("Sooner", [side({ payableMinor: 300_000, oldestDueDate: "2026-12-24" })])]);
    openList();
    expect(leadOfList()).toContain("We owe Bloom 200 JOD. The earliest recorded due day is 30 Dec.");
    expect(leadOfList()).toContain("No account we could read here has an earlier recorded day to pay. An amount can also have no recorded day.");
    expect(leadOfList()).toContain("25 accounts were checked here. There can be more.");
    expect(leadOfList()).not.toMatch(/Next to pay|Sooner/);
    expect(rowOf("Bloom")).toContain("Earliest recorded due day 30 Dec");
  });

  test("how many we owe is said of the accounts that were read, and each supplier counts once", () => {
    const open = (name: string) => account(name, [side({ payableMinor: 100_000 }), side({ currency: "USD", payableMinor: 5_000 })]);
    list([named("Bloom")], [open("Bloom"), open("Cedar"), ...settled, ...settled.slice(1).map((_, at) => account(`Quiet ${at}`)), open("Zain")]);
    openList();
    expect(leadOfList()).toContain("In the accounts we could read here, we owe 2 suppliers.");
    expect(leadOfList()).toContain("25 accounts were checked here. There can be more.");
    press("Check the next ones");
    expect(leadOfList()).toContain("We owe Zain 100 JOD.");
  });

  // The server's due day covers both sides, so beside an amount that is coming to us ours is not known.
  test("no day and no order is said while a due day is not known", () => {
    const known = account("Bloom", [side({ payableMinor: 200_000, oldestDueDate: "2027-02-20" })]);
    const unknown = account("Aroma", [side({ payableMinor: 100_000, receivableMinor: 50_000, oldestDueDate: "2026-12-23" })]);
    list([named("Aroma"), named("Bloom")], [known, unknown]);
    const page = openList();
    expect(leadOfList()).toContain("we owe 2 suppliers.");
    expect(leadOfList()).toContain("Not every due day is known here, so we do not say who comes first.");
    expect(leadOfList()).not.toMatch(/earliest|Bloom|Aroma/);

    page.changed(() => { server.answers[BALANCES] = balancesOf([unknown]); });
    expect(leadOfList()).toContain("We owe Aroma 100 JOD.");
    expect(leadOfList()).not.toMatch(/earliest|due/);

    // A late one leads whether or not the others have a day.
    page.changed(() => { server.answers[BALANCES] = balancesOf([unknown, late("Cedar", 300_000, "2026-12-19")]); });
    expect(leadOfList()).toContain("Needed from the accountantWe owe Cedar 300 JOD that is late.");
  });

  // The server's late amount includes what is in dispute, and it does not say how much of it is.
  test.each([["equal to", 5_000_000], ["less than", 3_000_000]])("a late amount %s the dispute is not said to be late, and does not come before one that is", (_, overduePayableMinor) => {
    const disputed = account("Bloom", [side({ payableMinor: 6_000_000, overduePayableMinor, disputedPayableMinor: 5_000_000, oldestDueDate: "2026-12-02" })]);
    list([named("Bloom"), named("Cedar")], [disputed]);
    const page = openList();
    expect(leadOfList()).toContain("We owe Bloom 6,000 JOD.5,000 JOD of what we owe them is in dispute.");
    expect(leadOfList()).not.toMatch(/late|Needed from the accountant/);
    expect(rowOf("Bloom")).toContain("5,000 JOD of it is in dispute");
    expect(rowOf("Bloom")).not.toContain("late");

    press("We are late");
    expect(rows()).toEqual([]);
    expect(text()).toContain("Where all that is late may be in dispute, we do not call it late here.");
    expect(text()).not.toMatch(/No recorded due date|None in the accounts/);

    page.changed(() => { server.answers[BALANCES] = balancesOf([disputed, late("Cedar", 300_000, "2026-12-19")]); });
    expect(leadOfList()).toContain("Needed from the accountantWe owe Cedar 300 JOD that is late. The oldest of it is 3 days late.");
    expect(rows()).toEqual(["Cedar"]);
  });

  test("a late amount above the dispute is late by at least the difference, and larger differences come first", () => {
    const partly = (name: string, overduePayableMinor: number) =>
      account(name, [side({ payableMinor: 12_000_000, overduePayableMinor, disputedPayableMinor: 100_000, oldestDueDate: "2026-12-02" })]);
    list([named("Bloom")], [account("Aroma", [side({ payableMinor: 900_000, oldestDueDate: "2026-12-23" })]), partly("Cedar", 200_000), partly("Bloom", 10_000_000)]);
    const page = openList();
    expect(leadOfList()).toContain("Needed from the accountantAt least 9,900 JOD of what we owe Bloom is late.");
    expect(leadOfList()).toContain("100 JOD of what we owe them is in dispute.");
    expect(rowOf("Bloom")).toContain("At least 9,900 JOD of it is late");
    // The oldest day may be that of the amount in dispute.
    expect(text()).not.toMatch(/days late/);
    press("We are late");
    expect(rows()).toEqual(["Cedar", "Bloom"]);
    expect(text()).not.toContain("may be in dispute");

    page.changed(() => { server.answers[BALANCES] = balancesOf([partly("Bloom", 10_000_000), late("Dahlia", 300_000, "2026-12-19")]); });
    expect(leadOfList()).toContain("We owe Dahlia 300 JOD that is late. The oldest of it is 3 days late.");
  });

  // 95 cents undisputed beside this dispute add up to a total that is rounded: the difference would be 96 cents.
  test("a total too large to be exact gives no figure for what is late", () => {
    const disputed = 9_007_199_254_740_900;
    const total = disputed + 95;
    expect(total - disputed).toBe(96);
    const usd = (more: object) => side({ currency: "USD", ...more });
    list([named("Bloom"), named("Aroma")], [
      account("Bloom", [usd({ payableMinor: total, overduePayableMinor: total, disputedPayableMinor: disputed })]),
      account("Aroma", [usd({ receivableMinor: total, overdueReceivableMinor: total, disputedReceivableMinor: disputed })]),
      account("Cedar", [usd({ payableMinor: total, overduePayableMinor: total })]),
    ]);
    openList();
    expect(text()).not.toMatch(/At least|0\.96|They are late/);
    for (const name of ["Bloom", "Aroma"]) {
      expect(rowOf(name)).toContain("There is a late or disputed amount in it. We cannot say exactly how much is late.");
      expect(rowOf(name)).toContain("90,071,992,547,409 USD of it is in dispute");
    }
    // Without a dispute it is late for certain, whatever the figure.
    press("We are late");
    expect(rows()).toEqual(["Cedar"]);
  });

  test("a supplier late in one currency and in dispute in another is shown, and only the other is left out", () => {
    list([named("Bloom")], [account("Bloom", [
      side({ currency: "USD", payableMinor: 90_000, overduePayableMinor: 90_000, oldestDueDate: "2026-12-12" }),
      side({ payableMinor: 5_000_000, overduePayableMinor: 5_000_000, disputedPayableMinor: 5_000_000, oldestDueDate: "2026-12-02" }),
    ])]);
    openList();
    expect(leadOfList()).toContain("We owe Bloom 900 USD that is late. The oldest of it is 10 days late.");
    press("We are late");
    expect(rows()).toEqual(["Bloom"]);
    expect(text()).toContain("Each currency is looked at by itself. Where all that is late may be in dispute, we do not call it late here. You find it under “We owe”.");
    expect(text()).not.toMatch(/Suppliers with an amount in dispute/);
  });

  test("nothing is said about all suppliers until every account was read", () => {
    list([named("Aroma")], settled);
    const read = server.answers[BALANCES];
    server.answers[BALANCES] = (args) => (args.cursor === "10" ? undefined : read(args));
    const page = openList();
    expect(text()).not.toMatch(/no (supplier has an )?open amount/i);
    expect(screen.getByText("Checking what we owe…")).toBeTruthy();

    page.changed(() => { server.answers[BALANCES] = balancesOf([...settled, account("Unread", [], false)]); });
    expect(leadOfList()).toContain("There is no open amount we owe in the accounts we could read here.");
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
    expect(leadOfList()).toContain("25 accounts were checked here. There can be more.");
    expect(leadOfList()).toContain("As of 22 Dec");
    expect(text()).not.toContain("Zain");
    press("Check the next ones");
    expect(asked(BALANCES).map(({ cursor }) => cursor)).toEqual([null, "5", "10", "15", "20", "25"]);
    expect(leadOfList()).toContain("We owe Zain 1 JOD that is late. The oldest of it is one day late.");
    press("Back to the ones before");
    expect(leadOfList()).toContain("25 accounts were checked here.");
  });

  test("a failed check says so and is asked again, while the names stay", () => {
    list([named("Aroma")], []);
    server.answers[BALANCES] = failed;
    openList();
    expect(screen.getByRole("alert").textContent).toContain("We could not check what we owe.");
    expect(rowOf("Aroma")).toContain("Their account was not checked here");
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
        side({ payableMinor: 6_000_001, receivableMinor: 500_000, netMinor: 5_500_001, overduePayableMinor: 6_000_001, disputedReceivableMinor: 250_000, oldestDueDate: "2026-12-12" }),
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
    expect(row).toContain("All of it is late");
    expect(text()).not.toContain("days late");
  });

  test("an account that was not read whole shows no amount, and one that was not checked says so", () => {
    list([named("Bloom"), named("Aroma")], [account("Bloom", [], false)]);
    openList();
    expect(rowOf("Bloom")).toContain("We could not read all of it");
    expect(rowOf("Aroma")).toContain("Their account was not checked here");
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
    press("We are late");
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
    press("We are late");
    expect(text()).toContain("None in the accounts we could read here.");
    expect(text()).not.toContain(NONE_LATE);
    page.changed(() => { server.answers[BALANCES] = read; });
    expect(text()).toContain(NONE_LATE);
  });

  test("an amount without a recorded due date is not said to be on time", () => {
    list([named("Bloom")], [account("Bloom", [side({ payableMinor: 10_000 })])]);
    openList();
    press("We are late");
    expect(text()).toContain(NONE_LATE);
    expect(text()).not.toMatch(/not late/i);
  });

  test("the one for late amounts names its side, and what they are late with is not hidden by it", () => {
    list([named("Bloom")], [account("Bloom", [side({ receivableMinor: 5_000, overdueReceivableMinor: 5_000, oldestDueDate: "2026-12-12" })])]);
    openList();
    press("We are late");
    expect(text()).toContain(NONE_LATE);
    press("They owe us");
    expect(rowOf("Bloom")).toContain("They are late");
  });

  test("they are not said to be late while all of it may be in dispute", () => {
    const theirsLate = { receivableMinor: 5_000, overdueReceivableMinor: 5_000, oldestDueDate: "2026-12-12" };
    list([named("Bloom")], [account("Bloom", [side({ ...theirsLate, disputedReceivableMinor: 5_000 })])]);
    openList();
    expect(rowOf("Bloom")).toContain("They owe us 5 JOD5 JOD of it is in dispute");
    expect(rowOf("Bloom")).not.toContain("late");
  });

  test("typing a name while one is on searches every supplier by name", () => {
    some();
    server.answers[SEARCH] = () => ({ rows: [named("Bloom")], truncated: false });
    openList();
    press("We are late");
    vi.useFakeTimers({ now: AT });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "blo" } });
    act(() => { vi.advanceTimersByTime(250); });
    expect(asked(SEARCH)).toEqual([{ orgId: ORG, query: "blo" }]);
    expect(rows()).toEqual(["Bloom"]);
    press("We are late");
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
    expect(rows()).toEqual(["Aroma"]);
  });
});

describe("a new day on an open page", () => {
  /** 23 December in Amman. The reads for it answer only what `then` says. */
  function theNextDay(then: (args: Record<string, unknown>) => unknown) {
    const read = server.answers[BALANCES];
    server.answers[BALANCES] = (args) => (args.nowMs === AT ? read(args) : then(args));
    act(() => { vi.advanceTimersByTime(24 * 3_600_000); });
    expect(asked(BALANCES).at(-1)?.nowMs).toBe(AT + 24 * 3_600_000);
  }
  beforeEach(() => { vi.useFakeTimers({ now: AT }); });

  test("until its accounts are read, yesterday's say nothing about all suppliers", () => {
    list([named("Aroma")], settled);
    const page = openList();
    expect(leadOfList()).toContain("No supplier has an open amount we owe.");
    expect(leadOfList()).toContain("All 12 accounts were checked.");
    press("We are late");
    expect(text()).toContain(NONE_LATE);

    // Not one read has answered, then only the first of three.
    theNextDay(() => undefined);
    const claims = /No supplier has|No recorded due date|accounts were checked|There is no open amount/;
    expect(text()).not.toMatch(claims);
    page.changed(() => { server.answers[BALANCES] = (args) => (args.cursor === null ? balancesOf(settled)(args) : undefined); });
    expect(text()).not.toMatch(claims);

    page.changed(() => { server.answers[BALANCES] = balancesOf(settled); });
    expect(text()).toContain(NONE_LATE);
    expect(leadOfList()).toContain("All 12 accounts were checked.");
    expect(leadOfList()).toContain("As of 23 Dec");
  });

  test("yesterday's amounts stay in view under yesterday's date, with yesterday's days", () => {
    list([named("Aroma")], [late("Aroma", 2_000_000, "2026-12-12"), ...settled]);
    const page = openList();
    theNextDay(() => undefined);
    expect(leadOfList()).toContain("The oldest of it is 10 days late.");
    expect(leadOfList()).toContain("These amounts are from 22 Dec. We are checking them again…");
    expect(leadOfList()).not.toContain("23 Dec");
    expect(rowOf("Aroma")).toContain("The oldest is 10 days late");

    page.changed(() => { server.answers[BALANCES] = balancesOf([late("Aroma", 2_000_000, "2026-12-12"), ...settled]); });
    expect(leadOfList()).toContain("The oldest of it is 11 days late.");
    expect(leadOfList()).toContain("As of 23 Dec");
    expect(text()).not.toContain("22 Dec");
  });

  test("a new check that fails does not leave yesterday's answer standing", () => {
    list([named("Aroma")], settled);
    openList();
    theNextDay(failed);
    expect(screen.getByRole("alert").textContent).toContain("We could not check what we owe.");
    expect(text()).not.toMatch(/No supplier has|accounts were checked/);
  });
});

test("the address that notices link to opens the list on what we owe, and the feature map says it is that one", () => {
  list([named("Aroma"), named("Clear 1")], [late("Aroma", 2_000_000, "2026-12-19"), ...settled]);
  openBalances();
  expect(screen.getByRole("button", { name: "We owe" }).getAttribute("aria-pressed")).toBe("true");
  expect(rows()).toEqual(["Aroma"]);

  expect(readFileSync("convex/supplierDueAlerts.ts", "utf8")).toContain("link: `/${orgId}/suppliers/balances`");
  const { features } = JSON.parse(readFileSync("regression/feature-map.json", "utf8")) as { features: { route: string; entryPoints: { from: string }[] }[] };
  expect(features.filter(({ entryPoints }) => entryPoints.some(({ from }) => from === "convex/supplierDueAlerts.ts")).map(({ route }) => route))
    .toEqual(["/[orgId]/suppliers/balances"]);
});

test("closing the window that adds a supplier gives the keyboard back to its button", async () => {
  list([named("Aroma")], []);
  openList();
  const add = screen.getByRole("button", { name: "Add supplier" });
  add.focus();
  fireEvent.click(add);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  await waitFor(() => expect(document.activeElement).toBe(add));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a name with its tax number, and when a supplier is paid, are in reach", () => {
  list([named("Bloom", { legalName: "Bloom Trading LLC", taxId: "1234", taxJurisdiction: "JO" })], []);
  server.answers[NAMES] = namesOf([named("Bloom", { legalName: "Bloom Trading LLC", taxId: "1234", taxJurisdiction: "JO" })], "CanLoadMore");
  openList();
  expect(rowOf("Bloom")).toContain("Bloom Trading LLC");
  expect(rowOf("Bloom")).toContain("JO · 1234");
  expect(within(openRow("When is a supplier paid?")).getByText("We owe nothing for a car a supplier left with us until it sells.")).toBeTruthy();
});
