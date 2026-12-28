import { canCollect, notPosted, type Account, type Cost, type Order } from "./orderRows";

/** The freshest line behind a window that is open, and whether it may be acted on at all. */
export type Live<T> = Readonly<{
  /** The reader may still do this. */
  may: boolean;
  /** The list it is on was read. */
  isRead: boolean;
  line: T | undefined;
}>;

/** The key of the reason why a window may send nothing now, or null when it may. */
function stopOf<T>({ may, isRead, line }: Live<T>, reason: (line: T) => string | null): string | null {
  if (!may) return "OrdNo_access";
  if (!isRead) return "OrdNo_unread";
  return line ? reason(line) : "OrdNo_gone";
}

export const arrivalStop = (live: Live<Order>) => stopOf(live, ({ hasArrived }) => (hasArrived ? "OrdNo_arrived" : null));

const NOT_PAYABLE: Partial<Record<Account["status"], string>> = {
  PAID: "OrdNo_paid",
  CANCELLED: "OrdNo_cancelled",
  DISPUTED: "OrdNo_disputed",
};
export const payStop = (live: Live<Account>) =>
  stopOf(live, ({ status }) => (status === "PENDING" ? null : NOT_PAYABLE[status] ?? "OrdNo_status"));

export const collectStop = (live: Live<Cost>) =>
  stopOf(live, (cost) => {
    if (canCollect(cost)) return null;
    return cost.status !== "REVERSED" && cost.remainingMinor > 0 ? notPosted(cost) : "OrdNo_back";
  });
