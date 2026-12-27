import { ConvexError } from "convex/values";
import type { PaginationOptions } from "convex/server";
import type { QueryCtx } from "../../_generated/server";
import type { Id } from "../../_generated/dataModel";
import { requireOwnedRow, requireTenantAuth } from "../tenancy";
import { PERMISSIONS, isSystemOwnerRole } from "../permissions";
import { fromMinorUnits } from "../money";
import { runReview } from "./approvalPreview";

type Org = { orgId: Id<"organizations"> };

export async function compensationRows(ctx: QueryCtx, args: Org) {
  await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_PAYROLL]);
  const rows = await ctx.db
    .query("employeeCompensation")
    .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
    .filter((q) => q.eq(q.field("active"), true))
    .collect();
  const result = await Promise.all(
    rows.map(async (r) => {
      const member = await ctx.db.query("memberships").withIndex("by_org_user",
        q => q.eq("orgId", args.orgId).eq("userId", r.userId)).first();
      if (!member || member.offboardingStatus) return null;
      const u = await ctx.db.get(r.userId);
      return {
        ...r,
        monthlySalary: fromMinorUnits(r.monthlySalaryMinor, r.currency),
        userName: u?.name ?? u?.email ?? "Unknown",
      };
    })
  );
  return result.filter(r => r !== null);
}

export async function advanceRows(ctx: QueryCtx, args: Org & { onlyOutstanding?: boolean }) {
  const auth = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_PAYROLL]);
  const rows = await ctx.db
    .query("employeeAdvances")
    .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
    .filter((q) => q.neq(q.field("isDeleted"), true))
    .collect();
  const memberships = await ctx.db.query("memberships").withIndex("by_org", q => q.eq("orgId", args.orgId)).collect();
  const members = new Map(memberships.map(m => [m.userId, m]));
  const names = new Map(await Promise.all([...new Set(rows.map(r => r.userId))].map(async userId => {
    const user = members.has(userId) ? await ctx.db.get(userId) : null;
    return [userId, user?.name ?? user?.email ?? "Unknown"] as const;
  })));
  const filtered = args.onlyOutstanding ? rows.filter((r) => r.status === "OUTSTANDING") : rows;
  for (const r of filtered) {
    if (r.bankAccountId) await requireOwnedRow(ctx, args.orgId, "bankAccounts", r.bankAccountId);
    if (r.openingBalanceDraftId) await requireOwnedRow(ctx, args.orgId, "openingBalanceDrafts", r.openingBalanceDraftId);
    if (r.prepaidReclassificationId) await requireOwnedRow(ctx, args.orgId, "openingPrepaidReclassifications", r.prepaidReclassificationId);
  }
  return filtered.map(r => {
      const membership = members.get(r.userId);
      return {
        ...r,
        eligibleEmployee: Boolean(membership && !membership.offboardingStatus),
        selfRestricted: auth.user._id === r.userId && !isSystemOwnerRole(auth.role),
        installments: (r.repaymentPlan ?? []).map(i => ({ date: i.date, amount: fromMinorUnits(i.amountMinor, r.currency) })),
        amount: fromMinorUnits(r.amountMinor, r.currency),
        recovered: fromMinorUnits(r.recoveredMinor, r.currency),
        outstanding: fromMinorUnits(r.amountMinor - r.recoveredMinor, r.currency),
        userName: names.get(r.userId) ?? "Unknown",
      };
  });
}

export async function repaymentPage(ctx: QueryCtx, args: Org & { advanceId: Id<"employeeAdvances">; paginationOpts: PaginationOptions }) {
  await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_PAYROLL]);
  const a = await requireOwnedRow(ctx, args.orgId, "employeeAdvances", args.advanceId);
  if (a.isDeleted) throw new ConvexError("Advance unavailable.");
  const history = await ctx.db.query("employeeAdvanceRecoveries")
    .withIndex("by_advance_date", q => q.eq("advanceId", a._id)).order("desc")
    .paginate(args.paginationOpts);
  if (history.page.some(h => h.orgId !== a.orgId || h.userId !== a.userId || h.currency !== a.currency)) {
    throw new ConvexError("The repayment history could not be verified.");
  }
  return { ...history, page: history.page.map(h => ({
    id: h._id, amount: fromMinorUnits(h.amountMinor, h.currency), source: h.source,
    date: h.recoveredAt, plannedDate: h.plannedDate, method: h.method,
  })) };
}

export async function payslipRows(ctx: QueryCtx, args: Org & { runId: Id<"payrollRuns"> }) {
  await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_PAYROLL]);
  const run = await requireOwnedRow(ctx, args.orgId, "payrollRuns", args.runId, "Payroll run not found.");
  const items = await runReview(ctx, run);
  const reviewNet = fromMinorUnits(items.reduce((sum, i) => sum + i.netMinor, 0), run.currency);
  const reviewGross = fromMinorUnits(items.reduce((sum, i) => sum + i.grossMinor, 0), run.currency);
  return await Promise.all(
    items.map(async (i) => {
      const member = await ctx.db.query("memberships").withIndex("by_org_user",
        q => q.eq("orgId", args.orgId).eq("userId", i.userId)).first();
      const u = member ? await ctx.db.get(i.userId) : null;
      return {
        ...i,
        reviewNet, reviewGross,
        deductions: (i.advanceAllocations ?? []).map(row => ({
          advanceId: row.advanceId, date: row.date, amount: fromMinorUnits(row.amountMinor, i.currency),
        })),
        userName: u?.name ?? u?.email ?? "Unknown",
        baseSalary: fromMinorUnits(i.baseSalaryMinor, i.currency),
        commission: fromMinorUnits(i.commissionMinor + (i.openingCommissionMinor ?? 0), i.currency),
        openingCommission: fromMinorUnits(i.openingCommissionMinor ?? 0, i.currency),
        advanceDeduction: fromMinorUnits(i.advanceDeductionMinor, i.currency),
        gross: fromMinorUnits(i.grossMinor, i.currency),
        net: fromMinorUnits(i.netMinor, i.currency),
      };
    })
  );
}

export async function runRows(ctx: QueryCtx, args: Org) {
  await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_PAYROLL]);
  const runs = await ctx.db
    .query("payrollRuns")
    .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
    .order("desc")
    .collect();
  for (const r of runs) {
    if (r.paidBankAccountId) await requireOwnedRow(ctx, args.orgId, "bankAccounts", r.paidBankAccountId);
  }
  return runs.map(r => ({
    ...r,
    totalGross: fromMinorUnits(r.totalGrossMinor, r.currency),
    totalNet: fromMinorUnits(r.totalNetMinor, r.currency),
  }));
}
