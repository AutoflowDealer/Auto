import { describe, expect, test } from "vitest";
import { dayText, repeatDates, repaymentTime } from "./planDates";

describe("advance calendar in UTC", () => {
  test("January 31 uses February's last day then returns to March 31", () => {
    expect(repeatDates("2026-01-31", 3)).toEqual([
      "2026-01-31",
      "2026-02-28",
      "2026-03-31",
    ]);
    expect(repeatDates("2027-12-30", 4)).toEqual([
      "2027-12-30",
      "2028-01-30",
      "2028-02-29",
      "2028-03-30",
    ]);
  });
  test("invalid inputs never produce a partial schedule", () => {
    for (const count of [0, 121, -1, NaN, Infinity, 1.3])
      expect(repeatDates("2026-01-01", count)).toEqual([]);
    for (const start of ["", "2026-02-30", "2026-00-00", "not a date"])
      expect(repeatDates(start, 3)).toEqual([]);
  });
  test("retains the issue timestamp for a same-day direct repayment only", () => {
    const issued = Date.UTC(2026, 0, 1, 23, 59);
    expect(dayText(issued)).toBe("2026-01-01");
    expect(repaymentTime("2026-01-01", issued)).toBe(issued);
    expect(repaymentTime("2026-01-02", issued)).toBe(Date.UTC(2026, 0, 2));
    expect(repaymentTime("2025-12-31", issued)).toBe(Date.UTC(2025, 11, 31));
  });
});
