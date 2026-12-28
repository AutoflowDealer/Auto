import type { FunctionReturnType } from "convex/server";
import { dayAndMonth } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { formatExactMinorAmount, moneyDisplayLabel, type MoneyLocale } from "@/lib/moneyDisplay";

/**
 * What the two supplier pages say about money. Every amount is one the server sent: nothing here is added up, and what
 * the dealership owes is never set against what it is owed.
 */
export type BalanceRow = FunctionReturnType<typeof api.supplierBalances.list>["page"][number];
type BalanceCurrency = BalanceRow["currencies"][number];

const DAY_MS = 86_400_000;
/** The server ages supplier accounts by the day in Amman, wherever the reader is. */
export const dayInAmman = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(at);

export const minorText = (minor: number, currency: string, locale: MoneyLocale) =>
  `${formatExactMinorAmount(minor, currency)} ${moneyDisplayLabel(currency, locale)}`;

/** A due day as the server writes it (2026-06-05), with the year only where it is not this year. */
export function dueDayText(day: string, today: string, locale: MoneyLocale): string {
  const at = Date.parse(`${day}T12:00:00Z`);
  if (Number.isNaN(at)) return day;
  const short = dayAndMonth(locale, at, "UTC", "short");
  return day.slice(0, 4) === today.slice(0, 4) ? short : `${short} ${day.slice(0, 4)}`;
}

/**
 * One currency of one account. The server's oldest due day covers both sides, so it says how late the dealership is
 * only where the other side is empty.
 */
export type Side = Readonly<{ currency: string; oweMinor: number; lateMinor: number; daysLate: number | null; dueDay: string | null }>;
export function whatWeOwe(balance: BalanceCurrency, today: string): Side | null {
  if (balance.payableMinor <= 0) return null;
  const dueDay = balance.receivableMinor === 0 ? balance.oldestDueDate : null;
  const late = balance.overduePayableMinor > 0;
  const days = dueDay === null ? 0 : Math.round((Date.parse(today) - Date.parse(dueDay)) / DAY_MS);
  return {
    currency: balance.currency,
    oweMinor: balance.payableMinor,
    lateMinor: balance.overduePayableMinor,
    daysLate: late && days > 0 ? days : null,
    dueDay,
  };
}

export type Lead = Readonly<{ row: BalanceRow; side: Side }>;
/** Late ones first, the longest wait before the others; then by due day. An account without a day comes last. */
export function mostUrgent(rows: readonly BalanceRow[], today: string): Lead | null {
  const owed = rows.flatMap((row) =>
    row.complete ? row.currencies.flatMap((one) => { const side = whatWeOwe(one, today); return side ? [{ row, side }] : []; }) : [],
  );
  const order = ({ side }: Lead) => `${side.lateMinor > 0 ? 0 : 1}${side.dueDay ?? "9999"}`;
  return owed.reduce<Lead | null>((first, one) => (first && order(first) <= order(one) ? first : one), null);
}

export type MoneyFilter = "OWE" | "LATE" | "OWED";
const kept: Record<MoneyFilter, (one: BalanceCurrency) => boolean> = {
  OWE: (one) => one.payableMinor > 0,
  LATE: (one) => one.overduePayableMinor > 0,
  OWED: (one) => one.receivableMinor > 0,
};
export const matching = (rows: readonly BalanceRow[], filter: MoneyFilter) =>
  rows.filter((row) => row.complete && row.currencies.some(kept[filter]));
