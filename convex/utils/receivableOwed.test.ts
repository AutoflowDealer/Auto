import { describe, expect, test } from "vitest";
import { isLate, isOwed, sumOwed } from "./receivableOwed";

const TODAY = Date.UTC(2026, 11, 23);
const DAY = 86_400_000;
const row = (status: Parameters<typeof isOwed>[0]["status"], outstandingAmount: number, dueDate = TODAY) => ({
  status,
  outstandingAmount,
  dueDate,
});

describe("the owed rule", () => {
  test("counts the four open statuses and nothing settled or deleted", () => {
    for (const status of ["OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED"] as const) {
      expect(isOwed(row(status, 1))).toBe(true);
    }
    for (const status of ["PAID", "CANCELLED", "REFUNDED"] as const) expect(isOwed(row(status, 1))).toBe(false);
    expect(isOwed({ ...row("OPEN", 1), isDeleted: true })).toBe(false);
  });

  test("is late only from the day after it was due, whatever the status says", () => {
    expect(isLate(row("OVERDUE", 1, TODAY), TODAY)).toBe(false);
    expect(isLate(row("OVERDUE", 1, TODAY + DAY), TODAY)).toBe(false);
    expect(isLate(row("OPEN", 1, TODAY - DAY), TODAY)).toBe(true);
    expect(isLate(row("RESCHEDULED", 1, TODAY - DAY), TODAY)).toBe(true);
  });

  test("sums in the currency's precision", () => {
    const rows = [row("OPEN", 0.1, TODAY - DAY), row("OPEN", 0.2, TODAY - DAY), row("PAID", 5), row("OPEN", 1.0005)];
    expect(sumOwed(rows, TODAY, "JOD")).toEqual({ amount: 1.301, late: 0.3, count: 3 });
    expect(sumOwed([], TODAY, "JOD")).toEqual({ amount: 0, late: 0, count: 0 });
  });
});
