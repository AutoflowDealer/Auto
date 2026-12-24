import { formatDealNumber, parseDealNumberQuery } from "@/lib/deals/dealNumber";
import type { DealReason, DealRow, Translate } from "./dealTypes";

/**
 * Whose turn a deal is, and what the page may say about how many. Both come from the served
 * rows: nothing here guesses a reason, and a count is a total only when every source was read whole.
 */
export type DealTurn = "OURS" | "OTHERS" | "UNKNOWN" | "CLOSED";

export function dealTurn(row: DealRow): DealTurn {
  switch (row.waitingOn) {
    case "DEALERSHIP":
      return "OURS";
    case "OTHERS":
      return "OTHERS";
    case "NONE":
      // "Finished" is the list's status. Without the application's facts money may still be owed on it.
      if (row.applicationUnread) return "UNKNOWN";
      return row.statusTone === "done" || row.statusTone === "stopped" ? "CLOSED" : "UNKNOWN";
    default: {
      const unreachable: never = row.waitingOn;
      return unreachable;
    }
  }
}

/** Money first, then what we can finish ourselves. */
const REASON_ORDER = [
  "DEPOSIT_PENDING",
  "AWAITING_RECEIPT",
  "READY_FOR_HANDOVER",
  "DOCS_PENDING",
  "CASH_PENDING",
  "SALE_PENDING",
  "AWAITING_DECISION",
] as const satisfies readonly DealReason[];

const NEED: Record<DealReason, string> = {
  DEPOSIT_PENDING: "DealsNeedDeposit",
  AWAITING_RECEIPT: "DealsNeedReceipt",
  READY_FOR_HANDOVER: "DealsNeedHandover",
  DOCS_PENDING: "DealsNeedPapers",
  CASH_PENDING: "DealsNeedCash",
  SALE_PENDING: "DealsNeedSale",
  AWAITING_DECISION: "DealsNeedDecision",
};

/** What the deal needs, in words, or that the records do not say. A closed deal needs nothing: its status is said. */
export function dealNeed(row: DealRow, t: Translate): string {
  if (row.reason) return t(NEED[row.reason]);
  return dealTurn(row) === "CLOSED" ? row.statusLabel : t("DealsNeedUnknown");
}

const rank = (row: DealRow) => (row.reason ? REASON_ORDER.indexOf(row.reason) : REASON_ORDER.length);

export type DealsByTurn = Readonly<Record<DealTurn, readonly DealRow[]>>;

export function groupByTurn(rows: readonly DealRow[]): DealsByTurn {
  const groups: Record<DealTurn, DealRow[]> = { OURS: [], OTHERS: [], UNKNOWN: [], CLOSED: [] };
  for (const row of rows) groups[dealTurn(row)].push(row);
  for (const group of Object.values(groups)) group.sort((a, b) => rank(a) - rank(b) || b.since - a.since);
  return groups;
}

/** The headline: which family of texts, for how many, and whether it is good news. */
export type DealsHeadline = Readonly<{ family: string; count: number; calm: boolean }>;

export function dealsHeadline(groups: DealsByTurn, complete: boolean): DealsHeadline {
  const ours = groups.OURS.length;
  if (ours > 0) return { family: complete ? "DealsHeadOurs" : "DealsHeadOursLoaded", count: ours, calm: false };
  if (!complete) return { family: "DealsHeadNoneLoaded", count: 0, calm: false };
  const unknown = groups.UNKNOWN.length;
  if (unknown > 0) return { family: "DealsHeadUnsure", count: unknown, calm: false };
  return { family: groups.OTHERS.length > 0 ? "DealsHeadNoneOurs" : "DealsHeadAllClosed", count: 0, calm: true };
}

/**
 * A typed deal number ("123", "D-000123", Arabic digits) matches exactly, so "123" does not find
 * deal 1234; the names still match in part ("2024" still finds a 2024 car).
 */
export function dealMatcher(search: string): (row: DealRow) => boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return () => true;
  const dealNumber = parseDealNumberQuery(search);
  return (row) =>
    (dealNumber !== null && row.dealNumber === dealNumber) ||
    [row.customerName, row.vehicleDesc, row.financierLabel ?? "", row.salespersonName]
      .join(" ")
      .toLowerCase()
      .includes(needle);
}

/** The row link's name: customers repeat, so the car and the deal number tell two of their deals apart. */
export function dealLinkName(row: DealRow, t: Translate): string {
  return [`${t("OpenDealRow")}: ${row.customerName}`, row.vehicleDesc, formatDealNumber(row.dealNumber)]
    .filter(Boolean)
    .join(" · ");
}
