import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { customer, ORG, resetServer, router, server, written } from "@/components/customers/__fixtures__/customersServer";
import { deposit, GET, guarantor, GUARANTORS, openCustomer, openRow, pressIn, relations, RELATIONS, text, usualCustomer } from "@/components/customers/__fixtures__/openCustomer";
import { press, settle, type } from "@/components/customers/__fixtures__/openCustomers";
import type { Id } from "@/convex/_generated/dataModel";

vi.mock("convex/react", async () => (await import("@/components/customers/__fixtures__/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("@/components/customers/__fixtures__/customersServer")).nextNavigation);
const said = vi.hoisted(() => ({ good: [] as unknown[], bad: [] as unknown[] }));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (words: unknown) => said.good.push(words), error: (words: unknown) => said.bad.push(words) },
}));

const UPDATE = "customers:update";
const REMOVE = "customers:softDelete";
const ALL = ["view:customers", "view:finance", "view:sales", "view:settings", "edit:customers", "delete:customers", "approve:requests"];
const without = (...taken: string[]) => ALL.filter((one) => !taken.includes(one));
const refuses = (words: string) => () => Promise.reject(new Error(words));
const failed = () => new Error("synthetic failure");
const dialog = () => screen.queryByRole("dialog");
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const pressOk = async (name: string) => { pressIn(dialog()!, name); await settle(); };

/** A write that the test finishes itself. */
function slowWrite(name: string) {
  let finish = (_: unknown) => {};
  let refuse = (_: Error) => {};
  server.writes[name] = () => new Promise((resolve, reject) => { finish = resolve; refuse = reject; });
  return { finish: () => finish(null), refuse: () => refuse(new Error("synthetic failure")) };
}

beforeEach(() => {
  resetServer();
  said.good = [];
  said.bad = [];
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
  server.permissions = ALL;
  usualCustomer();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the details", () => {
  test("only what was changed is sent, and what is typed stays while the page is read again and when that fails", async () => {
    const page = openCustomer();
    press("Edit the details");
    type("Address (optional)", "Synthetic street");
    page.changed(() => { server.answers[GET] = () => undefined; });
    expect(field("Address (optional)").value).toBe("Synthetic street");
    page.changed(() => { server.answers[GET] = failed; });
    expect(text()).toContain("The customer could not be opened.");
    expect(field("Address (optional)").value).toBe("Synthetic street");
    page.changed(() => { server.answers[GET] = () => customer("Aida", { phone: "0790000088" }); });
    await pressOk("Save");
    expect(written(UPDATE)).toEqual([{ orgId: ORG, customerId: "Aida", address: "Synthetic street" }]);
    expect(dialog()).toBeNull();
  });

  test("the missing phone opens the same window", () => {
    server.answers[GET] = () => customer("Aida", { phone: undefined });
    openCustomer();
    press("Add the number");
    expect(field("Phone (optional)").value).toBe("");
  });
});

describe("work and income", () => {
  const INCOME = "Monthly income (optional)";
  const DEBT = "Monthly instalments to others (optional)";
  const sent = (salary: number, totalMonthlyDebt: number, dbr: number) => ({
    orgId: ORG, customerId: "Aida", employment: { employer: "Synthetic Works", title: "Welder", salary }, financials: { totalMonthlyDebt, dbr },
  });

  test("saves both amounts and their share, an empty amount as zero, and nothing that is no amount", async () => {
    server.answers[GET] = () => customer("Aida", { employment: { employer: "Synthetic Works", title: "Welder", salary: 900 } });
    openCustomer();
    const row = openRow("Work and income");
    pressIn(row, "Edit work and income");
    expect(field(INCOME).value).toBe("900");
    type(INCOME, "a lot");
    await pressOk("Save");
    expect(within(dialog()!).getByRole("alert").textContent).toBe("Write a number that is zero or more.");
    expect(document.activeElement).toBe(field(INCOME));
    expect(written(UPDATE)).toEqual([]);
    type(INCOME, "1,000");
    type(DEBT, "250");
    await pressOk("Save");
    expect(written(UPDATE)).toEqual([sent(1_000, 250, 25)]);
    expect(dialog()).toBeNull();
    pressIn(row, "Edit work and income");
    type(DEBT, "");
    await pressOk("Save");
    expect(written(UPDATE).at(-1)).toEqual(sent(900, 0, 0));
  });

  test("reads the digits of an Arabic keyboard, and no number in another notation", async () => {
    server.answers[GET] = () => customer("Aida", { employment: { employer: "Synthetic Works", title: "Welder", salary: 900 } });
    openCustomer();
    pressIn(openRow("Work and income"), "Edit work and income");
    type(INCOME, "1e3");
    await pressOk("Save");
    expect(written(UPDATE)).toEqual([]);
    type(INCOME, "١٬٠٠٠");
    type(DEBT, "٢٥٠٫٥");
    await pressOk("Save");
    expect(written(UPDATE)).toEqual([sent(1_000, 250.5, 25.05)]);
  });

  test.each(["12,50", "1,0000", ",500", "١٢٬٥٠", "1,000,50"])("does not guess what %s was meant to be", async (typed) => {
    server.answers[GET] = () => customer("Aida", { employment: { employer: "Synthetic Works", title: "Welder", salary: 900 } });
    openCustomer();
    pressIn(openRow("Work and income"), "Edit work and income");
    type(INCOME, typed);
    await pressOk("Save");
    expect(within(dialog()!).getByRole("alert").textContent).toBe("Write a number that is zero or more.");
    expect(written(UPDATE)).toEqual([]);
  });

  test("an amount nobody touched is saved as it was, even one that could not be typed today", async () => {
    server.answers[GET] = () =>
      customer("Aida", { employment: { employer: "Synthetic Works", title: "Welder", salary: 900.12345 }, financials: { totalMonthlyDebt: 0 } });
    openCustomer();
    pressIn(openRow("Work and income"), "Edit work and income");
    type("Job (optional)", "Foreman");
    await pressOk("Save");
    expect(written(UPDATE)).toEqual([
      { ...sent(900.12345, 0, 0), employment: { employer: "Synthetic Works", title: "Foreman", salary: 900.12345 } },
    ]);
  });
});

describe("a guarantor", () => {
  const ADD = "guarantors:add";
  const CHANGE = "guarantors:update";
  const DROP = "guarantors:remove";
  const row = () => openRow("Guarantor");

  test("is added once every needed answer is there", async () => {
    openCustomer();
    pressIn(row(), "Add a guarantor");
    await pressOk("Save");
    expect(within(dialog()!).getAllByRole("alert").map((one) => one.textContent)).toEqual(Array(4).fill("This is needed."));
    type("First Name", "Hani");
    type("Last Name", "Backer");
    type("National ID or passport", "0000000007");
    type("Phone", "0790000077");
    type("Monthly income (optional)", "-1");
    await pressOk("Save");
    expect(written(ADD)).toEqual([]);
    expect(within(dialog()!).getByRole("alert").textContent).toBe("Write a number that is zero or more.");
    type("Monthly income (optional)", "800");
    await pressOk("Save");
    expect(written(ADD)).toEqual([
      { orgId: ORG, customerId: "Aida", firstName: "Hani", lastName: "Backer", nationalId: "0000000007", phone: "0790000077", relationship: "", income: 800 },
    ]);
    expect(said.good).toHaveLength(1);
    expect(dialog()).toBeNull();
  });

  test("is changed, and a refusal keeps what was written", async () => {
    server.answers[GUARANTORS] = () => [guarantor()];
    server.writes[CHANGE] = refuses("synthetic refusal");
    openCustomer();
    pressIn(row(), /^Edit .*Hani Backer/);
    type("Phone", "0790000078");
    await pressOk("Save");
    expect(said.bad).toHaveLength(1);
    expect(field("Phone").value).toBe("0790000078");
    delete server.writes[CHANGE];
    await pressOk("Save");
    expect(written(CHANGE).at(-1)).toEqual({
      orgId: ORG, guarantorId: "guar-1", firstName: "Hani", lastName: "Backer", nationalId: "0000000007", phone: "0790000078", relationship: "Brother", income: 800,
    });
    expect(dialog()).toBeNull();
  });

  test("is removed only after a yes", async () => {
    server.answers[GUARANTORS] = () => [guarantor()];
    openCustomer();
    pressIn(row(), /^Remove .*Hani Backer/);
    expect(dialog()?.textContent).toMatch(/Remove the guarantor\?.*Hani Backer/);
    expect(written(DROP)).toEqual([]);
    await pressOk("Remove");
    expect(written(DROP)).toEqual([{ orgId: ORG, guarantorId: "guar-1" }]);
    expect(dialog()).toBeNull();
  });

  test.each([
    ["Edit", "Save"],
    ["Remove", "Remove"],
  ])("who was removed by someone else, or is being read again, is not acted on: %s", async (name, ok) => {
    server.answers[GUARANTORS] = () => [guarantor()];
    const page = openCustomer();
    pressIn(row(), new RegExp(`^${name} .*Hani Backer`));
    page.changed(() => { server.answers[GUARANTORS] = () => undefined; });
    await pressOk(ok);
    page.changed(() => { server.answers[GUARANTORS] = () => []; });
    await pressOk(ok);
    expect(said.bad).toEqual([
      "We are still reading their latest details. Try again in a moment.",
      "This guarantor was already removed. Nothing was sent.",
    ]);
    expect([...written(CHANGE), ...written(DROP)]).toEqual([]);
    expect(dialog()).toBeTruthy();
  });
});

describe("removing the customer", () => {
  const start = () => {
    const page = openCustomer();
    press("Remove the customer");
    return page;
  };

  test("asks first, naming them, then goes to the list without a word that they are not here", async () => {
    const write = slowWrite(REMOVE);
    const nobody = () => null;
    const page = start();
    expect(dialog()?.textContent).toMatch(/Remove the customer\?.*Aida Synthetic/);
    expect(written(REMOVE)).toEqual([]);
    await pressOk("Remove");
    // The server's own list of who is here moves before the write answers.
    page.changed(() => { server.answers[GET] = nobody; });
    expect(text()).not.toContain("not here");
    write.finish();
    await settle();
    expect(written(REMOVE)).toEqual([{ orgId: ORG, customerId: "Aida" }]);
    expect(router.push.mock.calls).toEqual([[`/${ORG}/customers`]]);
    expect(said.good).toEqual(["Customer removed successfully"]);
    expect(text()).not.toContain("not here");
  });

  test("a refusal is explained in the window, and the page stays", async () => {
    server.writes[REMOVE] = refuses("Cannot delete customer with associated sales records.");
    start();
    await pressOk("Remove");
    expect(within(dialog()!).getByRole("alert").textContent).toContain("They have a sale on file.");
    expect(router.push).not.toHaveBeenCalled();
    expect(text()).toContain("Contact details");
  });

  test("an answer that comes once the page was left moves nobody", async () => {
    const write = slowWrite(REMOVE);
    const page = start();
    await pressOk("Remove");
    page.unmount();
    write.finish();
    await settle();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("the refund of an opening deposit", () => {
  const RESERVE = "openingDepositRefunds:reserveOpeningRefund";
  const opening = deposit({ origin: "OPENING", openingDepositKind: "SECURITY" });
  const has = (one: typeof opening) => { server.answers[RELATIONS] = () => relations({ deposits: [one] }); };
  const start = () => {
    has(opening);
    const page = openCustomer();
    pressIn(openRow("Money and deposits"), /refund/i);
    return page;
  };

  test("a second try after an unconfirmed answer sends the same key, also after the page was read again", async () => {
    server.writes[RESERVE] = refuses("synthetic failure");
    const page = start();
    expect(dialog()?.textContent).toContain("100.000 JOD");
    const submit = () => within(dialog()!).getAllByRole("button").find((one) => one.getAttribute("type") === "submit")!;
    submit().click();
    await settle();
    page.changed(() => { server.answers[RELATIONS] = () => undefined; });
    page.changed(() => has({ ...opening }));
    submit().click();
    await settle();
    const [first, second] = written(RESERVE);
    expect(first).toMatchObject({ orgId: ORG, depositId: "dep-1", method: "CASH" });
    expect(first.idempotencyKey).toEqual(expect.any(String));
    expect(second).toEqual(first);
  });

  test("is only for a deposit we still hold, from the opening balances", () => {
    const page = start();
    page.changed(() => has(deposit({ origin: "OPENING", status: "REFUNDED" })));
    expect(dialog()).toBeNull();
    expect(screen.queryByRole("button", { name: /refund/i })).toBeNull();
    page.changed(() => has(deposit({ _id: "dep-2" as Id<"deposits"> })));
    expect(screen.queryByRole("button", { name: /refund/i })).toBeNull();
  });
});

test.each([
  ["Edit the details", "edit:customers"],
  ["Remove the customer", "delete:customers"],
])("the window of '%s' closes when its permission is withdrawn", (name, permission) => {
  const page = openCustomer();
  press(name);
  expect(dialog()).toBeTruthy();
  page.changed(() => { server.permissions = without(permission); });
  expect(dialog()).toBeNull();
});

test.each(["approve:requests", "view:sales"])("the refund's window, with its amount, closes when %s is withdrawn", (permission) => {
  server.answers[RELATIONS] = () => relations({ deposits: [deposit({ origin: "OPENING" })] });
  const page = openCustomer();
  pressIn(openRow("Money and deposits"), /refund/i);
  expect(dialog()).toBeTruthy();
  page.changed(() => { server.permissions = without(permission); });
  expect(dialog()).toBeNull();
});

test("a save that finishes late closes only its own window, not the one opened since", async () => {
  const write = slowWrite(UPDATE);
  const page = openCustomer();
  press("Edit the details");
  type("Address (optional)", "Synthetic street");
  await pressOk("Save");
  page.changed(() => { server.permissions = without("edit:customers"); });
  press("Remove the customer");
  write.finish();
  await settle();
  expect(dialog()?.textContent).toContain("Remove the customer?");});
