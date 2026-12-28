/**
 * SCRUM-1207: an amount is never guessed at when it is typed, and never rounded when it is shown. Through the page's
 * real address. The rules are in docs/adr/2026-12-28-scrum1207-expenses.md.
 */
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { amountScale } from "@/components/expenses/expenseForm";
import { CURRENCY, NOW, POWER, SENIOR, server, SETTINGS, usualDay, without } from "./__fixtures__/expensesServer";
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

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/ui/sonner", () => ({ toast }));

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
  const page = openPage();
  await settled();
  await openWindow(main(), "Record an expense");
  fill("What was it for?", "Fuel");
  return page;
}

describe("the dealership's own currency", () => {
  const READING = "We are still reading the dealership's currency. Nothing can be sent before that.";
  const FAILED = "We could not read the dealership's currency, so nothing can be sent now. Load the page again.";
  const OFF = "Your role does not show the dealership's currency, so the amount stands here without it.";
  /** As the accountants of the built-in roles are: they read the accounts and not the settings. */
  const NO_SETTINGS = without(SENIOR, "view:settings");
  /** The line under the questions. */
  const line = () => words(within(dialog()).queryByRole("status"));
  /** Whatever stands behind the question. */
  const fillAmount = (value: string) => fireEvent.change(within(dialog()).getByLabelText(/^How much\?/), { target: { value } });
  const TOO_FINE = "This is finer than the currency allows.";
  beforeEach(() => {
    server.settings = DOLLARS;
    toast.error.mockClear();
  });

  test("someone who may not read the settings gets it from the accounts, never the JOD that stands in", async () => {
    server.permissions = NO_SETTINGS;
    await record();
    fillAmount("1.234");
    expect(line()).toBe("");
    expect(field("How much? (USD)").value).toBe("1.234");
    expect(words(rowOf("Electricity").querySelector("summary"))).toContain("95.50 USD");
    press(dialog(), "Record it");
    await waitFor(() => expect(alerts()).toEqual([TOO_FINE]));
    expect(server.sent).toEqual([]);
    fill("How much? (USD)", "1.23");
    expect(line()).toBe("1.23 USD leaves the cash box.");
  });

  test.each([
    ["the settings", SENIOR, () => (server.settings = undefined), () => (server.settings = DOLLARS)],
    ["the accounts", NO_SETTINGS, () => (server.answers[CURRENCY] = undefined), () => (server.answers[CURRENCY] = "USD")],
  ])("while %s are still read it says so, and 1.234 is neither quoted nor sent", async (_, permissions, hold, arrive) => {
    server.permissions = permissions;
    hold();
    const page = await record();
    fillAmount("1.234");
    expect(line()).toBe(READING);
    expect(words(document.body)).not.toContain("JOD");
    press(dialog(), "Record it");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(READING));
    expect(server.sent).toEqual([]);

    page.changed(arrive);
    expect(field("How much? (USD)").value).toBe("1.234");
    expect(line()).toBe("");
    press(dialog(), "Record it");
    await waitFor(() => expect(alerts()).toEqual([TOO_FINE]));
    expect(server.sent).toEqual([]);
    fill("How much? (USD)", "1.23");
    press(dialog(), "Record it");
    await windowGone();
    expect(amounts()).toEqual([1.23]);
  });

  test("when it cannot be read it says so, and nothing is quoted or sent", async () => {
    server.permissions = NO_SETTINGS;
    server.answers[CURRENCY] = new Error("synthetic");
    await record();
    fillAmount("1.234");
    expect(line()).toBe(FAILED);
    press(dialog(), "Record it");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(FAILED));
    expect(server.sent).toEqual([]);
  });

  test("a payment and a deletion name the amount without a currency until it is there, and no payment is sent", async () => {
    server.permissions = NO_SETTINGS;
    server.answers[CURRENCY] = undefined;
    server.pages = [[{ ...POWER, amount: 1.234 }]];
    const page = openPage();
    await settled();
    await openWindow(openRow("Electricity"), "Delete");
    expect(words(dialog())).toMatch(/1\.234(?! [A-Z]{3})/);
    press(dialog(), "Go back");
    await windowGone();
    await openWindow(openRow("Electricity"), "Pay it");
    pick("Cash box");
    expect(words(dialog())).toMatch(/1\.234(?! [A-Z]{3})/);
    expect(line()).toBe(READING);
    press(dialog(), "Record the payment");
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(READING));
    expect(server.sent).toEqual([]);
    page.changed(() => (server.answers[CURRENCY] = "USD"));
    expect(words(dialog())).toContain("1.234 USD");
  });

  describe("when neither read is open to this person", () => {
    const TWO = "The dealership's currency could not be read, so an amount typed here takes at most two decimals.";
    beforeEach(() => {
      server.permissions = without(NO_SETTINGS, "view:finance");
    });
    /** The press was answered: by a refusal beside a field, or by a call. */
    const answered = () => waitFor(() => expect(server.sent.length || alerts().length).toBeGreaterThan(0));

    test("a third decimal is refused, because the server could round it away, and nothing is sent", async () => {
      await record();
      fillAmount("1.234");
      press(dialog(), "Record it");
      await answered();
      expect(amounts()).toEqual([]);
      expect(alerts()).toEqual([TWO]);
      expect(line()).toBe(TWO);
    });

    test("two decimals are sent, no currency is named and nothing is quoted", async () => {
      await record();
      fillAmount("12,345");
      press(dialog(), "Record it");
      await waitFor(() => expect(alerts()).toEqual([EITHER_WAY]));
      fill("How much?", "1.23");
      expect(line()).toBe(TWO);
      press(dialog(), "Record it");
      await windowGone();
      expect(amounts()).toEqual([1.23]);
      expect(toast.error).not.toHaveBeenCalled();
    });

    test("a stored amount that nobody touched goes back as it is, and a finer one typed over it does not", async () => {
      server.pages = [[{ ...POWER, amount: 1.234, taxAmount: 0.123 }]];
      openPage();
      await settled();
      await openWindow(openRow("Electricity"), "Edit");
      fill("How much?", "1.235");
      fill("Tax included in it", "0.124");
      press(dialog(), "Save");
      await answered();
      expect(amounts()).toEqual([]);
      expect(alerts()).toEqual([TWO, TWO]);
      fill("How much?", "1.234");
      fill("Tax included in it", "0.123");
      press(dialog(), "Save");
      await windowGone();

      // The window that only asks how it was paid has no amount to type.
      await openWindow(openRow("Electricity"), "Pay it");
      pick("Cash box");
      expect(line()).toBe(OFF);
      press(dialog(), "Record the payment");
      await windowGone();
      expect(server.sent.map(({ args }) => [args.status, args.amount, args.taxAmount])).toEqual([["PENDING", 1.234, 0.123], ["PAID", 1.234, 0.123]]);
    });
  });
});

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
