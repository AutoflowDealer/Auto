import {
  isFinishedStageState,
  isLiveStageState,
  STAGE_LABEL_KEY,
  type DealStageState,
} from "@/components/applications/cockpit/DealStagePresentation";
import { orderStagesForDisplay } from "@/components/applications/cockpit/dealStageDisplayOrder";
import { applicationReason, type ApplicationQueueFacts } from "@/lib/deals/applicationReason";
import type { DealReason, DealRow, DealWaitingOn } from "./dealTypes";

export { applicationReason, type ApplicationQueueFacts };

/**
 * Turns the two list queries' rows into ONE deal row each — the mapping is
 * pure so it can be exercised on fixtures, and it is the only place a list
 * fact becomes a queue reason.
 *
 * Reasons are derived from served facts and nothing else. Where a fact is
 * not served (a stage-rail blocker, an aggregate), no reason is invented.
 */

/** The financed-deal row as `applications.list` serves it (the fields read here). */
export type ApplicationListRow = {
  _id: string;
  status: string;
  createdAt: number;
  updatedAt?: number;
  customerName: string;
  vehicleDesc: string;
  companyName: string;
  companyLabelKey: string | null;
  salespersonName: string | undefined;
  financedAmount: number;
  hasPendingDepositResolution: boolean;
  companyId?: string;
  disbursedAt?: number;
  supplierSettlementRoute?: string;
  /** SCRUM-808: absent until the deploy backfill reaches an older deal. */
  dealNumber?: number;
};

/** The sale row as `sales.list` serves it (the fields read here). */
export type SaleListRow = {
  _id: string;
  status: "PENDING" | "COMPLETED" | "CANCELLED";
  saleDate: number;
  salePrice: number;
  customerName: string;
  vehicleSummary: string;
  salespersonName: string;
  applicationId?: string;
  /** FINANCED is a property of the SALE, not of whether an application exists. */
  financingType?: "CASH" | "FINANCED" | "LEASE";
  /** The linked application's queue facts, served with the sale (Codex SCRUM-603-1). */
  linkedApplication?: ApplicationQueueFacts;
  /** SCRUM-808: absent until the deploy backfill reaches an older deal. */
  dealNumber?: number;
};

const APPLICATION_STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  PENDING_DOCS: "PendingDocs",
  UNDER_REVIEW: "UnderReview",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

export function applicationRow(
  app: ApplicationListRow,
  orgId: string,
  t: (key: string) => string
): DealRow {
  const { reason, waitingOn } = applicationReason(app);
  const statusKey = app.hasPendingDepositResolution ? "DepositPending" : (APPLICATION_STATUS_LABEL[app.status] ?? app.status);
  return {
    key: `app_${app._id}`,
    href: `/${orgId}/applications/${app._id}/deal`,
    kind: "FINANCED",
    customerName: app.customerName,
    vehicleDesc: app.vehicleDesc,
    financierLabel: app.companyLabelKey ? t(app.companyLabelKey) : app.companyName,
    statusLabel: t(statusKey),
    statusTone:
      app.status === "CLOSED"
        ? "done"
        : app.status === "REJECTED" || app.status === "CANCELLED"
          ? "stopped"
          : app.status === "APPROVED" || app.status === "UNDER_REVIEW"
            ? "active"
            : "neutral",
    reason,
    waitingOn,
    since: app.updatedAt ?? app.createdAt,
    sinceKind: app.updatedAt === undefined ? "CREATED" : "UPDATED",
    salespersonName: app.salespersonName ?? "",
    // The selling price of a financed deal is the cockpit's customer sale price, served per row by
    // `dealListRow.figures` to a caller who may see it; the financed amount is not a selling price.
    amountLabel: null,
    source: { kind: "APPLICATION", id: app._id },
    dealNumber: app.dealNumber,
  };
}

// A sale still to be completed is the dealership's move. Past that, a
// financed deal's queue state is its application's — an unpaid financier
// receipt or a held deposit — read through the one rule, never re-derived.
function saleQueue(
  sale: SaleListRow,
  externallyFinanced: boolean
): { reason: DealReason | null; waitingOn: DealWaitingOn } {
  if (sale.status === "PENDING") {
    return { reason: externallyFinanced ? "SALE_PENDING" : "CASH_PENDING", waitingOn: "DEALERSHIP" };
  }
  return sale.linkedApplication ? applicationReason(sale.linkedApplication) : { reason: null, waitingOn: "NONE" };
}

export function saleRow(
  sale: SaleListRow,
  orgId: string,
  t: (key: string) => string,
  formatAmount: (major: number) => string
): DealRow {
  // `sales.create` accepts FINANCED / LEASE with no application at all, so an
  // applicationless financed sale is ordinary — the same rule `sales.dealCockpit`
  // applies (`externallyFinanced`). Deriving the kind from the application's
  // absence would label those "Cash" and queue them as a cash sale to complete.
  const externallyFinanced =
    sale.applicationId !== undefined || sale.financingType === "FINANCED" || sale.financingType === "LEASE";
  const queue = saleQueue(sale, externallyFinanced);
  return {
    key: `sale_${sale._id}`,
    href: `/${orgId}/sales/${sale._id}/deal`,
    kind: externallyFinanced ? "FINANCED" : "CASH",
    customerName: sale.customerName,
    vehicleDesc: sale.vehicleSummary,
    financierLabel: null,
    statusLabel: t(
      sale.status === "PENDING" ? "SaleStatusPending" : sale.status === "COMPLETED" ? "SaleStatusCompleted" : "Cancelled"
    ),
    statusTone: sale.status === "COMPLETED" ? "done" : sale.status === "CANCELLED" ? "stopped" : "active",
    reason: queue.reason,
    waitingOn: queue.waitingOn,
    applicationUnread: sale.applicationId !== undefined && sale.linkedApplication === undefined,
    since: sale.saleDate,
    sinceKind: "SALE_DATE",
    salespersonName: sale.salespersonName,
    amountLabel: formatAmount(sale.salePrice),
    source: { kind: "SALE", id: sale._id },
    dealNumber: sale.dealNumber,
  };
}

/**
 * One entry per deal. A financed deal that has been finalized ALSO has a sale
 * row (`sales.applicationId` set); that sale is the same deal, and it is
 * dropped ONLY when its application row is actually among the loaded
 * applications. The two sources paginate independently, so a loaded sale
 * whose application sits on a page not yet fetched keeps its own entry —
 * rendered as the FINANCED deal it is, at the sale deal URL (the canonical
 * address once a sale exists), with no financier or queue state invented —
 * and coalesces into the application row once that page arrives. Dropping it
 * unconditionally made a finalized deal vanish from the only register.
 */
export function mergeDealRows(
  applications: ReadonlyArray<ApplicationListRow>,
  sales: ReadonlyArray<SaleListRow>,
  orgId: string,
  t: (key: string) => string,
  formatAmount: (major: number) => string
): DealRow[] {
  const loadedApplicationIds = new Set(applications.map((app) => app._id));
  return [
    ...applications.map((app) => applicationRow(app, orgId, t)),
    ...sales
      .filter((sale) => sale.applicationId === undefined || !loadedApplicationIds.has(sale.applicationId))
      .map((sale) => saleRow(sale, orgId, t, formatAmount)),
  ];
}

export type PagingStatus = "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";

/**
 * Folds the paginated sources' statuses into what the Deals list may claim.
 * `complete` is an allow-list — every source Exhausted — never the absence of
 * the other flags: a first page in flight sets neither (SCRUM-603-2).
 */
export function dealsPaging(statuses: readonly PagingStatus[]): {
  complete: boolean;
  canLoadMore: boolean;
  loadingMore: boolean;
} {
  return {
    complete: statuses.every((s) => s === "Exhausted"),
    canLoadMore: statuses.includes("CanLoadMore"),
    loadingMore: statuses.includes("LoadingMore"),
  };
}

/** A deal's step rail as the cockpit serves it (`dealListRow.figures`): keys and states only. */
export type ServedStage = Readonly<{ key: string; state: DealStageState }>;

/** Where the deal is, in the cockpit's own words: the live step, every step done, or stopped. */
export type DealStep =
  | Readonly<{ kind: "LIVE"; labelKey: string; blocked: boolean }>
  | Readonly<{ kind: "DONE" }>
  | Readonly<{ kind: "STOPPED" }>;

/**
 * The live step exactly as the cockpit picks it: the rail in DISPLAY order
 * (`orderStagesForDisplay`), first stage the server marked CURRENT or BLOCKED
 * (`isLiveStageState`), named through the cockpit's own label map. No live
 * stage means every step is finished or the deal stopped; nothing is inferred
 * from the list's status.
 */
export function currentDealStep(stages: ReadonlyArray<ServedStage>): DealStep | null {
  if (stages.length === 0) return null;
  const ordered = orderStagesForDisplay(stages);
  const live = ordered.find((stage) => isLiveStageState(stage.state));
  if (live) {
    return { kind: "LIVE", labelKey: STAGE_LABEL_KEY[live.key] ?? live.key, blocked: live.state === "BLOCKED" };
  }
  if (ordered.some((stage) => stage.state === "STOPPED")) return { kind: "STOPPED" };
  return ordered.every((stage) => isFinishedStageState(stage.state)) ? { kind: "DONE" } : null;
}