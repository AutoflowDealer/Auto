/**
 * SCRUM-1207: an amount is never guessed at when it is typed, and never rounded when it is shown. Through the page's
 * real address. The rules are in docs/adr/2026-12-28-scrum1207-expenses.md.
 */
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { amountScale } from "@/components/expenses/expenseForm";
import { NOW, POWER, server, SETTINGS, usualDay } from "./__fixtures__/expensesServer";
import {
  dialog, facts, field, fill, main, openPage, openRow, openWindow, pick, press, rowOf, settled, unfold, waiting, windowGone, words,
} from "./__fixtures__/openExpenses";

vi.mock("convex/react", async () => (await import("./__fixtures__/expensesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/expenses",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

const EITHER_WAY = "This can be read as two different amounts. Write it without the comma, or with a point before the decimals.";
const DOLLARS = { ...SETTINGS, currency: "USD", currencySymbol: "$" };
const alerts = () => within(dialog()).queryAllByRole("alert").map(words);
const amounts = () => server.sent.map(({ args }) => args.amount);

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function record() {
  openPage();
  await settled();
  await openWindow(main(), "Record an expense");
  fill("What was it for?", "Fuel");
}

describe("a comma in an amount", () => {
  test.each(["12,345", "1,250", "0,500", "١٢٬٣٤٥"])("%s is not guessed at where the currency has three decimals", async (typed) => {
    await record();
    fill("How much? (JOD)", typed);
    expect(words(dialog())).not.toContain("leaves the cash box");
    press(dialog(), "Record it");
    await waitFor(() => expect(alerts()).toEqual([EITHER_WAY]));
    expect(server.sent).toEqual([]);
  });

  test("the tax is not guessed at either", async () => {
    await record();
    fill("How much? (JOD)", "20000");
    unfold(within(dialog()).getByText("More details").closest("details")!);
    fill("Tax included in it", "1,250");
    press(dialog(), "Record it");
    await waitFor(() => expect(alerts()).toEqual([EITHER_WAY]));
    expect(server.sent).toEqual([]);
  });

  test("one that can be read in one way only is read", async () => {
    await record();
    for (const [typed, shown] of [
      ["1,234,567", "1,234,567.000 JOD"],
      ["12345", "12,345.000 JOD"],
      ["12.345", "12.345 JOD"],
      ["1,250.500", "1,250.500 JOD"],
    ] as const) {
      fill("How much? (JOD)", typed);
      expect(words(dialog()), typed).toContain(`${shown} leaves the cash box.`);
    }
    press(dialog(), "Record it");
    await windowGone();
    expect(amounts()).toEqual([1_250.5]);
  });

  test("with two decimals three digits after it can only be thousands", async () => {
    server.settings = DOLLARS;
    await record();
    // Nothing is counted in thousands of zero.
    fill("How much? (USD)", "0,500");
    press(dialog(), "Record it");
    await waitFor(() => expect(alerts()).toEqual(["Write an amount above zero."]));
    fill("How much? (USD)", "1,250");
    expect(words(dialog())).toContain("1,250.00 USD leaves the cash box.");
    press(dialog(), "Record it");
    await windowGone();
    expect(amounts()).toEqual([1_250]);
  });
});

describe("an amount stored with more decimals than its currency has", () => {
  const CORRECT = "This has more decimals than the currency. Correct it here first, then the payment can be recorded.";
  const POWER_LEFT = { amount: 1.234, taxAmount: 0.1234 };
  const openStored = async (stored: Partial<typeof POWER>) => {
    server.settings = DOLLARS;
    server.pages = [[{ ...POWER, ...stored }]];
    openPage();
    await settled();
  };
  const figures = () => server.sent.map(({ args }) => [args.status, args.amount, args.taxAmount]);
  const saidBeside = (question: string) => words(document.getElementById(field(question).getAttribute("aria-describedby") ?? "none"));

  test("is shown with all of them in the list and in a window", async () => {
    await openStored(POWER_LEFT);
    expect(words(waiting())).toContain("1.234 USD");
    expect(words(rowOf("Electricity").querySelector("summary"))).toContain("1.234 USD");
    expect(facts(openRow("Electricity"))["Tax included in it"]).toBe("0.1234 USD");
    for (const act of ["Delete", "Pay it"]) {
      await openWindow(openRow("Electricity"), act);
      expect(words(dialog()), act).toContain("1.234 USD");
      press(dialog(), "Go back");
      await windowGone();
    }
    expect(server.sent).toEqual([]);
  });

  test("is not paid until it is corrected, and the payment window opens where that is done", async () => {
    await openStored(POWER_LEFT);
    await openWindow(waiting()!, /^Pay it/);
    pick("Cash box");
    // The books would take 1.23, so nothing here says that 1.234 leaves.
    expect(words(dialog())).not.toContain("leaves the cash box");
    press(dialog(), "Record the payment");
    await waitFor(() => expect(alerts()).toEqual([CORRECT, CORRECT]));
    expect([saidBeside("How much? (USD)"), saidBeside("Tax included in it")]).toEqual([CORRECT, CORRECT]);
    expect([field("How much? (USD)").value, field("Tax included in it").value]).toEqual(["1.234", "0.1234"]);
    expect(server.sent).toEqual([]);

    fill("How much? (USD)", "1.23");
    expect(words(dialog())).toContain("1.23 USD leaves the cash box.");
    press(dialog(), "Record the payment");
    await waitFor(() => expect(alerts()).toEqual([CORRECT]));
    expect(server.sent).toEqual([]);

    fill("Tax included in it", "0.12");
    press(dialog(), "Record the payment");
    await windowGone();
    expect(figures()).toEqual([["PAID", 1.23, 0.12]]);
  });

  test.each([
    ["amount", { amount: 1.234, taxAmount: 0 }, "How much? (USD)"],
    ["tax", { amount: 95.5, taxAmount: 0.1234 }, "Tax included in it"],
  ])("an edit does not change it to paid while its %s is that fine", async (_, stored, question) => {
    await openStored(stored);
    await openWindow(openRow("Electricity"), "Edit");
    pick("Cash box");
    press(dialog(), "Save");
    await waitFor(() => expect(saidBeside(question)).toBe(CORRECT));
    expect(alerts()).toEqual([CORRECT]);
    expect(server.sent).toEqual([]);
  });

  test("an edit that leaves it not paid, or already paid, sends it as it is", async () => {
    await openStored(POWER_LEFT);
    await openWindow(openRow("Electricity"), "Edit");
    expect(words(dialog())).toContain("1.234 USD is written down as not paid yet.");
    press(dialog(), "Save");
    await windowGone();
    cleanup();
    await openStored({ ...POWER_LEFT, status: "PAID", paymentMethod: "CASH" });
    await openWindow(openRow("Electricity"), "Edit");
    press(dialog(), "Save");
    await windowGone();
    expect(figures()).toEqual([["PENDING", 1.234, 0.1234], ["PAID", 1.234, 0.1234]]);
  });

  test("the decimals shown are never fewer than those stored, nor than those of the currency", () => {
    expect([amountScale(800, "JOD"), amountScale(95.5, "USD"), amountScale(1.234, "USD"), amountScale(0.0000001, "USD")]).toEqual([3, 2, 3, 7]);
  });
});
