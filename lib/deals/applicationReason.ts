/**
 * The one rule for what a finance application is waiting on, used by the Deals
 * list (components/deals/dealRows.ts) and by convex/dashboardShowroom.ts.
 */
export type DealReason =
  | "DEPOSIT_PENDING"
  | "DOCS_PENDING"
  | "AWAITING_DECISION"
  | "READY_FOR_HANDOVER"
  | "AWAITING_RECEIPT"
  | "CASH_PENDING"
  | "SALE_PENDING";

export type DealWaitingOn = "DEALERSHIP" | "OTHERS" | "NONE";

/** What `applicationReason` reads — all of it, and only it. */
export type ApplicationQueueFacts = {
  status: string;
  companyId?: string;
  disbursedAt?: number;
  supplierSettlementRoute?: string;
  hasPendingDepositResolution: boolean;
};

export function applicationReason(app: ApplicationQueueFacts): { reason: DealReason | null; waitingOn: DealWaitingOn } {
  // A held deposit on a stopped deal is real cash with no owner — first,
  // whatever the status says.
  if (app.hasPendingDepositResolution) return { reason: "DEPOSIT_PENDING", waitingOn: "DEALERSHIP" };
  switch (app.status) {
    case "DRAFT":
    case "PENDING_DOCS":
      return { reason: "DOCS_PENDING", waitingOn: "DEALERSHIP" };
    case "UNDER_REVIEW":
      return { reason: "AWAITING_DECISION", waitingOn: "OTHERS" };
    case "APPROVED":
      return { reason: "READY_FOR_HANDOVER", waitingOn: "DEALERSHIP" };
    case "CLOSED":
      // The dealership receipt is expected only from a NAMED financier settling
      // through the dealership; on the direct route the company pays the
      // supplier and there is nothing here to wait for.
      if (app.companyId && !app.disbursedAt && app.supplierSettlementRoute !== "DIRECT_TO_SUPPLIER") {
        return { reason: "AWAITING_RECEIPT", waitingOn: "OTHERS" };
      }
      return { reason: null, waitingOn: "NONE" };
    default:
      return { reason: null, waitingOn: "NONE" };
  }
}
