import type { Read } from "@/components/leads/useLeadReads";
import { dataOf } from "@/components/leads/useLeadReads";
import { canCollect, standingOf, type AccountRow, type Cost, type CostList, type OrderRow, type Row } from "./orderRows";
import { customerOf } from "./orderWords";

/** The one thing that is needed next, and how many more like it there are. */
export type Next =
  | Readonly<{ kind: "pay"; row: AccountRow; count: number }>
  /** `forCustomer`: everyone counted waits for a customer, and this one's name is known. */
  | Readonly<{ kind: "coming"; row: OrderRow; count: number; forCustomer: boolean }>
  | Readonly<{ kind: "open"; row: AccountRow }>
  | Readonly<{ kind: "cost"; cost: Cost }>
  | Readonly<{ kind: "calm" | "unsure" }>;

const isAccount = (row: Row): row is AccountRow => row.kind === "account";
const isComing = (row: Row): row is OrderRow => row.kind === "order" && row.place === "coming";

function nextPayment(rows: readonly Row[], now: number): Next | null {
  const waiting = rows.filter(isAccount).filter(({ account }) => standingOf(account, now) === "PENDING");
  return waiting[0] ? { kind: "pay", row: waiting[0], count: waiting.length } : null;
}

/** A car held for a customer before one that is not, and the one that has waited longest. */
function nextArrival(rows: readonly Row[]): Next | null {
  const coming = rows.filter(isComing);
  const held = coming.filter(({ order }) => order.isHeld);
  if (held[0] && customerOf(held[0].order)) return { kind: "coming", row: held[0], count: held.length, forCustomer: true };
  const [longest] = [...coming].sort((a, b) => b.order.daysWaiting - a.order.daysWaiting);
  return longest ? { kind: "coming", row: longest, count: coming.length, forCustomer: false } : null;
}

/** An open account that a payment here cannot settle: part of it is paid, or it is under dispute. */
function nextOpen(rows: readonly Row[]): Next | null {
  const row = rows.filter(isAccount).find(({ account }) => ["PARTIALLY_PAID", "DISPUTED", "DUE_ON_SALE"].includes(account.status));
  return row ? { kind: "open", row } : null;
}

/**
 * What the top of the page asks for. "Nothing is needed" is said only when all three lists were read to
 * their end; otherwise the page says that it could not check everything.
 */
export function nextThing({ rows, wholeRows, costs, arrivalFirst, now }: Readonly<{
  /** Orders by wait, then accounts by who waits longest, as the lists show them. */
  rows: readonly Row[];
  /** Both the orders and the accounts were read. */
  wholeRows: boolean;
  costs: Read<CostList>;
  /** For someone who records arrivals and no payments, a car comes before a payment. */
  arrivalFirst: boolean;
  now: number;
}>): Next {
  const pay = nextPayment(rows, now);
  const arrival = nextArrival(rows);
  const found = (arrivalFirst ? arrival ?? pay : pay ?? arrival) ?? nextOpen(rows);
  if (found) return found;
  const owed = dataOf(costs);
  const cost = owed?.items.find(canCollect);
  if (cost) return { kind: "cost", cost };
  return { kind: wholeRows && owed?.complete ? "calm" : "unsure" };
}
