/**
 * No amount of these pages or their windows loses a decimal. The dealership's stored symbol is not a currency code:
 * read as one, its decimals are not known and 316.854 is shown as 316.85 or 317 (SCRUM-1207).
 */
import { cleanup, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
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
  account, ACCOUNTS, APPROVER, at, BOOKS, book, BOXES, countedBox, liquidity, MAIN, MONEY, move, MOVES, NOW, offer, OFFERS, OPENING, SECOND,
  server, session, SETTINGS, transfer, TRANSFERS, usualDay,
} from "./__fixtures__/cashServer";
import { amountsIn, EXACT, everyAmount, expectExact, SHOWN } from "./__fixtures__/everyAmount";
import { openPart, page } from "./__fixtures__/openCash";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the sample dealership stores a symbol that is not its currency code", () => {
  expect(SETTINGS).toMatchObject({ currency: "JOD", currencySymbol: "د.أ" });
});

test("a sentence that ends in a figure does not hide the amount after it", () => {
  const root = document.createElement("div");
  root.append("316.854.", "JOD 316.85");
  expect(amountsIn(root)).toEqual(["316.85"]);
});

const DAY = 86_400_000;
const twice = EXACT * 2;
describe.each(["en", "ar"] as const)("%s", (locale) => {
  beforeEach(() => { state.locale = locale; });

  test("cash and banks, with the transfer, the undo and the late opening windows", async () => {
    Object.assign(server.answers, {
      [BOOKS]: [book({ balanceMinor: EXACT })],
      [ACCOUNTS]: [account({ openingBalanceMinor: EXACT }), account({ _id: SECOND, name: "Savings", openingBalanceMinor: EXACT, isReconciliationTarget: false })],
      [MONEY]: liquidity(EXACT, EXACT),
      [TRANSFERS]: { transfers: [transfer({ amountMinor: EXACT, reference: "Slip" })], nextCursor: null },
      [OFFERS]: [offer({ amountMinor: EXACT })],
      [OPENING]: {
        status: "OK", currency: "JOD", asOfDate: null, controlOpeningMinor: EXACT, bankLinesTotalMinor: EXACT, unattributedOpeningMinor: EXACT,
        banks: [{ bankAccountId: MAIN, name: "Main account", currency: "JOD", openingLineMinor: EXACT, referenceOpeningMinor: twice, differenceMinor: EXACT }],
        unexplainedOpeningDifference: {
          label: { en: "Unexplained difference", ar: "فرق غير مفسر" },
          currencies: [{ currency: "JOD", differenceMinor: EXACT, absoluteDifferenceMinor: EXACT }],
        },
      },
    });
    expectExact(await everyAmount(() => openPart()), locale, ["CashPageMove", "CashPageUndo", "CashPageLateDo"]);
  }, 60_000);

  const MOVEMENTS = [move("SALE", EXACT), move("PAYOUT", EXACT)];
  const SHORT = { closingCountMinor: EXACT, varianceMinor: -EXACT, openingFloatMinor: twice };
  const EARLIER = countedBox({ _id: "day-1", status: "APPROVED", openedAt: at(9) - DAY, closedAt: at(18) - DAY, ...SHORT } as never);
  test.each([
    ["not opened yet", [EARLIER], "BoxDoOpen"],
    ["open", [session({ openingFloatMinor: EXACT }), EARLIER], "BoxDoMove"],
    ["being counted", [session({ status: "COUNTING", openingFloatMinor: EXACT }), EARLIER], "BoxDoWrite"],
    ["counted", [countedBox(SHORT), EARLIER], "BoxDoApprove"],
  ])("the cash box, %s", async (_, boxes, button) => {
    if (button === "BoxDoApprove") server.permissions = APPROVER;
    Object.assign(server.answers, { [BOXES]: boxes, [MOVES]: MOVEMENTS });
    expectExact(await everyAmount(() => openPart("drawer")), locale, [button]);
  }, 60_000);

  test("the lines of a bank statement, on both of its lists", async () => {
    const line = { _id: "l-1", statementDate: NOW, description: "Deposit", amountMinor: EXACT, status: "MATCHED" };
    Object.assign(server.answers, {
      "bankAccounts:getBookBalance": { bankAccountId: MAIN, name: "Main account", currency: "JOD", asOf: NOW, balanceMinor: EXACT, status: "OK" },
      "bankReconciliation:suggestMatches": [{ ...line, statementLineId: "l-1", candidates: [] }],
      "bankReconciliation:listStatementLines": [line],
    });
    await openPart("match");
    // The table of this older panel is its own; the page is there before it is.
    await within(page()).findByRole("table", {}, { timeout: 50_000 });
    const list = () => amountsIn(page().querySelector("table")!);
    const waiting = list();
    fireEvent.click(within(page()).getByRole("button", { name: dictionaries[locale].MatchedLines }));
    expect({ waiting, matched: list() }).toEqual({ waiting: [SHOWN], matched: [SHOWN] });
  }, 60_000);
});
