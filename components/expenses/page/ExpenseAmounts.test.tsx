/**
 * SCRUM-1207: an amount is never guessed at when it is typed, and never rounded when it is shown. Through the page's
 * real address. The rules are in docs/adr/2026-12-28-scrum1207-expenses.md.
 */
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { amountScale } from "@/components/expenses/expenseForm";
import { NOW, POWER, server, SETTINGS, usualDay } from "./__fixtures__/expensesServer";
import {
  dialog, facts, fill, main, openPage, openRow, openWindow, pick, press, rowOf, settled, unfold, waiting, windowGone, words,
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
  test("is shown with all of them in the list, in a window and in what paying it does, and is sent as it is", async () => {
    server.settings = DOLLARS;
    server.pages = [[{ ...POWER, amount: 1.234, taxAmount: 0.1234 }]];
    openPage();
    await settled();
    expect(words(waiting())).toContain("1.234 USD");
    expect(words(rowOf("Electricity").querySelector("summary"))).toContain("1.234 USD");
    expect(facts(openRow("Electricity"))["Tax included in it"]).toBe("0.1234 USD");
    await openWindow(openRow("Electricity"), "Delete");
    expect(words(dialog())).toContain("1.234 USD");
    press(dialog(), "Go back");
    await windowGone();

    await openWindow(waiting()!, /^Pay it/);
    expect(words(dialog())).toContain("Electricity1.234 USD");
    pick("Cash box");
    expect(words(dialog())).toContain("1.234 USD leaves the cash box.");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Record the payment" }));
    await windowGone();
    expect(server.sent.map(({ args }) => [args.amount, args.taxAmount])).toEqual([[1.234, 0.1234]]);
  });

  test("the decimals shown are never fewer than those stored, nor than those of the currency", () => {
    expect([amountScale(800, "JOD"), amountScale(95.5, "USD"), amountScale(1.234, "USD"), amountScale(0.0000001, "USD")]).toEqual([3, 2, 3, 7]);
  });
});
