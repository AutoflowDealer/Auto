/**
 * SCRUM-858 PR #715 review rounds 2 and 3. Every bank amount is said in that bank's OWN currency and with that
 * currency's own precision (ISO 4217 minor units: JOD has 3, USD has 2), never with the organization's currency at zero
 * decimals: a USD 123.45 balance once read "JOD 123", and a JOD 0.001 difference "JOD 0".
 *
 * Seven records in regression/scenarios/money name this file and its tests, so it kept both when the screen it was
 * written for became the page of cash and banks (SCRUM-1207).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, screen, within } from "@testing-library/react";

vi.mock("convex/react", async () => (await import("./cash/__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cash",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { account, ACCOUNTS, book, BOOKS, NOW, OPENING, sentTo, server, usualDay } from "./cash/__fixtures__/cashServer";
import { lineOf, openPart, openRow, openWindow, press, said, type, windowGone, words } from "./cash/__fixtures__/openCash";

let locale = "en";
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  locale = "en";
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("bank setup keeps the native zero-default balance control and saves exact JOD minor units", async () => {
  await openPart("cash");
  const dialog = await openWindow(document.querySelector("main")!, "Add a bank account");
  type(dialog, /Account name/, "Receiving bank");
  const balance = within(dialog).getByLabelText<HTMLInputElement>(/^Balance/);
  expect(balance.value).toBe("0");
  expect(balance.inputMode).toBe("decimal");
  type(dialog, /^Balance/, "126.4001");
  press(dialog, "Add it");
  expect(await said(dialog)).toBe("Enter a valid amount with the currency's decimal precision.");
  expect(server.sent).toEqual([]);
  type(dialog, /^Balance/, "126.400");
  press(dialog, "Add it");
  await windowGone();
  expect(sentTo("bankAccounts:create")).toEqual([
    expect.objectContaining({ name: "Receiving bank", currency: "JOD", openingBalanceMinor: 126_400 }),
  ]);
});

/** The amount on a bank's line. */
async function amountOf(name: string, currency: string, balanceMinor: number) {
  server.answers[BOOKS] = [book({ name, currency, balanceMinor })];
  server.answers[ACCOUNTS] = [account({ name, currency, isReconciliationTarget: false })];
  const view = await openPart("cash");
  const line = lineOf(name).querySelector("[data-line-name]")!.closest("span")!.parentElement!;
  const amount = words(line.lastElementChild);
  view.unmount();
  return amount;
}

describe("BankAccountsTab book balance money", () => {
  test("English: a USD bank of 123.45 shows dollars with cents, never the organization's JOD at zero decimals", async () => {
    expect(await amountOf("Dollar Bank", "USD", 12_345)).toBe("123.45 USD");
  });

  test("English: a JOD bank holding one fils shows three decimals, not JOD 0", async () => {
    expect(await amountOf("Arab Bank", "JOD", 1)).toBe("0.001 JOD");
  });

  test("Arabic: USD 123.45 and one JOD fils keep Western digits, each in its own currency and precision", async () => {
    locale = "ar";
    expect(await amountOf("Dollar Bank", "USD", 12_345)).toBe("123.45 USD");
    expect(await amountOf("Arab Bank", "JOD", 1)).toBe("0.001 د.أ");
  });

  test("a book balance in a currency whose scale is unknown shows a dash, never a guessed scale", async () => {
    expect(await amountOf("Odd Bank", "XXX", 12_345)).toBe("—");
  });
});

/** A JOD opening. The JOD bank is 0.001 JOD (1 fils) off its stated balance. The USD bank states USD 123.45. */
function openingWithMixedCurrencies() {
  return {
    status: "OK",
    currency: "JOD",
    asOfDate: null,
    controlOpeningMinor: 4_000_000,
    bankLinesTotalMinor: 4_000_000,
    unattributedOpeningMinor: 0,
    banks: [
      { bankAccountId: "jod1", name: "Arab Bank", currency: "JOD", openingLineMinor: 4_000_000, referenceOpeningMinor: 4_000_001, differenceMinor: 1 },
      { bankAccountId: "usd1", name: "Dollar Bank", currency: "USD", openingLineMinor: 0, referenceOpeningMinor: 12_345, differenceMinor: null },
    ],
    unexplainedOpeningDifference: {
      label: { en: "Unexplained opening-balance reconciliation difference", ar: "فرق أرصدة افتتاحية غير مفسر قيد المطابقة" },
      currencies: [{ currency: "JOD", differenceMinor: 1, absoluteDifferenceMinor: 1 }],
    },
  };
}
const bankRow = (id: string) => within(screen.getByTestId("opening-bank-panel")).getByTestId(`opening-bank-row-${id}`);

describe("BankAccountsTab opening reconciliation money", () => {
  const open = async (opening: unknown) => {
    server.answers[OPENING] = opening;
    await openPart("cash");
    openRow(locale === "ar" ? "أرصدة أول يوم" : "First-day balances");
  };

  test.each([
    ["en", "Statement cannot be compared to opening"],
    ["ar", "يتعذّر مقارنة كشف الحساب بالرصيد الافتتاحي"],
  ] as const)("preserves the unverified opening statement status in %s", async (chosen, label) => {
    locale = chosen;
    const opening = openingWithMixedCurrencies();
    await open({
      ...opening,
      banks: opening.banks.map((bank) => (bank.bankAccountId === "jod1" ? { ...bank, differenceMinor: null, referenceNotComparable: true } : bank)),
    });
    expect(within(bankRow("jod1")).getByText(label)).toBeTruthy();
  });

  test("a bank currency whose scale is unknown shows a dash instead of crashing or guessing a scale", async () => {
    const opening = openingWithMixedCurrencies();
    opening.banks[1] = { ...opening.banks[1], currency: "XXX" };
    await open(opening);
    expect(bankRow("usd1").textContent).toBe("Dollar Bank———");
  });

  test("English: each bank amount uses the bank's own currency and precision", async () => {
    await open(openingWithMixedCurrencies());
    expect(words(bankRow("usd1"))).toBe("Dollar Bank0 USD123.45 USD—");
    // The one-fils difference is not rounded away.
    expect(words(bankRow("jod1"))).toBe("Arab Bank4,000 JOD4,000.001 JOD0.001 JOD");
    expect(words(screen.getByTestId("opening-bank-difference"))).toContain("0.001 JOD");
  });

  test("Arabic: same currencies and precision, Western digits, the dinar symbol for JOD", async () => {
    locale = "ar";
    await open(openingWithMixedCurrencies());
    expect(words(bankRow("usd1"))).toBe("Dollar Bank0 USD123.45 USD—");
    expect(words(bankRow("jod1"))).toBe("Arab Bank4,000 د.أ4,000.001 د.أ0.001 د.أ");
    expect(words(screen.getByTestId("opening-bank-difference"))).toContain("0.001 د.أ");
    // ECMA-402 numbering system pinned to latn: no Arabic-Indic digits in any amount.
    expect(screen.getByTestId("opening-bank-panel").textContent).not.toMatch(/[٠-٩۰-۹]/);
  });
});
