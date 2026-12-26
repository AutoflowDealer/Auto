import { ConvexError } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { requireOwnedRow } from "../tenancy";
import { planTotal, type Allocations } from "./advancePlan";
import { openingAdvanceBasis } from "../openingAdvanceBasis";

// Employee advance balances, issuance-posted guards and payroll recovery.

/** Blocks recovery until the advance's issuance debit is actually on the books. */
export async function assertAdvanceIssuancePosted(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  advanceId: Id<"employeeAdvances">
): Promise<void> {
  const event = await ctx.db.query("accountingEvents").withIndex("by_org_idempotency",
    q => q.eq("orgId", orgId).eq("idempotencyKey", `employee_advance_paid_${advanceId}`)).unique();
  if (event?.status !== "POSTED" || event.sourceId !== advanceId || event.eventType !== "EMPLOYEE_ADVANCE_PAID") {
    throw new ConvexError(
      "This advance's issuance hasn't posted to the ledger yet (its accounting period may be closed). Open the period so the issuance posts, then record the repayment."
    );
  }
}

async function assertRecoverableAdvanceBasis(
  ctx: MutationCtx,
  request: Readonly<{
    orgId: Id<"organizations">;
    advanceId: Id<"employeeAdvances">;
    ordinaryIssuanceRequired: boolean;
    effectiveDate: number;
    plannedDate: number;
  }>,
): Promise<void> {
  const { orgId, advanceId, ordinaryIssuanceRequired, effectiveDate } = request;
  const basis = await openingAdvanceBasis(ctx, orgId, advanceId);
  if (basis.kind === "INVALID") throw new ConvexError(basis.reason);
  if (basis.kind === "OPENING" && (!(effectiveDate >= basis.basisDate) || request.plannedDate < Math.floor(basis.basisDate / 86400000) * 86400000)) {
    throw new ConvexError("Payroll cannot recover an advance before its posted opening date. Nothing has changed.");
  }
  if (basis.kind === "ORDINARY" && ordinaryIssuanceRequired) await assertAdvanceIssuancePosted(ctx, orgId, advanceId);
}

/** Check only the exact approved debts, before the first payslip is paid. */
export async function assertAdvanceIssuancesPosted(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  items: { userId: Id<"users">; currency: string; advanceAllocations?: Allocations }[],
  ordinaryIssuanceRequired: boolean,
  effectiveDate: number,
) {
  const seen = new Set<string>();
  for (const item of items) {
    if (!item.advanceAllocations?.length) continue;
    const member = await ctx.db.query("memberships").withIndex("by_org_user",
      q => q.eq("orgId", orgId).eq("userId", item.userId)).unique();
    if (!member || member.offboardingStatus) throw new ConvexError("Restore the employee's eligibility before settling this payroll deduction.");
    for (const row of item.advanceAllocations) {
      if (seen.has(row.advanceId)) throw new ConvexError("Duplicate advance on payroll.");
      seen.add(row.advanceId);
      const a = await requireOwnedRow(ctx, orgId, "employeeAdvances", row.advanceId);
      await assertRecoverableAdvanceBasis(ctx, {
        orgId, advanceId: row.advanceId, ordinaryIssuanceRequired, effectiveDate, plannedDate: row.date,
      });
      if (a.isDeleted || a.userId !== item.userId || a.currency !== item.currency ||
          !(a.date <= effectiveDate) || !(row.date <= effectiveDate)) {
        throw new ConvexError("Wait for the scheduled repayment date or change the plan.");
      }
    }
  }
}

/** Consume only an exact match. The payment hook posts the single GL credit. */
export async function recoverItemAdvances(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
  currency: string,
  rows: Allocations,
  itemId: Id<"payrollItems">,
  actorId: Id<"users">,
  now: number,
): Promise<number> {
  const total = planTotal(rows);
  for (const row of rows) {
    const adv = await requireOwnedRow(ctx, orgId, "employeeAdvances", row.advanceId);
    const plan = adv.repaymentPlan ?? [];
    const remaining = plan.filter(i => i.date !== row.date || i.amountMinor !== row.amountMinor);
    const newRecovered = adv.recoveredMinor + row.amountMinor;
    if (adv.userId !== userId || adv.currency !== currency || adv.isDeleted || adv.status !== "OUTSTANDING" ||
        row.date > now || remaining.length !== plan.length - 1 || newRecovered > adv.amountMinor) {
      throw new ConvexError("Review the changed advance before paying.");
    }
    await ctx.db.patch(adv._id, {
      recoveredMinor: newRecovered, repaymentPlan: remaining, planRevision: (adv.planRevision ?? 0) + 1,
      status: newRecovered === adv.amountMinor ? "RECOVERED" : "OUTSTANDING", updatedAt: now,
    });
    await ctx.db.insert("employeeAdvanceRecoveries", {
      orgId, advanceId: adv._id, userId, amountMinor: row.amountMinor, currency,
      source: "PAYROLL", payrollItemId: itemId, plannedDate: row.date, recoveredAt: now, recoveredBy: actorId,
    });
  }
  return total;
}
