import { ConvexError } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { requireTenantAuth, requireOwnedRow } from "../tenancy";
import { PERMISSIONS } from "../permissions";
import { toMinorUnits } from "../money";
import { approvalPreview } from "./approvalPreview";
import {
  commissionAccountingDate,
  hookCommissionAccrued,
  hookPayrollAccrued,
} from "../../accounting/workflowHooks";
import { assertNotSelfBeneficiary } from "./selfBeneficiary";

export async function approveRunHandler(
  ctx: MutationCtx,
  args: { orgId: Id<"organizations">; runId: Id<"payrollRuns">; reviewed?: string[] }
) {
  try {
    const authCtx = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.MANAGE_PAYROLL]);
    const { user } = authCtx;
    const run = await requireOwnedRow(ctx, args.orgId, "payrollRuns", args.runId, "Payroll run not found.");
    // A DRAFT is approved for the first time; a NEEDS_REAPPROVAL run (payment
    // found its payable drifted from the approved figures) is re-approved.
    const isReapproval = run.status === "NEEDS_REAPPROVAL";
    if (run.status !== "DRAFT" && !isReapproval) {
      throw new ConvexError("Only a draft or re-approval-pending payroll run can be approved.");
    }

    const now = Date.now();
    // Recognize the accrual in the period worked, not the approval month.
    const accrualDate = run.accountingDate ?? now;
    const items = await ctx.db
      .query("payrollItems")
      .withIndex("by_run", (q) => q.eq("runId", args.runId))
      .collect();

    // Separation of duties: a non-owner cannot approve a run that pays them.
    for (const item of items) assertNotSelfBeneficiary(authCtx, item.userId, "approve a payroll run that pays you");

    const { rows, skippedCommissionSaleIds } = await approvalPreview(ctx, run, items);
    if (rows.some(r => !r.eligible)) {
      if (isReapproval) throw new ConvexError("Clear the inactive employee's plan and review their accrued pay.");
      throw new ConvexError("An employee on this draft is no longer an active member. Cancel this draft and create a fresh run for the period.");
    }
    if (rows.some(r => r.figures.netMinor < 0)) throw new ConvexError("Reduce or defer installments exceeding gross pay.");
    // Retain the legacy live salary and commission refresh only for runs without deductions.
    const reviewed = args.reviewed;
    const matches = reviewed
      ? reviewed.length === rows.length && rows.every((r, i) => r.reviewKey === reviewed[i])
      : !isReapproval && run.approvalRevision === undefined && rows.every(r => r.figures.advanceDeductionMinor === 0 && r.item.advanceDeductionMinor === 0);
    if (!matches) throw new ConvexError("Payroll changed. Review the current payslips before approving.");

    let approvedGross = 0;
    let approvedNet = 0;
    for (const { item, figures, sales } of rows) {
      const { baseSalaryMinor, grossMinor, netMinor } = figures;
      if (baseSalaryMinor > 0) {
        await hookPayrollAccrued(ctx, {
          orgId: args.orgId,
          itemId: item._id,
          runId: args.runId,
          userId: item.userId,
          amountMinor: baseSalaryMinor,
          currency: item.currency,
          actorId: user._id,
          occurredAt: accrualDate,
        });
      }
      for (const sale of sales) {
        const saleId = sale._id;
        await hookCommissionAccrued(ctx, {
          orgId: args.orgId,
          saleId,
          salespersonId: sale.salespersonId,
          amountMinor: toMinorUnits(sale.commissionAmount, item.currency),
          currency: item.currency,
          actorId: user._id,
          occurredAt: await commissionAccountingDate(ctx, args.orgId, saleId, sale.saleDate),
        });
      }
      await ctx.db.patch(item._id, {
        ...figures, approvedGrossMinor: grossMinor, approvedNetMinor: netMinor,
      });
      approvedGross += grossMinor;
      approvedNet += netMinor;
    }

    // Reject a meaningless zero-value FIRST approval — nothing to pay, so the
    // user should cancel and rebuild (a DRAFT is still cancellable, so this is
    // not a dead end). A re-approval is allowed to settle to zero (its accruals
    // already posted and it can no longer be cancelled), and payment safely
    // skips the all-zero journal.
    if (!isReapproval && approvedGross <= 0) {
      // "Cancel and rebuild" is only honest advice when rebuilding could
      // produce a different draft. If the run came to zero because every
      // commission in it was skipped, the sweep will select those same sales
      // again and the next draft is identical — so the instruction has to name
      // the actual blocker instead of sending the user round a closed loop.
      throw new ConvexError(
        skippedCommissionSaleIds.length > 0
          ? `Nothing to approve: the only pay in this run is ${skippedCommissionSaleIds.length} commission(s) whose accounting period is closed or locked, so they cannot be recognized. Reopen that period (a locked one needs the break-glass process) — rebuilding this run will produce the same draft.`
          : "Nothing to approve: no payslip has a positive gross. Cancel this draft and create a fresh run."
      );
    }

    await ctx.db.patch(args.runId, {
      status: "APPROVED",
      approvedBy: user._id,
      approvedAt: now,
      approvalRevision: reviewed ? (run.approvalRevision ?? 0) + 1 : undefined,
      // Freeze the re-derived totals: approved == accrued == item snapshots.
      totalGrossMinor: approvedGross,
      totalNetMinor: approvedNet,
      approvedGrossMinor: approvedGross,
      approvedNetMinor: approvedNet,
      reapprovalReason: undefined,
      updatedAt: now,
    });

    // The caller is told what was left out, so a run that approves for less
    // than the draft displayed does not do so silently.
    return { skippedCommissionSaleIds };
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    console.error("payroll.approveRun failed", error);
    throw new ConvexError("An unexpected error occurred. Please try again later.");
  }
}
