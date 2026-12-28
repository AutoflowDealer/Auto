/** What the page's lists are made of. Nothing here asks the server or adds a figure of its own. */
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { calendarDateInTimeZone } from "@/lib/orgBusinessDay";
import { moneyDisplayScale } from "@/lib/moneyDisplay";

export type Order = FunctionReturnType<typeof api.sourcingPayables.listPipeline>[number];
export type Account = FunctionReturnType<typeof api.sourcingPayables.list>[number];
export type CostList = FunctionReturnType<typeof api.supplierCostRecoveries.list>;
export type Cost = CostList["items"][number];

/** Days after which a car that has not arrived is worth a call, and then a problem. */
const SLOW_DAYS = 14;
const LATE_DAYS = 30;

/** Not here yet, here and not sold, a supplier's account that is open, or finished. */
export type Place = "coming" | "here" | "open" | "done";
export type OrderRow = Readonly<{ kind: "order"; key: string; place: "coming" | "here"; order: Order }>;
export type AccountRow = Readonly<{ kind: "account"; key: string; place: "open" | "done"; account: Account }>;
export type Row = OrderRow | AccountRow;

/**
 * Whether an unpaid account has fallen due, by the server's own rule (`isDue` in
 * convex/utils/supplierSettlement.ts, which a component may not import).
 */
export function isDue(account: Account, now: number): boolean {
  if (account.origin === "OPENING") return true;
  if (account.paymentDueTrigger === "FIXED_DATE") return account.paymentDueDate !== undefined && now >= account.paymentDueDate;
  if (account.paymentDueTrigger === "ON_DEMAND") return false;
  return account.saleId !== undefined;
}

/** The status as it stands today: an unpaid account whose day has not come is not waiting for anyone. */
export function standingOf(account: Account, now: number): Account["status"] {
  return account.status === "PENDING" && !isDue(account, now) ? "NOT_YET_DUE" : account.status;
}

/** This page pays an untouched account, whole, also before its day comes. Where the amount is unclear, the window says why. */
export const canPayHere = (account: Account) => account.status === "PENDING";

/** A customer's car before one nobody waits for, and the longest wait first. */
const byWait = (a: Order, b: Order) => Number(b.isHeld) - Number(a.isHeld) || b.daysWaiting - a.daysWaiting;

export function orderRows(orders: readonly Order[]): OrderRow[] {
  return [...orders]
    .sort(byWait)
    .map((order) => ({ kind: "order", key: `order:${order._id}`, place: order.hasArrived ? "here" : "coming", order }));
}

const isDone = ({ status }: Account) => status === "PAID" || status === "CANCELLED";
const doneAt = (account: Account) => account.paidAt ?? account.createdAt;

function payRank(account: Account, now: number): number {
  const standing = standingOf(account, now);
  if (standing === "PENDING") return 0;
  return standing === "NOT_YET_DUE" ? 2 : 1;
}

/** Open accounts that wait for a payment first, the oldest of them on top; finished ones newest first. */
export function accountRows(accounts: readonly Account[], now: number): AccountRow[] {
  const open = accounts.filter((one) => !isDone(one)).sort((a, b) => payRank(a, now) - payRank(b, now) || a.createdAt - b.createdAt);
  const done = accounts.filter(isDone).sort((a, b) => doneAt(b) - doneAt(a));
  return [...open, ...done].map((account) => ({
    kind: "account",
    key: `account:${account._id}`,
    place: isDone(account) ? "done" : "open",
    account,
  }));
}

/** Days make a car late only while it has not arrived. */
export function lateness({ hasArrived, daysWaiting }: Order): "late" | "slow" | null {
  if (hasArrived || daysWaiting < SLOW_DAYS) return null;
  return daysWaiting < LATE_DAYS ? "slow" : "late";
}

/** Money can come back for this cost now: it is in the books and something is left. */
export const canCollect = (cost: Cost) => cost.sourcePostingState === "POSTED" && cost.remainingMinor > 0 && cost.status !== "REVERSED";

export type Amount = Readonly<{ minor: number | null; currency: string }>;

/** The supplier's price in whole minor units. The server sends 0 also when no price was recorded, so 0 is not a price. */
export function priceOf(order: Order, currency: string): Amount {
  const scaled = order.sourceCost * 10 ** moneyDisplayScale(currency);
  const minor = Math.round(scaled);
  const isWhole = Number.isSafeInteger(minor) && Math.abs(scaled - minor) < 0.001;
  return { currency, minor: order.sourceCost > 0 && isWhole ? minor : null };
}

export const leftOf = (account: Account): Amount => ({ minor: account.settlementAmountMinor, currency: account.currency });

/** Each currency on its own; null when one amount is missing, because the rest is not the total. */
export function totalsOf(amounts: readonly Amount[]): { minor: number; currency: string }[] | null {
  const totals = new Map<string, number>();
  for (const { minor, currency } of amounts) {
    if (minor === null) return null;
    totals.set(currency, (totals.get(currency) ?? 0) + minor);
  }
  return [...totals].map(([currency, minor]) => ({ currency, minor }));
}

/** Paid in this month, by the dealership's own calendar. */
export function paidThisMonth(account: Account, now: number, timeZone: string): boolean {
  if (account.status !== "PAID" || !account.paidAt) return false;
  const paid = calendarDateInTimeZone(timeZone, account.paidAt);
  const today = calendarDateInTimeZone(timeZone, now);
  return paid.year === today.year && paid.month === today.month;
}

/** Letters that people write in more than one way are the same letter to a search: أ and ا, ة and ه, ٣ and 3. */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670]/g, "")
    .replaceAll("ة", "ه")
    .replaceAll("ى", "ي")
    .replace(/[٠-٩]/g, (digit) => String((digit.codePointAt(0) ?? 0) - 0x660))
    .toLowerCase();

/** Every word that was typed is in the car's name, its chassis number, the customer's name or the supplier's. */
export function isNamed(row: Row, typed: string): boolean {
  const car = row.kind === "order" ? row.order : row.account;
  const vin = row.kind === "order" ? row.order.vin : row.account.vehicleVin;
  const own = plain([car.vehicleDesc, vin, car.customerName, car.sourcedFromName].filter(Boolean).join(" "));
  return plain(typed)
    .split(/\s+/)
    .every((word) => own.includes(word));
}
