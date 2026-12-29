/** The page of cash and banks through its real address, over a synthetic server (SCRUM-1207). */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("convex/react", async () => (await import("./__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cash",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import {
  account, ACCOUNTS, askedFor, BOOKS, book, BOXES, december, liquidity, LOOKS_ONLY, MAIN, MONEY, NOW, offer, OFFERS, OPENING, SECOND,
  server, transfer, TRANSFERS, usualDay,
} from "./__fixtures__/cashServer";
import { headline, lineOf, openPart, openRow, page, panel, press, words } from "./__fixtures__/openCash";

const scrolled = vi.fn();
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = function (this: Element) { scrolled(this.id); };
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  scrolled.mockReset();
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

const total = (currency = "JOD") => words(document.querySelector(`[data-total="${currency}"]`));

describe("where the money is", () => {
  test("says how much there is and where most of it is, from the server's own total", async () => {
    await openPart();
    expect(headline()).toBe("We have 8,500.500 JOD, and most of it is in the bank.");
    expect(words(lineOf("The cash box"))).toContain("2,380 JOD");
    expect(words(lineOf("Main account"))).toContain("6,120.500 JOD");
    expect(total()).toContain("8,500.500 JOD");
  });

  test("says so when most of it is in the box", async () => {
    server.answers[MONEY] = liquidity(7_000_000, 1_000_000);
    server.answers[BOOKS] = [book({ balanceMinor: 1_000_000 })];
    await openPart();
    expect(headline()).toBe("We have 8,000 JOD, and most of it is in the box, not the bank.");
  });

  test("the total is the server's figure, not a sum made here", async () => {
    server.answers[MONEY] = { ...liquidity(2_380_000, 6_120_500), cashAndBankTotals: [{ currency: "JOD", balanceMinor: 9_000_000 }] };
    await openPart();
    expect(total()).toContain("9,000 JOD");
  });

  test("a bank whose history is not complete is said in words, and the sum names it", async () => {
    server.answers[BOOKS] = [
      book(),
      book({ bankAccountId: SECOND, name: "Savings", status: "BALANCE_HISTORY_INCOMPLETE", balanceMinor: null }),
    ];
    server.answers[ACCOUNTS] = [account(), account({ _id: SECOND, name: "Savings", isReconciliationTarget: false })];
    server.answers[MONEY] = { ...liquidity(2_380_000, 0), bankTotals: [{ currency: "JOD", balanceMinor: null }], cashAndBankTotals: [{ currency: "JOD", balanceMinor: null }] };
    await openPart();
    expect(headline()).toBe("Our books show 8,500.500 JOD, without Savings.");
    expect(words(lineOf("Savings"))).toMatch(/Could not check.*Not known/);
    expect(total()).toMatch(/Without Savings.*8,500\.500 JOD/);
    expect(words(openRow("Savings"))).toContain("The older movements for this bank are not complete");
  });

  test("a read that failed is not a zero", async () => {
    server.answers[MONEY] = new Error("down");
    const view = await openPart();
    expect(headline()).toBe("Our books show 6,120.500 JOD, without The cash box.");
    expect(words(lineOf("The cash box"))).toContain("Not known");
    view.changed(() => { server.answers[BOOKS] = new Error("down"); });
    expect(headline()).toBe("We could not check the balances.");
    expect(within(panel()).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(words(page())).not.toMatch(/\b0(\.0+)? JOD|No bank account/);
  });

  test.each([[BOOKS], [MONEY]])("nothing is said about the balances while %s is still read", async (name) => {
    server.answers[name] = undefined;
    await openPart();
    expect(headline()).toBe("Checking where the money is");
    expect(words(page())).not.toMatch(/JOD.*Total|No bank account|Not known/);
  });

  test("two currencies are said one by one and never added", async () => {
    server.answers[BOOKS] = [book(), book({ bankAccountId: SECOND, name: "Dollar account", currency: "USD", balanceMinor: 12_345 })];
    server.answers[MONEY] = {
      ...liquidity(2_380_000, 6_120_500),
      cashAndBankTotals: [{ currency: "JOD", balanceMinor: 8_500_500 }, { currency: "USD", balanceMinor: 12_345 }],
    };
    await openPart();
    expect(headline()).toMatch(/^We have 8,500\.500 JOD and 123\.45 (USD|\$|US\$)\.$/);
    expect(total("JOD")).toContain("8,500.500 JOD");
    expect(total("USD")).toContain("123.45");
    expect(panel().querySelectorAll("li")).toHaveLength(0);
  });

  test("two currencies stay apart when the server's total for everything did not come", async () => {
    server.answers[BOOKS] = [book(), book({ bankAccountId: SECOND, name: "Dollar account", currency: "USD", balanceMinor: 12_345 })];
    server.answers[MONEY] = new Error("down");
    await openPart();
    expect(headline()).toMatch(/^Our books show 6,120\.500 JOD and 123\.45 (USD|\$|US\$), without The cash box\.$/);
    expect(total("JOD")).toContain("6,120.500 JOD");
    expect(total("USD")).toContain("123.45");
  });

  test("someone the server shows no cash is told that the figure is the banks' alone", async () => {
    server.answers[MONEY] = null;
    await openPart();
    expect(headline()).toBe("Our books show 6,120.500 JOD in the banks.");
    expect(words(lineOf("The cash box"))).toContain("Not shown here");
  });

  test("a balance below zero is never called money we have", async () => {
    server.answers[BOOKS] = [book({ balanceMinor: -500_000 })];
    server.answers[MONEY] = liquidity(200_000, -500_000);
    await openPart();
    expect(headline()).toBe("Our books show -300 JOD.");
  });
});

describe("the box", () => {
  test.each([
    [[], "Not counted today yet"],
    [[{ status: "APPROVED", closedAt: NOW - 3_600_000 }], "Counted today"],
    [[{ status: "APPROVED", closedAt: NOW - 30 * 3_600_000 }], "Not counted today yet"],
    [[{ status: "CLOSED", closedAt: NOW }], "Counted, waiting for approval"],
    [new Error("down"), "Could not check"],
  ])("leads to its count, and says how the count stands (%#)", async (sessions, state) => {
    server.answers[BOXES] = sessions;
    await openPart();
    const line = lineOf("The cash box");
    expect(line.getAttribute("href")).toBe("/org-a/accounting/drawer");
    expect(words(line)).toContain(state);
  });
  test("says nothing about the count while it is read", async () => {
    server.answers[BOXES] = undefined;
    await openPart();
    expect(words(lineOf("The cash box"))).not.toMatch(/ounted|check/);
  });
});

describe("a bank", () => {
  test("opens to what was written about it, and to matching its statement", async () => {
    await openPart();
    const row = openRow("Main account");
    expect(words(row)).toContain("4,000 JOD on 1 December");
    expect(words(row)).toMatch(/Sample Bank.*0099-12.*JO00SAMPLE/);
    expect(within(row).getByRole("link", { name: "Match the statement" }).getAttribute("href")).toBe("/org-a/accounting/match");
    expect(within(row).queryByRole("button", { name: /Match statements here/ })).toBeNull();
    expect(within(row).getByRole("button", { name: "Stop using it: Main account" })).toBeTruthy();
  });

  test("one that was stopped keeps its balance, and nothing can be done to it", async () => {
    server.answers[BOOKS] = [book(), book({ bankAccountId: SECOND, name: "Old account", isDeleted: true, balanceMinor: 5_000 })];
    await openPart();
    const row = openRow("Old account");
    expect(words(row)).toMatch(/Stopped.*5 JOD.*its movements still count/);
    expect(within(row).queryAllByRole("button")).toHaveLength(0);
  });

  test("says that its details could not be read, and keeps its balance", async () => {
    server.answers[ACCOUNTS] = new Error("down");
    await openPart();
    const row = openRow("Main account");
    expect(words(row)).toContain("6,120.500 JOD");
    expect(words(row)).toContain("We could not read this account's details.");
  });
});

describe("without a bank", () => {
  beforeEach(() => {
    server.answers[BOOKS] = [];
    server.answers[ACCOUNTS] = [];
    server.answers[MONEY] = liquidity(300_000, 0);
  });
  test("the first thing to do is to add one, and there is nothing to transfer to", async () => {
    await openPart();
    expect(headline()).toBe("Add the dealership's bank account.");
    expect(screen.getAllByRole("button", { name: "Add a bank account" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Move money/ })).toBeNull();
    expect(words(lineOf("The cash box"))).toContain("300 JOD");
  });
  test("someone who only looks is told that there is none", async () => {
    server.permissions = LOOKS_ONLY;
    await openPart();
    expect(headline()).toBe("No bank account has been added yet.");
    expect(screen.queryByRole("button", { name: "Add a bank account" })).toBeNull();
  });
});

describe("transfers", () => {
  test("say where the money went, and an undone one cannot be undone again", async () => {
    server.answers[TRANSFERS] = {
      transfers: [transfer(), transfer({ eventId: "move-2" as never, reversed: true, fromBankName: "Main account", toBankName: "Savings" })],
      nextCursor: null,
    };
    await openPart();
    const first = openRow("From The cash box to Main account");
    expect(words(first)).toMatch(/20 December.*1,500 JOD.*Slip 88/);
    expect(within(first).getByRole("button", { name: /^This is wrong, undo it/ })).toBeTruthy();
    const second = openRow("From Main account to Savings");
    expect(words(second)).toContain("Undone");
    expect(within(second).queryByRole("button")).toBeNull();
  });

  test("older ones are asked for page by page, and back", async () => {
    server.answers[TRANSFERS] = ({ cursor }: { cursor?: string }) => ({ transfers: [transfer()], nextCursor: cursor ? null : "older-1" });
    await openPart();
    press(page(), "Older transfers");
    expect(askedFor(TRANSFERS).at(-1)).toEqual({ orgId: "org-a", cursor: "older-1" });
    expect(screen.queryByRole("button", { name: "Older transfers" })).toBeNull();
    press(page(), "Newer transfers");
    expect(askedFor(TRANSFERS).at(-1)).toEqual({ orgId: "org-a", cursor: undefined });
  });

  test("none, a failure and a read still pending each say what they are", async () => {
    server.answers[TRANSFERS] = undefined;
    const view = await openPart();
    const section = () => words(document.getElementById("bank-transfers"));
    expect(section()).toContain("Reading the transfers");
    expect(section()).not.toContain("No transfer");
    view.changed(() => { server.answers[TRANSFERS] = new Error("down"); });
    expect(section()).toContain("We could not read the transfers.");
    view.changed(() => { server.answers[TRANSFERS] = { transfers: [], nextCursor: null }; });
    expect(section()).toContain("No transfer has been recorded yet.");
    expect(headline()).toBe("We have 8,500.500 JOD, and most of it is in the bank.");
  });

  test("a link to the transfers scrolls to them once they exist, and any other visit does not", async () => {
    const view = await openPart();
    expect(scrolled).not.toHaveBeenCalled();
    view.unmount();
    window.history.replaceState(null, "", "/org-a/accounting/cash#bank-transfers");
    await openPart();
    expect(scrolled.mock.calls).toEqual([["bank-transfers"]]);
  });
});

describe("a first balance that is not in the books", () => {
  test("comes first with the only filled button, and says what it is", async () => {
    server.answers[OFFERS] = [offer()];
    await openPart();
    expect(headline(`late-${SECOND}`)).toBe("The opening balance of Savings is not recorded.");
    expect(words(panel(`late-${SECOND}`))).toContain("Its written balance is 250 JOD on 5 December.");
    const filled = [...page().querySelectorAll("button")].filter((button) => button.className.includes("bg-(--show-button)"));
    expect(filled.map(words)).toEqual(["Record the 250 JOD"]);
  });

  test.each([
    ["en", "LATE_BANK_OPENING_BEFORE_CUTOVER", "This bank's opening balance date is before the organization's opening entry date"],
    ["ar", "LATE_BANK_OPENING_BEFORE_CUTOVER", "تاريخ الرصيد الافتتاحي لهذا البنك أسبق من تاريخ قيد الافتتاح"],
    ["en", "LATE_BANK_OPENING_OPENING_UNPROVABLE", "The organization's opening entry cannot be shown to name every bank it already covers"],
    ["ar", "LATE_BANK_OPENING_OPENING_UNPROVABLE", "لا يمكن إثبات أن قيد الافتتاح للمنشأة يحدد كل البنوك التي يشملها"],
  ])("one the server refuses says why in %s (%s), and has no button", async (locale, blockedReason, reason) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    server.answers[OFFERS] = [offer({ canPostLateOpening: false, blockedReason } as never)];
    await openPart();
    const late = panel(`late-${SECOND}`);
    expect(words(late)).toContain(reason);
    expect(within(late).queryByRole("button")).toBeNull();
  });

  test("is not asked about for someone who may not record it", async () => {
    server.permissions = LOOKS_ONLY;
    server.answers[OFFERS] = [offer()];
    await openPart();
    expect(askedFor(OFFERS)).toEqual([]);
    expect(screen.queryByTestId("bank-late-opening-panel")).toBeNull();
  });

  test("a check that failed is said, and is not taken for none", async () => {
    server.answers[OFFERS] = new Error("down");
    await openPart();
    expect(words(page())).toContain("We could not check whether a bank is still missing its opening balance.");
  });
});

describe("the first day", () => {
  test("a comparison that failed says so and leaves the page standing", async () => {
    server.answers[OPENING] = new Error("down");
    await openPart();
    expect(words(openRow("First-day balances"))).toContain("We could not compare the first-day balances.");
    expect(headline()).toContain("8,500.500 JOD");
  });
});

test("someone who only looks sees every balance and no button that changes one", async () => {
  server.permissions = LOOKS_ONLY;
  await openPart();
  expect(headline()).toContain("8,500.500 JOD");
  const row = openRow("Main account");
  expect(within(row).getByRole("link", { name: "See the statement" })).toBeTruthy();
  openRow("From The cash box to Main account");
  expect(within(page()).queryAllByRole("button")).toHaveLength(0);
  expect(words(page())).toContain("You can look only.");
});

test("a permission that is taken back closes the window", async () => {
  const view = await openPart();
  press(document.querySelector("main")!, "Add a bank account");
  expect(await screen.findByRole("dialog")).toBeTruthy();
  view.changed(() => { server.permissions = LOOKS_ONLY; });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the days are the calendar's: a balance dated the first is said as the first", async () => {
  server.answers[ACCOUNTS] = [account({ _id: MAIN, openingBalanceDate: december(31) - 365 * 86_400_000 })];
  await openPart();
  expect(words(openRow("Main account"))).toContain("on 31 December 2025");
});
