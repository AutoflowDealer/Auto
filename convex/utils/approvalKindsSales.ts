/**
 * SCRUM-1207 approvals feed: the requests that start at the showroom. Each spec mirrors one live queue and the
 * permission of its approve mutation; see the table in docs/adr/2026-12-23-scrum1207-approval-feed.md.
 */
import type { Doc } from "../_generated/dataModel";
import { noCostAction, currentNoCostDeclaration } from "../cashDealCloseout";
import { tableKind, vehicleTitle, type ApprovalEntry, type ApprovalEnv, type ApprovalKindSpec } from "./approvalShared";
import { dealModeOf } from "./cashDealApplication";
import { formatDealNumber } from "./dealNumberFormat";
import { fromMinorUnits } from "./money";
import { PERMISSIONS } from "./permissions";
import { isCashBalanceApprovalDisabled } from "./saleDebtContainment";
import { canReadVehicleCost, projectVehicleEditPayloadForRole } from "./vehicleCostVisibility";

const profit = tableKind<Doc<"profitApprovalRequests">>({
  kind: "PROFIT",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("profitApprovalRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("profitApprovalRequests")
    .withIndex("by_org_respondedAt", (q) => q.eq("orgId", env.orgId).gt("respondedAt", 0).lt("respondedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.salespersonId,
    decidedAt: row.respondedAt,
    decidedBy: row.approvedBy,
    refused: row.status === "REJECTED",
    details: async () => {
      const vehicle = await env.vehicle(row.vehicleId);
      const seesProfit = canReadVehicleCost(env.role);
      return {
        vehicleId: vehicle?._id,
        vehicleLabel: vehicleTitle(vehicle),
        approvalBlocked: row.status === "PENDING" && (!vehicle || vehicle.isDeleted === true) ? true : undefined,
        ...(row.salePriceMinor !== undefined && row.currency
          ? { amount: fromMinorUnits(row.salePriceMinor, row.currency), currency: row.currency }
          : {}),
        // The manager's note is free text about a profit, and only the salesperson who asked reads it today.
        ...(seesProfit
          ? { requestedProfit: row.requestedProfit, minimumProfit: row.minimumProfit, decisionNote: row.notes }
          : { withheld: ["PROFIT" as const] }),
      };
    },
  }),
});

const deposit = tableKind<Doc<"depositRequests">>({
  kind: "DEPOSIT",
  permission: PERMISSIONS.CONFIRM_FINANCE_DISBURSEMENT,
  waitingRows: (env, take) => env.ctx.db.query("depositRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("depositRequests")
    .withIndex("by_org_resolvedAt", (q) => q.eq("orgId", env.orgId).gt("resolvedAt", 0).lt("resolvedAt", before))
    .order("desc")
    // A withdrawn request has a resolver and no decision.
    .filter((q) => q.neq(q.field("status"), "WITHDRAWN")).take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.requestedAt,
    askedBy: row.requestedBy,
    decidedAt: row.resolvedAt,
    decidedBy: row.resolvedBy,
    refused: row.status === "REJECTED",
    details: async () => {
      const vehicle = await env.vehicle(row.vehicleId);
      return {
        amount: row.amount,
        currency: row.currency,
        reason: row.note,
        decisionNote: row.resolutionReason,
        customerId: row.customerId,
        customerName: await env.customerName(row.customerId),
        vehicleId: vehicle?._id,
        vehicleLabel: vehicleTitle(vehicle),
      };
    },
  }),
});

const vehicleEdit = tableKind<Doc<"vehicleEdits">>({
  kind: "VEHICLE_EDIT",
  permission: PERMISSIONS.EDIT_VEHICLES,
  waitingRows: (env, take) => env.ctx.db.query("vehicleEdits")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("vehicleEdits")
    .withIndex("by_org_resolvedAt", (q) => q.eq("orgId", env.orgId).gt("resolvedAt", 0).lt("resolvedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
    decidedAt: row.resolvedAt,
    decidedBy: row.resolvedBy,
    refused: row.status === "REJECTED",
    details: async () => {
      const vehicle = row.vehicleId ? await env.vehicle(row.vehicleId) : null;
      const shown = projectVehicleEditPayloadForRole(row.payload, env.role);
      const kept = (["purchasePrice", "sourceCost", "minimumProfit"] as const)
        .some((field) => row.payload[field] !== undefined && shown[field] === undefined);
      return {
        requestType: row.type,
        vehicleId: vehicle?._id,
        vehicleLabel: vehicleTitle(vehicle) ?? vehicleTitle(shown),
        amount: shown.sellingPrice,
        currency: shown.sellingPrice === undefined ? undefined : await env.currency(),
        purchaseCost: shown.purchasePrice ?? shown.sourceCost,
        minimumProfit: shown.minimumProfit,
        reason: shown.notes,
        ...(kept ? { withheld: ["COST" as const] } : {}),
      };
    },
  }),
});

const vehicleStatus = tableKind<Doc<"vehicleStatusRequests">>({
  kind: "VEHICLE_STATUS",
  permission: PERMISSIONS.EDIT_VEHICLES,
  waitingRows: (env, take) => env.ctx.db.query("vehicleStatusRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("vehicleStatusRequests")
    .withIndex("by_org_resolvedAt", (q) => q.eq("orgId", env.orgId).gt("resolvedAt", 0).lt("resolvedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
    decidedAt: row.resolvedAt,
    decidedBy: row.resolvedBy,
    refused: row.status === "REJECTED",
    details: async () => {
      const vehicle = await env.vehicle(row.vehicleId);
      return { requestType: row.requestedStatus, reason: row.notes, vehicleId: vehicle?._id, vehicleLabel: vehicleTitle(vehicle) };
    },
  }),
});

const cashBalance = tableKind<Doc<"cashSaleBalanceApprovals">>({
  kind: "CASH_BALANCE",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  personOnly: true,
  waitingRows: (env, take) => env.ctx.db.query("cashSaleBalanceApprovals")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("cashSaleBalanceApprovals")
    .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
    .order("desc").take(take),
  entry: async (env, row) => {
    const app = row.status === "PENDING" ? await env.ctx.db.get(row.applicationId) : null;
    const own = row.requestedBy === env.userId || (app?.orgId === env.orgId && app.salespersonId === env.userId);
    return {
      id: row._id,
      askedAt: row.requestedAt,
      askedBy: row.requestedBy,
      // The owner may approve his own (recorded as such); anyone else is refused.
      waitsForOther: own && !env.isOwner,
      decidedAt: row.decidedAt,
      decidedBy: row.decidedBy,
      refused: row.status === "REJECTED",
      details: async () => {
        const vehicle = await env.vehicle(row.vehicleId);
        return {
          amount: fromMinorUnits(row.balanceMinor, row.currency),
          invoiceAmount: fromMinorUnits(row.invoiceMinor, row.currency),
          paidAmount: fromMinorUnits(row.appliedMinor, row.currency),
          currency: row.currency,
          promisedDate: row.promisedDate,
          reason: row.reason,
          applicationId: row.applicationId,
          customerId: row.customerId,
          customerName: await env.customerName(row.customerId),
          vehicleId: vehicle?._id,
          vehicleLabel: vehicleTitle(vehicle),
          approvalBlocked: row.status === "PENDING" && isCashBalanceApprovalDisabled() ? true : undefined,
        };
      },
    };
  },
});

/** Approved applications looked at for a pending "no costs" declaration. There is no index on the declaration. */
export const NO_COST_SCAN = 100;

function noCostEntry(app: Doc<"financeApplications">): ApprovalEntry {
  const declaration = app.cashNoCostCloseout!;
  return {
    id: app._id,
    askedAt: declaration.declaredAt,
    askedBy: declaration.declaredBy,
    decidedAt: declaration.confirmation?.at,
    decidedBy: declaration.confirmation?.by,
    refused: false,
    // The live queue shows the deal number and nothing else.
    details: async () => ({ subject: formatDealNumber(app.dealNumber) ?? `#${String(app._id).slice(-4)}`, applicationId: app._id }),
  };
}

async function waitingNoCost(env: ApprovalEnv, app: Doc<"financeApplications">): Promise<ApprovalEntry | null> {
  const declaration = currentNoCostDeclaration(app);
  if (!declaration || declaration.confirmation) return null;
  // The same judgement the confirm screen uses. `canCreate` makes the person's own declaration answer too.
  const action = await noCostAction(env.ctx, app, { userId: env.userId, canCreate: true, canApprove: true });
  if (!action) return null;
  const ownCashAsOwner = app.salespersonId === env.userId && env.isOwner && (await dealModeOf(env.ctx, app)) === "CASH";
  return { ...noCostEntry(app), waitsForOther: !("confirmVersion" in action) && !ownCashAsOwner };
}

const noCosts: ApprovalKindSpec = {
  kind: "NO_COSTS",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  personOnly: true,
  waiting: async (env, take) => {
    const apps = await env.ctx.db.query("financeApplications")
      .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "APPROVED"))
      .order("desc").take(NO_COST_SCAN + 1);
    const found = (await Promise.all(apps.slice(0, NO_COST_SCAN).map((app) => waitingNoCost(env, app))))
      .filter((entry): entry is ApprovalEntry => entry !== null)
      .sort((a, b) => a.askedAt - b.askedAt);
    return { entries: found.slice(0, take), more: found.length > take || apps.length > NO_COST_SCAN };
  },
  decided: async (env, before, take) => (await env.ctx.db.query("financeApplications")
    .withIndex("by_org_noCostConfirmedAt", (q) =>
      q.eq("orgId", env.orgId).gt("cashNoCostCloseout.confirmation.at", 0).lt("cashNoCostCloseout.confirmation.at", before))
    .order("desc").take(take)).map(noCostEntry),
};

export const SHOWROOM_KINDS: ApprovalKindSpec[] = [profit, deposit, vehicleEdit, vehicleStatus, cashBalance, noCosts];
