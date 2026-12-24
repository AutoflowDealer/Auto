/**
 * What a customer owes. Two sources that never hold the same debt (see the ADR): `receivables` rows,
 * the collections rule (`collections.summary`), and the open customer invoices of completed sales. The
 * dealership's day decides what is late. The existing screens move to this with their redesign.
 */
import { roundMoney } from "../collections/amounts";
import type { Doc } from "../_generated/dataModel";
import { orgDayCalendarKeyRange } from "./orgBusinessDay";

/** Late-most first: a read that has to stop early has read these before the rest. */
export const OPEN_RECEIVABLE_STATUSES = ["OVERDUE", "RESCHEDULED", "PARTIALLY_PAID", "OPEN"] as const;

export type Today = { timeZone: string; start: number };
export type DebtSource = "COLLECTIONS" | "INVOICE";

export function isOwed(row: Pick<Doc<"receivables">, "status" | "isDeleted">): boolean {
  return !row.isDeleted && (OPEN_RECEIVABLE_STATUSES as readonly string[]).includes(row.status);
}

/** A due date is stored as a UTC-midnight calendar key, or on some writers as a moment. */
export function dueDayKey(dueDate: number, timeZone: string): number {
  return dueDate % 86_400_000 === 0 ? dueDate : orgDayCalendarKeyRange(timeZone, dueDate).start;
}

/** Late means due before today. A debt due today is not late. */
export function isLate(dueDate: number, today: Today): boolean {
  return dueDayKey(dueDate, today.timeZone) < today.start;
}

export function sumOwed(
  debts: { source: DebtSource; amount: number; dueDate: number }[],
  today: Today,
  currency: string
) {
  const total = (some: typeof debts) => roundMoney(some.reduce((sum, debt) => sum + debt.amount, 0), currency);
  return {
    amount: total(debts),
    late: total(debts.filter((debt) => isLate(debt.dueDate, today))),
    count: debts.length,
    collections: total(debts.filter((debt) => debt.source === "COLLECTIONS")),
    invoices: total(debts.filter((debt) => debt.source === "INVOICE")),
  };
}
