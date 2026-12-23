/**
 * SCRUM-1207 approvals feed: the requests that start at the showroom. Each spec mirrors one live queue and the
 * permission of its approve mutation; see the table in docs/adr/2026-12-23-scrum1207-approval-feed.md.
 */
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { tableKind, vehicleTitle, type ApprovalEntry, type ApprovalEnv, type ApprovalKindSpec } from "./approvalShared";
import { confirmationStanding, currentNoCostDeclaration, isCustodian, requireNoCosts } from "./cashNoCosts";
import { formatDealNumber } from "./dealNumberFormat";
import { fromMinorUnits } from "./money";
import { PERMISSIONS } from "./permissions";
import { isCashBalanceApprovalDisabled } from "./saleDebtContainment";
import { canReadVehicleCost, projectVehicleEditPayloadForRole } from "./vehicleCostVisibility";
import {
  parseVehicleSourceType, requestedVehicleSourceTypeChange, vehicleRequestCost, vehicleUpdateCost,
} from "./vehicleSourceShape";

const profit = tableKind<Doc<"profitApprovalRequests">>({
  kind: "PROFIT",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("profitApprovalRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.salespersonId,
    details: async () => {
      const vehicle = await env.vehicle(row.vehicleId);
      return {
        vehicleId: vehicle?._id,
        vehicleLabel: vehicleTitle(vehicle),
        approvalBlocked: !vehicle || vehicle.isDeleted === true ? true : undefined,
        ...(row.salePriceMinor !== undefined && row.currency
          ? { amount: fromMinorUnits(row.salePriceMinor, row.currency), currency: row.currency }
          : {}),
        ...(canReadVehicleCost(env.role)
          ? { requestedProfit: row.requestedProfit, minimumProfit: row.minimumProfit }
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
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.requestedAt,
    askedBy: row.requestedBy,
    details: async () => {
      const vehicle = await env.vehicle(row.vehicleId);
      return {
        amount: row.amount,
        currency: row.currency,
        reason: row.note,
        ...(await env.customer(row.customerId)),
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
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
    details: async () => {
      const vehicle = row.vehicleId ? await env.vehicle(row.vehicleId) : null;
      const shown = projectVehicleEditPayloadForRole(row.payload, env.role);
      const kept = (["purchasePrice", "sourceCost", "minimumProfit"] as const)
        .some((field) => row.payload[field] !== undefined && shown[field] === undefined);
      // The cost `vehicleEdits.resolve` would record for the ownership this request leads to.
      let cost: ReturnType<typeof vehicleUpdateCost>;
      // Approval refuses an edit that changes who owns the car, whoever answers it.
      let changesOwnership = false;
      if (row.type === "CREATE") {
        cost = vehicleRequestCost(parseVehicleSourceType(row.payload.sourceType) === "SOURCED", row.payload);
      } else if (vehicle) {
        changesOwnership = requestedVehicleSourceTypeChange(vehicle, row.payload) !== null;
        if (!changesOwnership) cost = vehicleUpdateCost(vehicle, row.payload);
      }
      // A block that comes from the cost would tell a role without cost that the two costs differ.
      const seesCost = canReadVehicleCost(env.role);
      return {
        requestType: row.type,
        vehicleId: vehicle?._id,
        vehicleLabel: vehicleTitle(vehicle) ?? vehicleTitle(shown),
        amount: shown.sellingPrice,
        currency: shown.sellingPrice === undefined ? undefined : await env.currency(),
        approvalBlocked: changesOwnership || (seesCost && cost === "REFUSED") ? true : undefined,
        purchaseCost: seesCost && cost !== "REFUSED" ? cost : undefined,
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
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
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
  entry: async (env, row) => {
    // `decideBalanceApproval` needs the application before it takes either answer.
    const app = await env.ctx.db.get(row.applicationId);
    if (app?.orgId !== env.orgId) return null;
    const own = row.requestedBy === env.userId || app.salespersonId === env.userId;
    return {
      id: row._id,
      askedAt: row.requestedAt,
      askedBy: row.requestedBy,
      // The owner may approve his own (recorded as such); anyone else is refused.
      waitsForOther: own && !env.isOwner,
      details: async () => {
        const vehicle = await env.vehicle(row.vehicleId);
        return {
          amount: fromMinorUnits(row.balanceMinor, row.currency),
          invoiceAmount: fromMinorUnits(row.invoiceMinor, row.currency),
          paidAmount: fromMinorUnits(row.appliedMinor, row.currency),
          currency: row.currency,
          promisedDate: row.promisedDate,
          reason: row.reason,
          applicationId: app._id,
          ...(await env.customer(row.customerId)),
          vehicleId: vehicle?._id,
          vehicleLabel: vehicleTitle(vehicle),
          approvalBlocked: isCashBalanceApprovalDisabled() ? true : undefined,
        };
      },
    };
  },
});

/** Declared and unconfirmed closeouts judged in one call, oldest first. */
export const NO_COST_SCAN = 100;

async function noCostEntry(env: ApprovalEnv, app: Doc<"financeApplications">): Promise<ApprovalEntry | null> {
  const declaration = currentNoCostDeclaration(app);
  if (!declaration) return null;
  // What `confirmNoCosts` itself asks. A refusal there means there is nothing to decide.
  let custody;
  try {
    custody = await requireNoCosts(env.ctx, app);
  } catch (error) {
    if (error instanceof ConvexError) return null;
    throw error;
  }
  const { own, ownerSelf } = await confirmationStanding(env.ctx, app, {
    userId: env.userId, isSystemOwner: env.isOwner, impersonated: false,
  });
  const custodian = isCustodian(app, custody, env.userId);
  // As in the live queue, a custodian of someone else's deal is not asked.
  if (custodian && !own) return null;
  return {
    id: app._id,
    askedAt: declaration.declaredAt,
    askedBy: declaration.declaredBy,
    waitsForOther: custodian || (own && !ownerSelf),
    // The live queue shows the deal number and nothing else.
    details: async () => ({
      subject: formatDealNumber(app.dealNumber) ?? `#${String(app._id).slice(-4)}`,
      applicationId: app._id,
      declarationVersion: declaration.version,
    }),
  };
}

const noCosts: ApprovalKindSpec = {
  kind: "NO_COSTS",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  personOnly: true,
  waiting: async (env, take) => {
    const apps = await env.ctx.db.query("financeApplications")
      .withIndex("by_org_status_noCost", (q) => q.eq("orgId", env.orgId).eq("status", "APPROVED")
        .eq("cashNoCostCloseout.confirmation.at", undefined).gt("cashNoCostCloseout.declaredAt", 0))
      .take(NO_COST_SCAN + 1);
    const found = (await Promise.all(apps.slice(0, NO_COST_SCAN).map((app) => noCostEntry(env, app))))
      .filter((entry): entry is ApprovalEntry => entry !== null);
    return { entries: found.slice(0, take), more: found.length > take || apps.length > NO_COST_SCAN };
  },
};

export const SHOWROOM_KINDS: ApprovalKindSpec[] = [profit, deposit, vehicleEdit, vehicleStatus, cashBalance, noCosts];
