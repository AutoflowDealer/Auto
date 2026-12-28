import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { carName, wasPaid } from "@/components/expenses/expenseForm";
import type { Moved } from "@/components/expenses/expense.schema";
import { dayAndMonth, monthName, type Wording } from "@/components/dashboard/showroom/wording";

/** What the page knows about expenses, and how it narrows, orders and compares them. No React here. */
export type Expense = FunctionReturnType<typeof api.expenses.list>["page"][number];

/** How things are said: the words, the language, amounts in the dealership's currency, and the year it is. */
export type Said = Wording & Readonly<{ money: (amount: number) => string; year: number }>;

export const SHOWS = ["all", "showroom", "car", "unpaid"] as const;
export type Show = (typeof SHOWS)[number];
export const ORDERS = ["newest", "oldest", "largest"] as const;
export type Order = (typeof ORDERS)[number];
export const EVERY_KIND = "all";
export type Choice = Readonly<{ show: Show; kind: string; order: Order; typed: string }>;
export const EVERYTHING: Choice = { show: "all", kind: EVERY_KIND, order: "newest", typed: "" };
/** The order is not a filter: it hides nothing. */
export const narrows = ({ show, kind, typed }: Choice) => show !== "all" || kind !== EVERY_KIND || typed.trim() !== "";

export const isUnpaid = (expense: Expense) => !wasPaid(expense);
export const kindWord = ({ t }: Pick<Said, "t">, { category }: Expense) => t(`SpendKind_${category}`);
export const carWord = ({ t }: Pick<Said, "t">, { vehicleId, vehicleSummary }: Expense) =>
  vehicleSummary ? carName(vehicleSummary) : t(vehicleId ? "SpendForCar" : "SpendForShowroom");

const FITS: Record<Show, (expense: Expense) => boolean> = {
  all: () => true,
  showroom: ({ vehicleId }) => !vehicleId,
  car: ({ vehicleId }) => Boolean(vehicleId),
  unpaid: isUnpaid,
};

/** Every typed word is in its name, its car, its kind or who was paid. */
export function fits(expense: Expense, { show, kind, typed }: Choice, said: Pick<Said, "t">): boolean {
  if (!FITS[show](expense) || (kind !== EVERY_KIND && expense.category !== kind)) return false;
  const text = [expense.title, expense.vehicleSummary, kindWord(said, expense), expense.vendor].join(" ").toLowerCase();
  return typed.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}

/** Two of the same day stand in the order they were recorded. */
const byDay = (a: Expense, b: Expense) => a.date - b.date || a._creationTime - b._creationTime;
const COMPARES: Record<Order, (a: Expense, b: Expense) => number> = {
  oldest: byDay,
  newest: (a, b) => byDay(b, a),
  largest: (a, b) => b.amount - a.amount || byDay(b, a),
};
export const ordered = (expenses: readonly Expense[], order: Order) => [...expenses].sort(COMPARES[order]);

/** An expense is kept under midnight UTC of its day, so its day and month are read there too. */
export function dayOf({ locale, year }: Said, at: number): string {
  const day = dayAndMonth(locale, at, "UTC");
  const its = new Date(at).getUTCFullYear();
  return its === year ? day : `${day} ${its}`;
}

export type Month = Readonly<{ name: string; expenses: Expense[] }>;
/** Ordered expenses under the month each belongs to. */
export function byMonth(expenses: readonly Expense[], { locale }: Said): Month[] {
  const months = new Map<string, Expense[]>();
  for (const expense of expenses) {
    const day = new Date(expense.date);
    const name = `${monthName(locale, day.getUTCFullYear(), day.getUTCMonth() + 1)} ${day.getUTCFullYear()}`;
    months.set(name, [...(months.get(name) ?? []), expense]);
  }
  return [...months].map(([name, rows]) => ({ name, expenses: rows }));
}

/** Everything a window shows or sends. */
const COMPARED = [
  "title", "amount", "taxAmount", "date", "category", "vehicleId", "status", "vendor", "vendorSupplierId", "payerId",
  "paymentMethod", "bankAccountId", "notes", "isPrepaid", "amortizationMonths", "amortizationStartDate", "costBearer",
] as const satisfies readonly (keyof Expense)[];

/** The rows the page holds, and whether they are all there are. Null while there is no answer. */
export type Held = Readonly<{ rows: readonly Expense[]; whole: boolean }> | null;

/** Whether an expense still stands as its window was opened with it, asked at the moment of pressing. */
export function movedFrom(opened: Expense, held: Held): Moved | null {
  const now = held?.rows.find(({ _id }) => _id === opened._id);
  if (!now) return held?.whole ? "SpendMovedGone" : "SpendMovedUnknown";
  return COMPARED.some((field) => now[field] !== opened[field]) ? "SpendMovedChanged" : null;
}
