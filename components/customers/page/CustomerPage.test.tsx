import { act, fireEvent, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { asked, customer, id, ORG, owes, resetServer, router, server } from "@/components/customers/__fixtures__/customersServer";
import {
  AT, DAY, deal, debt, deposit, facts, FACTS, figures, GET, guarantor, GUARANTORS, hasRow, lead, linkTo, now, openCustomer, openRow, quote, relations,
  RELATIONS, sale, summaryOf, task, text, textOf, usualCustomer,
} from "@/components/customers/__fixtures__/openCustomer";

vi.mock("convex/react", async () => (await import("@/components/customers/__fixtures__/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("@/components/customers/__fixtures__/customersServer")).nextNavigation);
vi.mock("@/components/deposits/QuoteDepositManager", () => ({ QuoteDepositManager: () => null }));

const MANAGER = [
  "view:customers", "view:finance", "view:sales", "view:leads", "view:settings", "create:leads", "create:sales", "edit:customers", "delete:customers", "approve:requests",
];
const without = (...taken: string[]) => MANAGER.filter((one) => !taken.includes(one));
const failed = () => new Error("synthetic failure");
const pending = () => undefined;

beforeEach(() => {
  resetServer();
  vi.useFakeTimers({ now: AT });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  // React and the page both report the reads that fail in these tests.
  vi.spyOn(console, "error").mockImplementation(() => {});
  server.permissions = MANAGER;
  usualCustomer();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("what is needed now, the most pressing first", () => {
  /** Everything at once. Each test takes the first away. */
  function everything() {
    server.answers[GET] = () => customer("Aida", { phone: undefined });
    server.answers[FACTS] = () => facts({ owed: owes(300, 120), deals: { rows: [deal()] } });
    server.answers[RELATIONS] = () => relations({ deposits: [deposit({ origin: "OPENING", openingRefundReserved: true })] });
  }

  test("late money, then a started refund, then an open deal, then money that is not late, then a held deposit, then the phone, then nothing", () => {
    everything();
    const page = openCustomer();
    expect(now()).toContain("Needed from accounting");
    expect(now()).toContain("They owe us 300 JOD. 120 JOD of it is late.");
    expect(linkTo("Open collections")).toContain("section=receivables");

    page.changed(() => { server.answers[FACTS] = () => facts({ owed: owes(300), deals: { rows: [deal()] } }); });
    expect(now()).toContain("Needed from you now");
    expect(now()).toContain("A refund of 100.000 JOD was started, and it is not recorded as paid yet.");
    expect(screen.getByRole("button", { name: "Continue the refund" })).toBeTruthy();

    page.changed(() => { server.answers[RELATIONS] = () => relations({ deposits: [deposit()] }); });
    expect(now()).toContain("They have an open deal on 2022 Open Car.");
    expect(linkTo("Open the deal")).toBe(`/${ORG}/sales/sale-9/deal`);

    page.changed(() => { server.answers[FACTS] = () => facts({ owed: owes(300) }); });
    expect(now()).toContain("They owe us 300 JOD, and none of it is late.");

    page.changed(() => { server.answers[FACTS] = () => facts(); });
    expect(now()).toContain("We hold a deposit of 100.000 JOD for them, and they have no open deal.");

    page.changed(() => { server.answers[RELATIONS] = () => relations({ deposits: [deposit({ status: "REFUNDED" })] }); });
    expect(now()).toContain("Their phone number is missing.");
    expect(screen.getByRole("button", { name: "Add the number" })).toBeTruthy();

    page.changed(() => { server.answers[GET] = () => customer("Aida"); });
    expect(now()).toContain("Nothing is needed");
    expect(now()).toContain("They owe nothing and have no open deal.");
    expect(linkTo("Make a quote", document.getElementById("customer-now")!.closest("section")!)).toBe(`/${ORG}/sales?customerId=Aida`);
  });

  test("a refund that this person may not approve is somebody else's turn", () => {
    everything();
    server.permissions = without("approve:requests");
    server.answers[FACTS] = () => facts();
    openCustomer();
    expect(now()).toContain("Needed from whoever approves refunds");
    expect(screen.queryByRole("button", { name: "Continue the refund" })).toBeNull();
    openRow("Money and deposits");
    expect(screen.queryByRole("button", { name: /refund/i })).toBeNull();
  });

  test("a cut list of deposits is never called clear, nor counted as if it were whole", () => {
    server.answers[RELATIONS] = () => relations({ depositsTruncated: true });
    const page = openCustomer();
    expect(now()).toContain("We could not read all their deposits.");
    expect(now()).not.toContain("Nothing is needed");
    page.changed(() => { server.answers[RELATIONS] = () => relations({ deposits: [deposit()], depositsTruncated: true }); });
    expect(now()).toMatch(/We hold a deposit of 100\.000 JOD for them.*There may be more/);
    page.changed(() => { server.answers[RELATIONS] = () => relations({ deposits: [deposit()] }); });
    expect(now()).not.toContain("There may be more");
  });

  test("the button for the deposits opens their row and gives it the keyboard, as often as it is pressed", () => {
    server.answers[RELATIONS] = () => relations({ deposits: [deposit()] });
    openCustomer();
    const show = () => fireEvent.click(screen.getByRole("button", { name: "Show the deposits" }));
    const row = [...document.querySelectorAll("details")].find((one) => one.textContent?.startsWith("Money and deposits"))!;
    show();
    expect(row.open).toBe(true);
    expect(document.activeElement).toBe(row.querySelector("summary"));
    row.open = false;
    show();
    expect(row.open).toBe(true);
  });

  test("several open deals are counted, and no number is given when not all were read", () => {
    const rows = [deal(), deal({ id: "sale-8" as Id<"sales"> }), deal({ id: "sale-7" as Id<"sales">, open: false })];
    server.answers[FACTS] = () => facts({ deals: { rows } });
    const page = openCustomer();
    expect(now()).toContain("They have 2 open deals.");
    page.changed(() => { server.answers[FACTS] = () => facts({ deals: { rows, complete: false } }); });
    expect(now()).toContain("They have an open deal on 2022 Open Car.");
    expect(now()).not.toContain("2 open");
  });
});

describe("nothing is said to be none, clear or missing before it was read", () => {
  const NONE = /owe nothing|Nothing is needed|no open deal|None|No deposit|has no deposits|No deals yet|No sales yet|No quotes yet|Nothing recorded|Nothing yet/;
  const openAll = () => ["Deals", "Money and deposits", "Quotes", "What they asked about", "What happened"].forEach(openRow);

  test("while what they owe and their deals are pending", () => {
    server.answers[FACTS] = pending;
    openCustomer();
    expect(now()).toBe("");
    openRow("Deals");
    expect(text()).not.toMatch(/owe nothing|Nothing is needed|no open deal|No deals yet/);
    expect(figures()).not.toContain("None");
    expect(text()).toContain("No sales yet");
  });

  test("while everything about their dealings is pending", () => {
    server.answers[FACTS] = pending;
    server.answers[RELATIONS] = pending;
    server.answers[GUARANTORS] = pending;
    openCustomer();
    openAll();
    openRow("Guarantor");
    expect(text()).not.toMatch(NONE);
  });

  test("while only their deposits, sales and quotes are pending", () => {
    server.answers[RELATIONS] = pending;
    openCustomer();
    expect(now()).toBe("");
    openAll();
    expect(text()).not.toMatch(/Nothing is needed|No deposit|has no deposits|No deals yet|No sales yet|No quotes yet|Nothing recorded|Nothing yet/);
  });

  test("while only their guarantors are pending", () => {
    server.answers[GUARANTORS] = pending;
    openCustomer();
    expect(textOf(openRow("Guarantor"))).not.toContain("None");
  });

  test("a read that failed says so at the top, and works again when it is tried again", () => {
    server.answers[FACTS] = failed;
    const page = openCustomer();
    expect(now()).toContain("We could not read what they owe. Do not confirm they are clear until we can.");
    expect(figures()).toMatch(/Owes us.*Could not check/);
    fireEvent.click(within(document.getElementById("customer-now")!.closest("section")!).getByRole("button", { name: "Try again" }));
    page.changed(() => { server.answers[FACTS] = () => facts(); });
    act(() => { vi.advanceTimersByTime(60); });
    expect(now()).toContain("Nothing is needed");
  });

  test("a failed read of the deposits is said, never no deposit", () => {
    server.answers[RELATIONS] = failed;
    openCustomer();
    expect(now()).toContain("We could not read their deposits.");
    openAll();
    expect(text()).not.toMatch(/Nothing is needed|No deposit|has no deposits|No deals yet|No sales yet|No quotes yet|Nothing recorded|Nothing yet/);
    expect(screen.getAllByRole("alert").length).toBeGreaterThan(0);
  });

  test("a part of the debts gives no amount at the top or in the figures, and never clears them", () => {
    server.answers[FACTS] = () => facts({ owed: { ...owes(300, 300, false), items: [debt()] } });
    openCustomer();
    expect(now()).toContain("Do not confirm they are clear until accounting checks.");
    expect(now() + figures()).not.toContain("300");
    expect(textOf(openRow("Money and deposits"))).toContain("We could not read all that they owe, so no total is shown.");
  });

  test("a part of the deals never says there is none open", () => {
    server.answers[FACTS] = () => facts({ deals: { complete: false } });
    openCustomer();
    expect(now()).toContain("We could not read all their deals.");
    expect(figures()).toMatch(/Open deals.*Could not check/);
    expect(textOf(openRow("Deals"))).toContain("There may be more.");
    expect(text()).not.toContain("No deals yet");
  });

  test("an answer stays in view while it is asked again on the same day, and yesterday's does not", () => {
    server.permissions = without("view:settings");
    const page = openCustomer();
    expect(now()).toContain("Nothing is needed");
    server.answers[FACTS] = pending;
    const before = asked(FACTS).length;
    act(() => { vi.advanceTimersByTime(15 * 60_000); });
    expect(asked(FACTS).length).toBe(before + 1);
    expect(now()).toContain("Nothing is needed");
    act(() => { vi.advanceTimersByTime(DAY); });
    expect(now()).toBe("");
    page.changed(() => { server.answers[FACTS] = () => facts(); });
    expect(now()).toContain("Nothing is needed");
  });

  test.each([
    ["due today, which may be late once the dealership's day is over", AT - (AT % DAY), false],
    ["due next week", AT - (AT % DAY) + 7 * DAY, true],
  ])("while the day is asked about again, an answer with a debt %s", (_name, dueDate, stays) => {
    server.permissions = without("view:settings");
    server.answers[FACTS] = () => facts({ owed: { ...owes(100, 40), items: [debt({ late: false, dueDate, outstandingAmount: 60 })] } });
    openCustomer();
    expect(figures()).toMatch(/40.* late/);
    server.answers[FACTS] = pending;
    act(() => { vi.advanceTimersByTime(15 * 60_000); });
    expect(/40.* late/.test(figures())).toBe(stays);
  });

  test("the day is asked about again on the quarter itself, whenever the page was opened", () => {
    server.permissions = without("view:settings");
    vi.setSystemTime(AT + 14 * 60_000 + 40_000);
    openCustomer();
    const before = asked(FACTS).length;
    act(() => { vi.advanceTimersByTime(20_000); });
    expect(asked(FACTS).length).toBe(before + 1);
  });
});

describe("who may see what", () => {
  function rich() {
    server.answers[FACTS] = () => facts({ owed: { ...owes(300, 120), items: [debt()] }, deals: { rows: [deal()] } });
    server.answers[RELATIONS] = () => relations({ deposits: [deposit()], sales: [sale()], quotes: [quote()], leads: [lead()], tasks: [task()] });
  }
  const openHistory = () => textOf(openRow("What happened"));

  test("without the money permission there is no word about what they owe", () => {
    rich();
    server.permissions = without("view:finance");
    openCustomer();
    openRow("Money and deposits");
    expect(text()).not.toMatch(/owe|300|120|late\b/i);
    expect(now()).toContain("They have an open deal on 2022 Open Car.");
  });

  test("without the sales permission there is no word about deals, sales, quotes or deposits, whatever the server sent", () => {
    rich();
    server.permissions = without("view:sales");
    openCustomer();
    expect(hasRow("Deals")).toBe(false);
    expect(hasRow("Quotes")).toBe(false);
    expect(hasRow("Money and deposits")).toBe(false);
    openRow("What they owe");
    openHistory();
    expect(text()).not.toMatch(/deposit|deal|sale|quote|100\.000|Sold Car|Open Car|Sportage|14,250/i);
    expect(now()).toContain("They owe us 300 JOD");
  });

  test("with neither, nobody asks what they owe, and the calm says nothing about money or deals", () => {
    rich();
    server.permissions = ["view:customers"];
    openCustomer();
    expect(asked(FACTS)).toEqual([]);
    expect(now()).toContain("Their phone number is here if you need it.");
    expect(text()).not.toMatch(/owe|deal|deposit|money/i);
    expect(screen.queryAllByRole("button")).toEqual([]);
  });

  test("money and sales withdrawn while the page is open leave with it", () => {
    rich();
    const page = openCustomer();
    openRow("Money and deposits");
    page.changed(() => { server.permissions = ["view:customers"]; });
    expect(text()).not.toMatch(/owe|deal|deposit|300|100\.000/i);
  });

  test.each([
    ["edit:customers", ["Edit the details", "Edit work and income", "Add a guarantor"]],
    ["delete:customers", ["Remove the customer"]],
  ])("without %s its buttons are not there", (permission, names) => {
    const page = openCustomer();
    openRow("Work and income");
    openRow("Guarantor");
    for (const name of names) expect(screen.getByRole("button", { name })).toBeTruthy();
    page.changed(() => { server.permissions = without(permission); });
    for (const name of names) expect(screen.queryByRole("button", { name })).toBeNull();
  });

  test("a new lead and a new quote each need their own permission, and a request is enough", () => {
    server.permissions = without("create:sales", "create:leads");
    const page = openCustomer();
    expect(linkTo("Make a quote")).toBeUndefined();
    expect(linkTo("Add a lead")).toBeUndefined();
    page.changed(() => { server.permissions = [...without("create:sales", "create:leads"), "create:sales:request", "create:leads:request"]; });
    expect(screen.getAllByRole("link", { name: "Make a quote" })[0].getAttribute("href")).toBe(`/${ORG}/sales?customerId=Aida`);
    expect(linkTo("Add a lead")).toBe(`/${ORG}/leads?customerId=Aida`);
  });

  test("what was written about a lead is shown with it", () => {
    server.answers[RELATIONS] = () => relations({ leads: [lead({ notes: "Wants it before the holiday" })] });
    openCustomer();
    expect(textOf(openRow("What they asked about"))).toContain("Wants it before the holiday");
  });

  test("what they asked about is a link only for who may see leads", () => {
    rich();
    const page = openCustomer();
    openRow("What they asked about");
    expect(linkTo("2019 Asked Car")).toBe(`/${ORG}/leads/lead-1`);
    page.changed(() => { server.permissions = without("view:leads"); });
    expect(linkTo("2019 Asked Car")).toBeUndefined();
    expect(text()).toContain("2019 Asked Car");
  });

  test("someone who may not see customers sees none of the page", () => {
    server.permissions = ["view:sales"];
    openCustomer();
    expect(text()).not.toContain("Aida");
    expect(asked(GET)).toEqual([]);
  });
});

describe("a customer who is not here", () => {
  test.each([
    ["removed, or of another dealership", () => new ConvexError("Customer not found in this organization.")],
    ["answered as nobody", () => null],
    ["no id at all", () => new Error("ArgumentValidationError: Value does not match validator.")],
  ])("%s: the same page, and the way back", (_, answer) => {
    server.answers[GET] = answer;
    openCustomer("Someone");
    expect(screen.getByRole("heading", { name: "This customer is not here" })).toBeTruthy();
    expect(text()).toContain("The link may be wrong, or the customer was removed.");
    expect(linkTo("All customers")).toBe(`/${ORG}/customers`);
    expect(asked(RELATIONS)).toEqual([]);
  });

  test("a read that failed is not nobody, and can be tried again", () => {
    server.answers[GET] = failed;
    const page = openCustomer();
    expect(text()).toContain("The customer could not be opened.");
    expect(text()).not.toMatch(/not here|removed/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    page.changed(() => { server.answers[GET] = () => customer("Aida"); });
    act(() => { vi.advanceTimersByTime(60); });
    expect(screen.getByRole("heading", { name: /Aida Synthetic/ })).toBeTruthy();
  });

  test("the page stays as it is while the customer is read again", () => {
    const page = openCustomer();
    openRow("Contact details");
    page.changed(() => { server.answers[GET] = pending; });
    expect(screen.getByRole("heading", { name: /Aida Synthetic/ })).toBeTruthy();
    expect(text()).toContain("Email");
  });

  test("another customer's address shows nothing of the one before", () => {
    const page = openCustomer();
    server.answers[GET] = pending;
    act(() => page.goTo("Basel"));
    expect(text()).not.toContain("Aida");
  });
});

describe("the closed rows", () => {
  test("deals and sales are links to their own page, and a sale is listed once", () => {
    server.answers[FACTS] = () =>
      facts({ deals: { rows: [deal(), deal({ id: "sale-1" as Id<"sales">, vehicle: "Twice" }), deal({ kind: "APPLICATION", id: "app-1" as Id<"financeApplications">, vehicle: null, open: false })] } });
    server.answers[RELATIONS] = () => relations({ sales: [sale()] });
    openCustomer();
    expect(summaryOf("Deals")).toContain("3 deals");
    const row = openRow("Deals");
    expect(within(row).getAllByRole("link").map((one) => one.getAttribute("href"))).toEqual([
      `/${ORG}/sales/sale-9/deal`, `/${ORG}/applications/app-1/deal`, `/${ORG}/sales/sale-1/deal`,
    ]);
    expect(textOf(row)).not.toContain("Twice");
    expect(textOf(row)).toContain("Price 14,250 JOD · Sold by Dana Seller");
    expect(within(row).queryByRole("button")).toBeNull();
  });

  test("each debt says what it is, when it is due and whether it is late", () => {
    server.answers[FACTS] = () =>
      facts({ owed: { ...owes(300, 120), items: [debt({ installmentNumber: 2, totalInstallments: 5, vehicle: "2020 Sold Car" }), debt({ receivableId: "rec-2" as Id<"receivables">, title: "Rest of the price", late: false, dueDate: AT + DAY, outstandingAmount: 180 })] } });
    openCustomer();
    const [first, second] = within(openRow("Money and deposits")).getAllByRole("listitem").map(textOf);
    expect(first).toContain("Instalment120 JOD");
    expect(first).toMatch(/Late · Due .*21.* · Instalment 2 of 5 · 2020 Sold Car/);
    expect(second).toContain("180 JOD");
    expect(second).not.toContain("Late");
  });

  test("work, income and the saved share, and not recorded where nothing is", () => {
    server.answers[GET] = () => customer("Aida", { employment: { employer: "Synthetic Works", title: "Welder", salary: 900 }, financials: { totalMonthlyDebt: 90, dbr: 10 } });
    const page = openCustomer();
    expect(summaryOf("Work and income")).toContain("Welder");
    expect(textOf(openRow("Work and income"))).toMatch(/Synthetic Works.*900 JOD.*90 JOD.*10\.0%/);
    page.changed(() => { server.answers[GET] = () => customer("Aida"); });
    expect(summaryOf("Work and income")).toContain("Not recorded");
    expect(text()).not.toMatch(/Share of income|0 JOD/);
  });

  test("each guarantor with their relation, phone, national ID and income", () => {
    server.answers[GUARANTORS] = () => [guarantor()];
    openCustomer();
    expect(summaryOf("Guarantor")).toContain("Hani Backer");
    expect(textOf(openRow("Guarantor"))).toMatch(/Brother · Phone.*: 0790000077 · National ID.*: 0000000007 · Income 800 JOD/);
  });

  test("the contact details, with the national ID for who may not edit too", () => {
    server.permissions = without("edit:customers");
    server.answers[GET] = () => customer("Aida", { nationalId: "0000000001", email: "aida@example.test", whatsapp: "0790000002", address: "Synthetic street" });
    openCustomer();
    expect(textOf(openRow("Contact details"))).toMatch(/0790000001.*0790000002.*aida@example\.test.*0000000001.*Synthetic street/);
    expect(linkTo("Call")).toBe("tel:0790000001");
    expect(linkTo("WhatsApp")).toContain("962790000002");
    expect(linkTo("Write an email")).toBe("mailto:aida@example.test");
  });

  test("without a phone or an email there is no way to reach them that leads nowhere", () => {
    server.answers[GET] = () => customer("Aida", { phone: undefined });
    openCustomer();
    for (const name of ["Call", "WhatsApp", "Write an email"]) expect(linkTo(name)).toBeUndefined();
    expect(text()).toContain("Phone number missing");
  });

  test("what happened is told newest first, and a name the server did not have is not shown as one", () => {
    server.answers[RELATIONS] = () => relations({ sales: [sale({ salespersonName: "Unknown" })], quotes: [quote()], leads: [lead()], tasks: [task()] });
    openCustomer();
    const events = within(openRow("What happened")).getAllByRole("listitem").map(textOf);
    expect(events.map((event) => event.split(" ·")[0])).toEqual(["Quote", "Sale", "Task", "Lead"]);
    expect(events[2]).toMatch(/Call them back.*With Omar Keeper · Due/);
    expect(events.join()).not.toContain("Unknown");
  });
});

test("the figures come from the server: one deposit shows its amount, several only their number", () => {
  server.answers[FACTS] = () => facts({ owed: owes(300, 300), deals: { rows: [deal()] } });
  server.answers[RELATIONS] = () => relations({ deposits: [deposit()] });
  const page = openCustomer();
  expect(figures()).toContain("Owes us300 JOD");
  expect(figures()).toContain("Open deals1");
  expect(figures()).toContain("We hold for them100.000 JODOne deposit");
  page.changed(() => { server.answers[RELATIONS] = () => relations({ deposits: [deposit(), deposit({ _id: "dep-2" as Id<"deposits">, currency: "USD" })] }); });
  expect(figures()).toContain("We hold for them2 deposits");
  expect(figures()).not.toMatch(/100\.000|200/);
  expect(router.push).not.toHaveBeenCalled();
  expect(asked(GET)[0]).toEqual({ orgId: ORG, customerId: id("Aida") });
});
