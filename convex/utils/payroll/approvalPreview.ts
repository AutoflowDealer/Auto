import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { toMinorUnits } from "../money";
import { isCommissionOwed } from "../commission";
import { commissionOnHold } from "./payrollRunSources";
import { createOpeningSettlementReader } from "../openingSettlementBasis";
import { openingCommissionsForItem } from "../openingCommissionBasis";
import { commissionAccrualStrandedReason } from "../../accounting/workflowHooks";
import { isDealLineOwed, resolveSalariesForPeriod } from "./payrollRunSources";
import { allocationKey, allocationsForMonth, planTotal } from "./advancePlan";

export const editable = (run: Doc<"payrollRuns">) =>
  run.status === "DRAFT" || run.status === "NEEDS_REAPPROVAL";

/** One read-only projection used both for the dealer's review and inside approval. */
export async function approvalPreview(
  ctx: QueryCtx, run: Doc<"payrollRuns">, items: Doc<"payrollItems">[],
) {
  const orgId = run.orgId;
  const isReapproval = run.status === "NEEDS_REAPPROVAL";
  const members = await ctx.db.query("memberships").withIndex("by_org", q => q.eq("orgId", orgId)).collect();
  const active = new Set(members.filter(m => !m.offboardingStatus).map(m => m.userId));
  const salaries = await resolveSalariesForPeriod(ctx, orgId, run.accountingDate ?? Date.now(), run.currency, active);
  const reader = createOpeningSettlementReader(ctx, orgId);
  const skippedCommissionSaleIds: Id<"sales">[] = [];
  const rows = [];
  for (const item of items) {
    if (item.orgId !== orgId || item.runId !== run._id || item.currency !== run.currency) {
      throw new ConvexError("Payroll item is unavailable in this organization.");
    }
    const opening = await openingCommissionsForItem(ctx, item, reader);
    const baseSalaryMinor = isReapproval ? item.baseSalaryMinor : salaries.get(item.userId) ?? 0;
    const sales: (Doc<"sales"> & { commissionAmount: number })[] = [];
    let commissionMinor = 0;
    for (const saleId of item.commissionSaleIds) {
      const sale = await ctx.db.get(saleId);
      if (!sale || !isCommissionOwed(sale)) continue;
      if (sale.orgId !== orgId || sale.salespersonId !== item.userId) throw new ConvexError("Review the commission employee.");
      if (await commissionOnHold(ctx, sale)) continue;
      // A backlog sale in a closed period cannot accrue. Leave it owed for later.
      if (await commissionAccrualStrandedReason(ctx, orgId, saleId, sale.saleDate) !== null) {
        skippedCommissionSaleIds.push(saleId);
        continue;
      }
      sales.push(sale);
      commissionMinor += toMinorUnits(sale.commissionAmount, item.currency);
    }
    const commissionLineIds: Id<"dealCommissionLines">[] = [];
    for (const lineId of item.commissionLineIds ?? []) {
      const line = await ctx.db.get(lineId);
      if (!line || line.employeeId !== item.userId || !(await isDealLineOwed(ctx, orgId, line, item.currency))) continue;
      commissionMinor += line.amountMinor;
      commissionLineIds.push(lineId);
    }
    const grossMinor = baseSalaryMinor + commissionMinor + opening.minor;
    const advanceAllocations = await allocationsForMonth(ctx, orgId, item.userId, item.currency, run);
    const advanceDeductionMinor = planTotal(advanceAllocations);
    const netMinor = grossMinor - advanceDeductionMinor;
    const figures = {
      baseSalaryMinor, commissionMinor, commissionSaleIds: sales.map(s => s._id), commissionLineIds,
      ...(item.openingCommissionLiabilityIds !== undefined ? {
        openingCommissionMinor: opening.minor, openingCommissionLiabilityIds: opening.settlements.map(row => row.liabilityId),
      } : {}),
      advanceDeductionMinor, advanceAllocations, grossMinor, netMinor,
    };
    // Once wages are accrued, removing the former employee's schedule can
    // release that same liability. Never add wages or collect a new installment.
    const inactive = !active.has(item.userId);
    const eligible = !inactive || (isReapproval && advanceDeductionMinor === 0 &&
      item.approvedGrossMinor !== undefined && grossMinor <= item.approvedGrossMinor);
    const reviewKey = JSON.stringify([item._id, run.status, run.approvalRevision, inactive, baseSalaryMinor, commissionMinor, opening.minor,
      figures.commissionSaleIds, commissionLineIds, figures.openingCommissionLiabilityIds, allocationKey(advanceAllocations)]);
    rows.push({ item, figures, sales, reviewKey, eligible, inactive });
  }
  return { rows, skippedCommissionSaleIds };
}

export async function runReview(ctx: QueryCtx, run: Doc<"payrollRuns">) {
  const items = await ctx.db.query("payrollItems").withIndex("by_run", q => q.eq("runId", run._id)).collect();
  if (items.some(i => i.orgId !== run.orgId)) throw new ConvexError("Payroll item is unavailable.");
  if (!editable(run)) {
    for (const item of items) {
      for (const id of item.commissionSaleIds) {
        const sale = await ctx.db.get(id);
        if (!sale || sale.orgId !== run.orgId || sale.salespersonId !== item.userId) throw new ConvexError("The payslip's sale could not be verified.");
      }
      for (const id of item.commissionLineIds ?? []) {
        const line = await ctx.db.get(id);
        if (!line || line.orgId !== run.orgId || line.employeeId !== item.userId) throw new ConvexError("The payslip's commission could not be verified.");
      }
      for (const id of item.openingCommissionLiabilityIds ?? []) {
        const liability = await ctx.db.get(id);
        if (!liability || liability.orgId !== run.orgId || liability.userId !== item.userId) throw new ConvexError("The payslip's opening liability could not be verified.");
      }
      for (const allocation of item.advanceAllocations ?? []) {
        const source = await ctx.db.get(allocation.advanceId);
        if (!source || source.orgId !== run.orgId || source.userId !== item.userId || source.currency !== item.currency) {
          throw new ConvexError("The payslip's advance details could not be verified.");
        }
      }
    }
    return items.map(item => ({ ...item, reviewKey: "", reviewBlocked: false, inactive: false }));
  }
  const { rows } = await approvalPreview(ctx, run, items);
  return rows.map(({ item, figures, reviewKey, eligible, inactive }) => ({
    ...item, ...figures, reviewKey, inactive, reviewBlocked: !eligible || figures.netMinor < 0,
  }));
}
