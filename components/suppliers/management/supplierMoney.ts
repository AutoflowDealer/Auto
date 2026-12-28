import type { FunctionReturnType } from "convex/server";
import { dayAndMonth } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { formatExactMinorAmount, moneyDisplayLabel, type MoneyLocale } from "@/lib/moneyDisplay";

/**
 * What the two supplier pages say about money. Every amount here is one the server sent, and what the dealership owes is
 * never set against what it is owed.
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
 * only where the other side is empty. Where a part is in dispute the server does not say whether that is the late part,
 * and an amount in dispute is not paid: then neither lateness nor a due day is known.
 */
export type Side = Readonly<{
  currency: string; oweMinor: number; lateMinor: number; disputedMinor: number; daysLate: number | null; dueDay: string | null;
}>;
export function whatWeOwe(balance: BalanceCurrency, today: string): Side | null {
  if (balance.payableMinor <= 0) return null;
  const disputedMinor = balance.disputedPayableMinor;
  const lateMinor = disputedMinor > 0 ? 0 : balance.overduePayableMinor;
  const dueDay = balance.receivableMinor === 0 && disputedMinor === 0 ? balance.oldestDueDate : null;
  const days = dueDay === null ? 0 : Math.round((Date.parse(today) - Date.parse(dueDay)) / DAY_MS);
  return {
    currency: balance.currency,
    oweMinor: balance.payableMinor,
    lateMinor,
    disputedMinor,
    daysLate: lateMinor > 0 && days > 0 ? days : null,
    dueDay,
  };
}

type Owed = Readonly<{ row: BalanceRow; side: Side }>;
/** `inOrder`: every due day is known, so it can be said who is next. `suppliers`: how many we owe among these rows. */
export type Lead = Owed & Readonly<{ inOrder: boolean; suppliers: number }>;
/** Late ones first, the longest wait before the others; then by due day. An account without a day comes last. */
export function mostUrgent(rows: readonly BalanceRow[], today: string): Lead | null {
  const owed = rows.flatMap((row) =>
    row.complete ? row.currencies.flatMap((one) => { const side = whatWeOwe(one, today); return side ? [{ row, side }] : []; }) : [],
  );
  const order = ({ side }: Owed) => `${side.lateMinor > 0 ? 0 : 1}${side.dueDay ?? "9999"}`;
  const first = owed.reduce<Owed | null>((lead, one) => (lead && order(lead) <= order(one) ? lead : one), null);
  return first && {
    ...first,
    inOrder: owed.every(({ side }) => side.dueDay !== null),
    suppliers: new Set(owed.map(({ row }) => row.supplierId)).size,
  };
}

export type MoneyFilter = "OWE" | "LATE" | "OWED";
const kept: Record<MoneyFilter, (one: BalanceCurrency) => boolean> = {
  OWE: (one) => one.payableMinor > 0,
  LATE: (one) => one.overduePayableMinor > 0 && one.disputedPayableMinor === 0,
  OWED: (one) => one.receivableMinor > 0,
};
/** Something is late, and something is in dispute, and the server does not say whether they are the same amount. */
export const lateUnclear = (rows: readonly BalanceRow[]) =>
  rows.some((row) => row.complete && row.currencies.some((one) => one.overduePayableMinor > 0 && one.disputedPayableMinor > 0));
export const matching = (rows: readonly BalanceRow[], filter: MoneyFilter) =>
  rows.filter((row) => row.complete && row.currencies.some(kept[filter]));
