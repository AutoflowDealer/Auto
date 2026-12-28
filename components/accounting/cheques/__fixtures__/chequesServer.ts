/** Synthetic cheques, answered by the synthetic dealership of the dues page. Test-only. Like it, this loads no component. */
import type { Id } from "@/convex/_generated/dataModel";
import type { ChequeRow } from "../../collections/collectionShared";
import { askedFor, convexReact as duesReact, december, NOW, server, usualDay } from "../../dues/__fixtures__/duesServer";

/**
 * The same server, with the dealership's settings as they are stored: the currency's code, and beside it the symbol
 * that people read. A symbol taken for the code rounds the fils away, so the two are never alike here.
 */
export async function convexReact() {
  const { getFunctionName } = await import("convex/server");
  const react = await duesReact();
  const settings = { currency: "JOD", currencySymbol: "د.أ", timezone: "Asia/Amman" };
  return {
    ...react,
    useQuery: (...[ref, args]: Parameters<typeof react.useQuery>) => {
      const value = react.useQuery(ref, args);
      return value && getFunctionName(ref) === "orgSettings:get" ? settings : value;
    },
  };
}

export const LIST = "collections:listCheques";
type Status = ChequeRow["status"];

export const cheque = (id: string, customerName: string, more: Partial<ChequeRow> = {}): ChequeRow => ({
  _id: id as Id<"postDatedCheques">,
  _creationTime: NOW,
  orgId: "org-a" as Id<"organizations">,
  customerId: "customer-1" as Id<"customers">,
  customerName,
  receivableTitle: "Instalment 3 of 12",
  vehicleLabel: "2021 Kia Sportage",
  bank: "First Example Bank",
  chequeNumber: "000101",
  chequeDate: december(24),
  amount: 600,
  status: "HELD",
  isFinanceCompanyCheque: false,
  createdBy: "me" as Id<"users">,
  createdAt: NOW,
  updatedAt: NOW,
  ...more,
});
export const financeCheque = (id: string, customerName: string, more: Partial<ChequeRow> = {}) =>
  cheque(id, customerName, {
    isFinanceCompanyCheque: true, drawerName: "First Example Finance", receivableTitle: undefined,
    applicationId: "deal-1" as Id<"financeApplications">, amount: 11_100, amountMinor: 11_100_000, currency: "JOD", ...more,
  });

export const LATE = cheque("late", "Rania Haddad", { chequeNumber: "000099", chequeDate: december(22), amount: 400 });
export const TODAY = cheque("today", "Omar Khalil");
export const NEXT = cheque("next", "Hani Saleh", { chequeNumber: "000128", chequeDate: december(28), amount: 750 });
export const FINANCE = financeCheque("finance", "Lina Odeh", { chequeNumber: "000130", chequeDate: december(30) });
export const FAR = cheque("far", "Hani Saleh", { chequeNumber: "000110", chequeDate: Date.UTC(2027, 0, 10), amount: 850 });
export const BACK = cheque("back", "Aida Nassar", {
  status: "RETURNED", chequeNumber: "000114", chequeDate: december(10), amount: 850, returnedAt: NOW - 10 * 86_400_000, returnReason: "No money in the account",
});
export const AT_BANK = cheque("bank", "Sami Zaid", {
  status: "DEPOSITED", chequeNumber: "000120", chequeDate: december(20), amount: 900, depositedDate: NOW - 2 * 86_400_000,
});
export const CLEARED = cheque("cleared", "Dana Issa", { status: "CLEARED", chequeNumber: "000090", chequeDate: december(1), clearedAt: NOW - 20 * 86_400_000 });

type Page = Readonly<{ results: readonly ChequeRow[]; status: "Exhausted" | "CanLoadMore" | "LoadingMore"; loadMore?: () => void }>;
export const page = (results: readonly ChequeRow[], more = false, loadMore?: () => void): Page => ({
  results, status: more ? "CanLoadMore" : "Exhausted", ...(loadMore && { loadMore }),
});

/** What each list answers. A list that is not named keeps its usual rows; `undefined` is one that is still being read. */
export function lists(changed: Partial<Record<Status, Page | Error | undefined>> = {}) {
  const usual: Record<Status, Page> = {
    HELD: page([LATE, TODAY, NEXT, FINANCE, FAR]),
    RETURNED: page([BACK]),
    DEPOSITED: page([AT_BANK]),
    CLEARED: page([CLEARED]),
    REPLACED: page([]),
    CANCELLED: page([]),
  };
  const all: Partial<Record<Status, Page | Error | undefined>> = { ...usual, ...changed };
  server.answers[LIST] = ({ status }: { status: Status }) => all[status];
}
/** One cheque in its own list, and nothing in the others. */
export const only = (row: ChequeRow) =>
  lists({ HELD: page([]), RETURNED: page([]), DEPOSITED: page([]), CLEARED: page([]), [row.status]: page([row]) });

/** Two cheques to deposit, three later ones, one that came back and one at the bank. */
export function usualCheques() {
  usualDay();
  server.answers["collections:listReceiptBankOptions"] = {
    banks: [{ _id: "bank-1", name: "Operating bank", currency: "JOD" }, { _id: "bank-2", name: "Second bank", currency: "JOD" }], truncated: false,
  };
  lists();
}
export const listsAsked = () => new Set(askedFor(LIST).map(({ status }) => status));
