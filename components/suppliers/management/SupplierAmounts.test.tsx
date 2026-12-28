/**
 * A dealership's settings hold a display symbol ("د.أ") beside the currency code. A formatter that takes the symbol for a
 * code does not know its scale and rounds dinars to two decimals. Every amount here is 316.854, on every part that shows one.
 */
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import {
  account, AT, BOOKS, list, named, OPEN_ACCOUNTS, owed, PAY, payable, PAYABLE, resetServer, sectionOf, server, SETTLED, side, statement, theirs, usualSupplier, written,
} from "./__fixtures__/suppliersServer";
import { leadOfList, leadOfSupplier, openList, openRow, openSupplier, text, textOf } from "./__fixtures__/openSuppliers";

vi.mock("convex/react", async () => (await import("./__fixtures__/suppliersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/suppliersServer")).nextNavigation);

const FILS = 316_854;
const ROUNDED = /316\.85(?!4)|316\.9|317/;
const late = { dueDate: "2026-12-12", daysOverdue: 10 };
/** How many times the exact amount is written, always with its currency beside it. */
const exact = (said: string, unit: string) => said.split(`316.854 ${unit}`).length - 1;

beforeEach(() => {
  resetServer();
  usualSupplier();
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  server.answers["orgSettings:get"] = () => ({ currency: "JOD", currencySymbol: "د.أ" });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each([["en", "JOD"], ["ar", "د.أ"]] as const)("amounts to the fils, in %s", (locale, unit) => {
  const words = dictionaries[locale] as Record<string, string>;
  beforeEach(() => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: () => {}, removeItem: () => {} });
  });

  test("on the list: the top, both sides, the late part and the part in dispute", () => {
    list([named("Bloom"), named("Cedar")], [
      account("Bloom", [side({ payableMinor: FILS, overduePayableMinor: FILS, disputedPayableMinor: FILS, oldestDueDate: "2026-12-12" })]),
      account("Cedar", [side({ payableMinor: 2 * FILS, overduePayableMinor: FILS, receivableMinor: FILS })]),
    ]);
    openList();
    expect(exact(leadOfList(), unit)).toBe(1);
    // Bloom: owed and in dispute. Cedar: the late part and what they owe us.
    expect(exact(text(), unit)).toBe(5);
    expect(text()).toContain(`633.708 ${unit}`);
    expect(text()).not.toMatch(ROUNDED);
  });

  test("on the supplier's page: the top, the figures, the open accounts and every closed row", () => {
    const settled = (kind: string, id: string) => ({
      rows: [{ kind, id, currency: "JOD", status: "PARTIALLY_PAID", dueMinor: 2 * FILS, settledMinor: FILS, lastChangedAt: AT, basis: "RECORDED", settlement: "PARTIAL" }],
      totals: [{ currency: "JOD", settledMinor: FILS }], complete: true, unverifiedCount: 0,
    });
    Object.assign(server.answers, {
      [OPEN_ACCOUNTS]: () => statement(sectionOf([owed("pay-1", FILS, late)]), sectionOf([theirs("rec-1", FILS)])),
      [SETTLED]: () => ({ supplierId: "bloom", payable: settled("PAYABLE", "s1"), receivable: settled("RECEIVABLE", "s2") }),
      [BOOKS]: () => ({
        supplierId: "bloom", status: "AVAILABLE", isReconciled: true, differences: [], excludedOpeningRows: 0, creditSide: "NOT_ATTRIBUTABLE",
        currencies: [{ currency: "JOD", subledgerPaidMinor: FILS, glPaidMinor: FILS, differenceMinor: 0 }],
      }),
      "supplierStatement:unlinkedAttention": () => "NONE",
      "supplierStatement:attention": ({ kind }: Record<string, unknown>) => ({
        page: [{ ...owed("r1", FILS, late), kind, status: "OPEN", step: "OVERDUE", heldReason: null }],
        complete: true, isDone: true, continueCursor: "", pageStatus: null, splitCursor: null, asOfDate: "2026-12-22", unlinked: "NONE",
      }),
    });
    openSupplier();
    // The sentence and its button.
    expect(exact(leadOfSupplier(), unit)).toBe(2);
    expect(exact(textOf(screen.getByRole("region", { name: words.SupShort })), unit)).toBeGreaterThanOrEqual(2);
    for (const title of ["SupReminders", "SupPaid", "SupBooks"]) expect(exact(textOf(openRow(words[title])), unit), title).toBeGreaterThanOrEqual(1);
    expect(text()).not.toMatch(ROUNDED);
  });

  test("in the payment window: the amount, the button and the amount that has moved, and the exact fils are sent", async () => {
    let now = FILS;
    Object.assign(server.answers, {
      [OPEN_ACCOUNTS]: () => statement(sectionOf([owed("pay-1", now, late)])),
      [PAYABLE]: () => payable({ amountDue: now / 1000 }),
    });
    const page = openSupplier();
    fireEvent.click(screen.getAllByRole("button", { name: new RegExp(`316\\.854`) })[0]);
    // Each press is answered before the next one: the window takes no second press while it is busy.
    const pay = () => act(async () => { fireEvent.submit(screen.getByRole("dialog").querySelector("form")!); });
    expect(exact(textOf(screen.getByRole("dialog")), unit)).toBeGreaterThanOrEqual(2);
    page.changed(() => { now = 2 * FILS; });
    await pay();
    expect(textOf(screen.getByRole("alert"))).toContain(`633.708 ${unit}`);
    expect(written(PAY)).toEqual([]);
    page.changed(() => { now = FILS; });
    await pay();
    expect(textOf(screen.getByRole("alert"))).toContain(`316.854 ${unit}`);
    expect(textOf(screen.getByRole("dialog"))).not.toMatch(ROUNDED);
    await pay();
    expect(written(PAY)).toMatchObject([{ expectedSettlementAmountMinor: FILS }]);
  });
});
