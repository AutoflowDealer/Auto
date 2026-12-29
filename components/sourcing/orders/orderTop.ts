import { canCollect, isFromBefore, standingOf, type AccountRow, type Cost, type CostList, type OrderRow, type Row } from "./orderRows";
import { customerOf } from "./orderWords";
import { dataOf, type Read } from "./useSourcingReads";

/** The one thing that is needed next, and how many more like it there are. */
export type Next =
  /** `longest`: this one has waited longest. Of two balances from before the system nobody knows which has. */
  | Readonly<{ kind: "pay"; row: AccountRow; count: number; longest: boolean }>
  /** `forCustomer`: everyone counted waits for a customer, and this one's name is known. */
  | Readonly<{ kind: "coming"; row: OrderRow; count: number; forCustomer: boolean }>
  | Readonly<{ kind: "open"; row: AccountRow }>
  | Readonly<{ kind: "cost"; cost: Cost }>
  /** `wait`: the costs are still on their way. `unsure`: something could not be read, or was cut. */
  | Readonly<{ kind: "calm" | "wait" | "unsure" }>;

const isAccount = (row: Row): row is AccountRow => row.kind === "account";
const isComing = (row: Row): row is OrderRow => row.kind === "order" && row.place === "coming";

function nextPayment(rows: readonly Row[]): Next | null {
  const waiting = rows.filter(isAccount).filter(({ account }) => standingOf(account) === "PENDING");
  const longest = waiting.filter(({ account }) => isFromBefore(account)).length < 2;
  return waiting[0] ? { kind: "pay", row: waiting[0], count: waiting.length, longest } : null;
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
  const row = rows.filter(isAccount).find(({ account }) => ["PARTIALLY_PAID", "DISPUTED", "DUE_ON_SALE"].includes(standingOf(account)));
  return row ? { kind: "open", row } : null;
}

/**
 * What the top of the page asks for. "Nothing is needed" is said only when all three lists were read to
 * their end; until then the page says that it is still looking, or that it could not check everything.
 */
export function nextThing({ rows, wholeRows, costs, arrivalFirst }: Readonly<{
  /** Orders by wait, then accounts by who waits longest, as the lists show them. */
  rows: readonly Row[];
  /** Both the orders and the accounts were read. */
  wholeRows: boolean;
  costs: Read<CostList>;
  /** For someone who records arrivals and no payments, a car comes before a payment. */
  arrivalFirst: boolean;
}>): Next {
  const pay = nextPayment(rows);
  const arrival = nextArrival(rows);
  const found = (arrivalFirst ? arrival ?? pay : pay ?? arrival) ?? nextOpen(rows);
  if (found) return found;
  const owed = dataOf(costs);
  const cost = owed?.items.find(canCollect);
  if (cost) return { kind: "cost", cost };
  if (wholeRows && costs.state === "loading") return { kind: "wait" };
  return { kind: wholeRows && owed?.complete ? "calm" : "unsure" };
}
