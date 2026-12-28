import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  asked, AT, BOOKS, CARS, GET, OPEN_ACCOUNTS, ORG, owed, resetServer, sectionOf, server, SETTLED, statement, supplier, theirs, usualSupplier,
  type OpenRow,
} from "./__fixtures__/suppliersServer";
import { leadOfSupplier, linkTo, openRow, openSupplier, text, textOf } from "./__fixtures__/openSuppliers";

vi.mock("convex/react", async () => (await import("./__fixtures__/suppliersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/suppliersServer")).nextNavigation);

const failed = () => new Error("synthetic failure");
const figures = () => textOf(screen.getByRole("region", { name: "In short" }));
const payButton = () => screen.queryByRole("button", { name: /^Pay / });
const accounts = (payables: OpenRow[], receivables: OpenRow[] = []) => {
  server.answers[OPEN_ACCOUNTS] = () => statement(sectionOf(payables), sectionOf(receivables));
};

beforeEach(() => {
  resetServer();
  usualSupplier();
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  // React reports every read that fails in these tests.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("what is needed now", () => {
  test("a late amount leads, with its days and one button to pay it", () => {
    accounts([
      owed("pay-2", 1_000_000, { dueDate: "2026-12-30" }),
      owed("pay-1", 9_500_000, { dueDate: "2026-12-12", daysOverdue: 10 }),
    ]);
    openSupplier();
    expect(leadOfSupplier()).toContain("We owe them 9,500 JOD, 10 days late.");
    expect(within(document.getElementById("supplier-now")!.closest("section")!).getByRole("button", { name: "Pay 9,500 JOD" })).toBeTruthy();
    expect(leadOfSupplier()).toContain("This one is for Car of pay-1.");
    expect(figures()).toContain("We owe10,500 JOD");
  });

  test("nothing late is said calmly, with the next due day", () => {
    accounts([owed("pay-1", 9_500_000, { dueDate: "2026-12-30", daysOverdue: -8 })]);
    openSupplier();
    expect(leadOfSupplier()).toContain("Next to payWe are not late. We owe them 9,500 JOD, due 30 Dec.");
  });

  test("being on time ourselves is not said of what they owe us", () => {
    accounts(
      [owed("pay-1", 9_500_000, { dueDate: "2026-12-22", daysOverdue: 0 }), owed("pay-2", 500_000, { dueDate: "2026-12-30", daysOverdue: -8 })],
      [theirs("claim-1", 3_000_000, { daysOverdue: 4, dueDate: "2026-12-18" })],
    );
    openSupplier();
    expect(leadOfSupplier()).toContain("We are not late. We owe them 10,000 JOD.");
    expect(figures()).toContain("3,000 JOD of it is late");
  });

  test("an amount without a recorded due date is not said to be on time, nor to be next", () => {
    const page = openSupplier();
    page.changed(() => accounts([owed("pay-1", 9_500_000)]));
    expect(leadOfSupplier()).toContain("We owe them 9,500 JOD.No due date is recorded for it.");
    expect(leadOfSupplier()).not.toMatch(/not late|Next to pay/);
    expect(payButton()).toBeTruthy();

    page.changed(() => accounts([owed("pay-1", 9_500_000), owed("pay-2", 500_000, { dueDate: "2026-12-30", daysOverdue: -8 })]));
    expect(leadOfSupplier()).toContain("We owe them 10,000 JOD.Part of it has no recorded due date.");
    expect(leadOfSupplier()).not.toMatch(/not late|Next to pay/);
  });

  test("a late amount in dispute is named apart, and never as the one that is needed or late", () => {
    const disputed = owed("pay-1", 5_000_000, { disputedMinor: 5_000_000, dueDate: "2026-12-02", daysOverdue: 20 });
    accounts([disputed, owed("pay-2", 2_000_000, { dueDate: "2026-12-30", daysOverdue: -8 })]);
    const page = openSupplier();
    expect(leadOfSupplier()).toContain("Next to payWe owe them 2,000 JOD, due 30 Dec.");
    expect(leadOfSupplier()).toContain("Another 5,000 JOD is in dispute. It is not paid until that is settled.");
    expect(leadOfSupplier()).toContain("Pay 2,000 JOD");
    expect(leadOfSupplier()).not.toMatch(/Needed from the accountant|late/);

    // Beside one that is late and can be paid, only that one's amount and days are said.
    page.changed(() => accounts([disputed, owed("pay-2", 2_000_000, { dueDate: "2026-12-19", daysOverdue: 3 })]));
    expect(leadOfSupplier()).toContain("Needed from the accountantWe owe them 2,000 JOD, 3 days late.");
    expect(leadOfSupplier()).toContain("Another 5,000 JOD is in dispute.");
  });

  test("what we owe and what they owe us stay two amounts", () => {
    accounts([owed("pay-1", 9_500_000)], [theirs("claim-1", 3_000_000)]);
    openSupplier();
    expect(figures()).toContain("We owe9,500 JOD");
    expect(figures()).toContain("They owe us3,000 JOD");
    expect(text()).not.toMatch(/6,500|12,500/);
  });

  test("currencies are not added", () => {
    accounts([owed("pay-1", 9_500_000), owed("pay-2", 100_000, { currency: "USD" })]);
    const page = openSupplier();
    expect(leadOfSupplier()).toContain("We owe them 9,500 JOD.");
    expect(figures()).toContain("9,500 JOD");
    expect(figures()).toContain("1,000 USD");

    const days = { dueDate: "2026-12-19", daysOverdue: 3 };
    page.changed(() => accounts([owed("pay-1", 9_500_000, days), owed("pay-2", 100_000, { currency: "USD", ...days })]));
    expect(leadOfSupplier()).toContain("We owe them 9,500 JOD, 3 days late.");
  });

  test("what they are late with in two currencies is not added", () => {
    const days = { daysOverdue: 2, dueDate: "2026-12-20" };
    accounts([], [theirs("claim-1", 500_000, days), theirs("claim-2", 100_000, { currency: "USD", ...days })]);
    openSupplier();
    expect(leadOfSupplier()).toContain("They owe us 500 JOD, and it is late.");
  });

  test("at the top, what they owe us and is in dispute is not said to be late", () => {
    const disputed = theirs("claim-1", 3_000_000, { disputedMinor: 3_000_000, daysOverdue: 4, dueDate: "2026-12-18" });
    accounts([], [disputed]);
    const page = openSupplier();
    expect(leadOfSupplier()).toContain("They owe us 3,000 JOD. No open amount is on us.3,000 JOD of what they owe us is in dispute.");
    expect(leadOfSupplier()).not.toContain("late");

    page.changed(() => accounts([], [disputed, theirs("claim-2", 500_000, { daysOverdue: 2, dueDate: "2026-12-20" })]));
    expect(leadOfSupplier()).toContain("They owe us 500 JOD, and it is late.");
  });

  test("when only they owe us, it says where their money is recorded", () => {
    accounts([], [theirs("claim-1", 3_000_000, { daysOverdue: 4, dueDate: "2026-12-18" })]);
    openSupplier();
    expect(leadOfSupplier()).toContain("They owe us 3,000 JOD, and it is late.");
    expect(leadOfSupplier()).toContain("open its record below");
    expect(payButton()).toBeNull();
  });

  test("an account read only in part shows no total and no calm line", () => {
    server.answers[OPEN_ACCOUNTS] = () =>
      statement(sectionOf([owed("pay-1", 9_500_000)], { totals: [], complete: false, incompleteReason: "ROW_LIMIT" }), sectionOf([]));
    openSupplier();
    expect(leadOfSupplier()).toContain("We could not read the whole account, so there is no total.");
    expect(figures()).toContain("We oweWe could not read it");
    expect(text()).not.toMatch(/We are not late|no open amount (with them|we owe)/i);
    expect(payButton()).toBeNull();
  });

  test("their side read only in part is never said to be nothing", () => {
    server.answers[OPEN_ACCOUNTS] = () => statement(sectionOf([]), sectionOf([], { complete: false, incompleteReason: "READ_BUDGET" }));
    openSupplier();
    expect(text()).not.toMatch(/no open amount (with them|they owe us)/i);
    expect(figures()).toContain("They owe usWe could not read it");
  });

  test("until the account answers, and when it fails, nothing is said about it", () => {
    server.answers[OPEN_ACCOUNTS] = () => undefined;
    const page = openSupplier();
    expect(text()).not.toMatch(/We are not late|owe them|JOD/);
    page.changed(() => { server.answers[OPEN_ACCOUNTS] = failed; });
    expect(screen.getByRole("alert").textContent).not.toContain("synthetic");
    expect(text()).not.toMatch(/We are not late|owe them|JOD/);
    expect(screen.getByRole("heading", { level: 1, name: "Bloom Motors" })).toBeTruthy();
  });

  test("both sides empty and read whole: nothing is needed", () => {
    accounts([]);
    openSupplier();
    expect(text()).toContain("There is no open amount with them, on either side.");
    // The account leaves out older records without a supplier, so the page never says that nothing is owed (SCRUM-879).
    expect(text()).toContain("Older records that are not linked to a supplier are not counted here.");
    expect(text()).not.toMatch(/owe them nothing|owes? us nothing/i);
    expect(payButton()).toBeNull();
  });
});

describe("who may see and pay", () => {
  test("without the cost permission no balance is asked for", () => {
    server.permissions = ["view:finance", "manage:finance"];
    openSupplier();
    expect(asked(OPEN_ACCOUNTS)).toEqual([]);
    expect(text()).toContain("Supplier accounts are with the accountant and the owner.");
    expect(text()).not.toContain("JOD");
    expect(payButton()).toBeNull();
    expect(screen.getByRole("button", { name: "Edit supplier" })).toBeTruthy();
  });

  test("without manage finance there is nothing to pay with", () => {
    server.permissions = ["view:finance", "view:cost_price"];
    openSupplier();
    expect(leadOfSupplier()).toContain("We owe them 9,500 JOD, 10 days late.");
    expect(leadOfSupplier()).toContain("Paying is with the accountant and the owner.");
    expect(payButton()).toBeNull();
    expect(screen.queryByRole("button", { name: "Edit supplier" })).toBeNull();
  });

  test("an amount in dispute is not offered for payment", () => {
    accounts([owed("pay-1", 9_500_000, { disputedMinor: 9_500_000 })]);
    openSupplier();
    expect(leadOfSupplier()).toContain("What we owe them is in dispute.");
    expect(payButton()).toBeNull();
  });
});

describe("the rest of the page", () => {
  test("closed rows ask only when they are opened, and correcting a payment is said to be off", () => {
    openSupplier();
    expect([...asked(SETTLED), ...asked(BOOKS), ...asked(CARS)]).toEqual([]);
    const paid = openRow("Paid and received before");
    expect(asked(SETTLED)).toEqual([{ orgId: ORG, supplierId: "bloom" }]);
    expect(textOf(paid)).toContain("Changing a recorded payment is switched off for now.");
    openRow("Their cars");
    expect(asked(CARS).map(({ kind }) => kind)).toEqual(["SOURCED", "OWNED"]);
    expect(asked(BOOKS)).toEqual([]);
  });

  test("a stopped supplier says so with the reason, and what we owe them can still be paid", () => {
    server.answers[GET] = () => supplier({ status: "INACTIVE", deactivatedReason: "Closed down" });
    openSupplier();
    expect(text()).toContain("No new car can be recorded from them.");
    expect(text()).toContain("Closed down");
    expect(payButton()).toBeTruthy();
  });

  test("closing the window that stops a supplier gives the keyboard back to its button", async () => {
    openSupplier();
    const stop = within(openRow("Supplier details")).getByRole("button", { name: "Stop working with them" });
    stop.focus();
    fireEvent.click(stop);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(stop));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("an open account leads to its record", () => {
    openSupplier();
    expect(linkTo("Car of pay-1")).toBe(`/${ORG}/inventory/pay-1`);
    expect(linkTo("All suppliers")).toBe(`/${ORG}/suppliers`);
  });
});
