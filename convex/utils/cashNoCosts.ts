/**
 * The rules of a cash deal's no-cost closeout that its mutations (cashDealCloseout.ts) and the approvals feed
 * share, so the feed never offers what `confirmNoCosts` would refuse.
 */
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { cashCloseoutApplies, dealModeOf, dealSettlesDirect } from "./financedSaleRecognition";
import { isDealerBorneFee } from "./feeSummary";
import { loadActiveFees, loadCustodyRecords } from "./settlementDeductions";

export async function isOpenCashDeal(ctx: MutationCtx | QueryCtx, app: Doc<"financeApplications">) {
  if (app.status !== "APPROVED") return false;
  const [settlesDirect, mode] = await Promise.all([dealSettlesDirect(ctx, app), dealModeOf(ctx, app)]);
  return cashCloseoutApplies(app, { settlesDirect, mode });
}

/** The deal's eligibility for a no-cost closeout. */
export async function requireNoCosts(ctx: MutationCtx | QueryCtx, app: Doc<"financeApplications">) {
  if (!(await isOpenCashDeal(ctx, app))) {
    throw new ConvexError("No-cost declarations are only available for eligible cash deals.");
  }
  const fees = await loadActiveFees(ctx, app._id);
  if (fees.some(isDealerBorneFee)) {
    throw new ConvexError("This deal has recorded cost lines. Review the itemized costs before finalizing.");
  }
  const custody = await loadCustodyRecords(ctx, app._id, "checking no-cost closeout");
  if (custody.some((row) => row.orgId !== app.orgId)) {
    throw new ConvexError("This deal's custody records could not be verified.");
  }
  return custody;
}

/** Owner ruling c26609: the system OWNER may confirm his own no-cost closeout on a CASH deal, never impersonated. */
export async function confirmationStanding(
  ctx: MutationCtx | QueryCtx,
  app: Doc<"financeApplications">,
  actor: { userId: Id<"users">; isSystemOwner: boolean; impersonated: boolean },
) {
  const own = actor.userId === app.salespersonId;
  const ownerSelf = own && !actor.impersonated && actor.isSystemOwner && (await dealModeOf(ctx, app)) === "CASH";
  return { own, ownerSelf };
}

export function isCustodian(
  app: Doc<"financeApplications">,
  custody: ReadonlyArray<Doc<"financeDealCustody">>,
  userId: Id<"users">,
) {
  return app.plannedCustody?.userId === userId || custody.some((record) => record.userId === userId);
}

export function currentNoCostDeclaration(app: Doc<"financeApplications">) {
  const declaration = app.cashNoCostCloseout;
  return declaration && !declaration.invalidated && declaration.declaredBy === app.salespersonId
    ? declaration : null;
}
