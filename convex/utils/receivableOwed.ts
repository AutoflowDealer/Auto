/**
 * What a customer owes, from `receivables` rows: the collections rule (`collections.summary`), with
 * the dealership's day deciding what is late. The existing screens move to this with their redesign.
 */
import { roundMoney } from "../collections/amounts";
import type { Doc } from "../_generated/dataModel";

export const OPEN_RECEIVABLE_STATUSES = ["OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED"] as const;

type Row = Pick<Doc<"receivables">, "status" | "outstandingAmount" | "dueDate" | "isDeleted">;

export function isOwed(row: Row): boolean {
  return !row.isDeleted && (OPEN_RECEIVABLE_STATUSES as readonly string[]).includes(row.status);
}

/** Late means due before today. `todayStart` is today's calendar key; a debt due today is not late. */
export function isLate(row: Row, todayStart: number): boolean {
  return row.dueDate < todayStart;
}

export function sumOwed(rows: Row[], todayStart: number, currency: string) {
  const owed = rows.filter(isOwed);
  const total = (some: Row[]) => roundMoney(some.reduce((sum, row) => sum + row.outstandingAmount, 0), currency);
  return { amount: total(owed), late: total(owed.filter((row) => isLate(row, todayStart))), count: owed.length };
}
