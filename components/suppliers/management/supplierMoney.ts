import type { FunctionReturnType } from "convex/server";
import { dayAndMonth } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { formatExactMinorAmount, moneyDisplayLabel, type MoneyLocale } from "@/lib/moneyDisplay";

/**
 * What the two supplier pages say about money. Every amount comes from the server's own, and what the dealership owes is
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
 * What is late for certain and not in dispute. The server's late amount includes what is in dispute, and it does not say
 * how much of it is: at most all of the dispute, so at least the difference is late and can be paid. A total beyond the
 * safe integers can be rounded, and then there is no difference to go by.
 */
export const lateWithoutFigure = (overdueMinor: number, disputedMinor: number) =>
  overdueMinor > 0 && disputedMinor > 0 && !(Number.isSafeInteger(overdueMinor) && Number.isSafeInteger(disputedMinor));
const lateForCertain = (overdueMinor: number, disputedMinor: number) =>
  lateWithoutFigure(overdueMinor, disputedMinor) ? 0 : Math.max(0, overdueMinor - disputedMinor);
export const theyAreLate = (one: BalanceCurrency) => lateForCertain(one.overdueReceivableMinor, one.disputedReceivableMinor) > 0;

/**
 * One currency of one account. The server's oldest due day covers both sides and what is in dispute, so it is ours to
 * keep only where the other side is empty and nothing is in dispute. It is the oldest recorded one: an amount beside it
 * can have none. With a dispute, `lateMinor` is the least that is late.
 */
export type Side = Readonly<{
  currency: string; oweMinor: number; lateMinor: number; disputedMinor: number; daysLate: number | null; dueDay: string | null;
}>;
export function whatWeOwe(balance: BalanceCurrency, today: string): Side | null {
  if (balance.payableMinor <= 0) return null;
  const disputedMinor = balance.disputedPayableMinor;
  const lateMinor = lateForCertain(balance.overduePayableMinor, disputedMinor);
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
/** `inOrder`: each of them has a day, so the earliest one can be named. `suppliers`: how many we owe among these rows. */
export type Lead = Owed & Readonly<{ inOrder: boolean; suppliers: number }>;
/**
 * Late ones first, the longest wait before the others; then by due day. An account without a day comes after those with
 * one, and where the day does not tell two apart, the larger late amount of one currency comes first.
 */
export function mostUrgent(rows: readonly BalanceRow[], today: string): Lead | null {
  const owed = rows.flatMap((row) =>
    row.complete ? row.currencies.flatMap((one) => { const side = whatWeOwe(one, today); return side ? [{ row, side }] : []; }) : [],
  );
  const order = ({ side }: Owed) => `${side.lateMinor > 0 ? 0 : 1}${side.dueDay ?? "9999"}`;
  const before = (one: Owed, other: Owed) =>
    order(one) === order(other)
      ? one.side.currency === other.side.currency && one.side.lateMinor > other.side.lateMinor
      : order(one) < order(other);
  const first = owed.reduce<Owed | null>((lead, one) => (lead && !before(one, lead) ? lead : one), null);
  return first && {
    ...first,
    inOrder: owed.every(({ side }) => side.dueDay !== null),
    suppliers: new Set(owed.map(({ row }) => row.supplierId)).size,
  };
}

export type MoneyFilter = "OWE" | "LATE" | "OWED";
const kept: Record<MoneyFilter, (one: BalanceCurrency) => boolean> = {
  OWE: (one) => one.payableMinor > 0,
  LATE: (one) => lateForCertain(one.overduePayableMinor, one.disputedPayableMinor) > 0,
  OWED: (one) => one.receivableMinor > 0,
};
/** In some currency a due day has passed, and all of what is late may be in dispute. */
export const lateUnclear = (rows: readonly BalanceRow[]) =>
  rows.some((row) => row.complete && row.currencies.some((one) => one.overduePayableMinor > 0 && !kept.LATE(one)));
export const matching = (rows: readonly BalanceRow[], filter: MoneyFilter) =>
  rows.filter((row) => row.complete && row.currencies.some(kept[filter]));
