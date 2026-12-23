import { describe, expect, test } from "vitest";
import { dueDayKey, isLate, isOwed, sumOwed } from "./receivableOwed";

const DAY = 86_400_000;
const TODAY = { timeZone: "Asia/Amman", start: Date.UTC(2026, 11, 23) };
const row = (status: Parameters<typeof isOwed>[0]["status"]) => ({ status });
const debt = (source: "COLLECTIONS" | "INVOICE", amount: number, dueDate = TODAY.start) => ({ source, amount, dueDate });

describe("the owed rule", () => {
  test("counts the four open statuses and nothing settled or deleted", () => {
    for (const status of ["OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED"] as const) {
      expect(isOwed(row(status))).toBe(true);
    }
    for (const status of ["PAID", "CANCELLED", "REFUNDED"] as const) expect(isOwed(row(status))).toBe(false);
    expect(isOwed({ status: "OPEN", isDeleted: true })).toBe(false);
  });

  test("is late only from the day after it was due", () => {
    expect(isLate(TODAY.start, TODAY)).toBe(false);
    expect(isLate(TODAY.start + DAY, TODAY)).toBe(false);
    expect(isLate(TODAY.start - DAY, TODAY)).toBe(true);
  });

  test("reads a stored moment as the dealership's day and keeps a date key", () => {
    expect(dueDayKey(TODAY.start, TODAY.timeZone)).toBe(TODAY.start);
    expect(dueDayKey(TODAY.start - 90 * 60_000, TODAY.timeZone)).toBe(TODAY.start);
  });

  test("sums both sources in the currency's precision", () => {
    const debts = [
      debt("COLLECTIONS", 0.1, TODAY.start - DAY),
      debt("INVOICE", 0.2, TODAY.start - DAY),
      debt("COLLECTIONS", 1.0005),
    ];
    expect(sumOwed(debts, TODAY, "JOD")).toEqual({ amount: 1.301, late: 0.3, count: 3, collections: 1.101, invoices: 0.2 });
    expect(sumOwed([], TODAY, "JOD")).toEqual({ amount: 0, late: 0, count: 0, collections: 0, invoices: 0 });
  });
});
