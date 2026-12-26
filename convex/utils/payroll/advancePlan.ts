import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { fromMinorUnits, toMinorUnits } from "../money";
import { requireOwnedRow, requireTenantAuth } from "../tenancy";
import { PERMISSIONS } from "../permissions";
import { assertNotSelfBeneficiary } from "./selfBeneficiary";
import { assertSameCurrency } from "../payrollRunGuards";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { requireAdvanceSource, requireRepaymentSources } from "../payrollSourceLedger";
import { openingAdvanceBasis } from "../openingAdvanceBasis";

type Advance = Doc<"employeeAdvances">;
type Schedule = NonNullable<Advance["repaymentPlan"]>;
type Period = Pick<Doc<"payrollRuns">, "periodYear" | "periodMonth">;
export type Allocations = NonNullable<Doc<"payrollItems">["advanceAllocations"]>;
type PlanRequest = {
  orgId: Id<"organizations">;
  advanceId: Id<"employeeAdvances">;
  expectedRevision: number;
  expectedRecoveredMinor: number;
  installments: { date: number; amount: number }[];
};

const DAY = 86_400_000;
const utcDay = (time: number) => Math.floor(time / DAY) * DAY;

export function planTotal(rows: readonly { amountMinor: number }[]): number {
  let total = 0;
  for (const row of rows) {
    total += row.amountMinor;
    if (!(row.amountMinor > 0) || !Number.isSafeInteger(row.amountMinor) || !Number.isSafeInteger(total)) {
      throw new ConvexError("Check the advance installment amounts.");
    }
  }
  return total;
}

function validatePlan(rows: PlanRequest["installments"], advance: Advance): Schedule {
  if (rows.length > 120) throw new ConvexError("Choose up to 120 payroll months.");
  const months = new Set<number>();
  const plan = rows.map(({ date, amount }) => {
    if (!Number.isSafeInteger(date) || utcDay(date) !== date || !(date >= utcDay(advance.date)) ||
        date < Date.UTC(2000, 0, 1) || date >= Date.UTC(2201, 0, 1)) {
      throw new ConvexError("Use a valid payroll date on or after the advance.");
    }
    const day = new Date(date);
    const month = day.getUTCFullYear() * 12 + day.getUTCMonth();
    if (months.has(month)) throw new ConvexError("Use one installment per payroll month.");
    months.add(month);
    if (!(amount > 0) || !Number.isFinite(amount) || amount > fromMinorUnits(advance.amountMinor, advance.currency)) {
      throw new ConvexError("Check the advance installment amount.");
    }
    const amountMinor = toMinorUnits(amount, advance.currency);
    if (fromMinorUnits(amountMinor, advance.currency) !== amount) {
      throw new ConvexError("Use the currency's exact precision.");
    }
    return { date, amountMinor };
  }).sort((a, b) => a.date - b.date);
  if (!(planTotal(plan) <= advance.amountMinor - advance.recoveredMinor)) {
    throw new ConvexError("The plan exceeds the balance of this advance.");
  }
  return plan;
}

export async function saveAdvancePlan(ctx: MutationCtx, args: PlanRequest) {
  try {
    const auth = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.MANAGE_PAYROLL]);
    const advance = await requireOwnedRow(ctx, args.orgId, "employeeAdvances", args.advanceId);
    assertNotSelfBeneficiary(auth, advance.userId, "change your own advance plan");
    if (advance.isDeleted || advance.status !== "OUTSTANDING") {
      throw new ConvexError("This advance is no longer outstanding.");
    }
    const revision = advance.planRevision ?? 0;
    if (revision !== args.expectedRevision || advance.recoveredMinor !== args.expectedRecoveredMinor) {
      throw new ConvexError("This advance changed. Review the current plan and try again.");
    }
    const plan = validatePlan(args.installments, advance);
    if (plan.length) {
      assertSameCurrency(advance.currency, await getOrgCurrency(ctx, args.orgId), "the advance");
      const membership = await ctx.db.query("memberships").withIndex("by_org_user",
        q => q.eq("orgId", args.orgId).eq("userId", advance.userId)).unique();
      if (!membership || membership.offboardingStatus) throw new ConvexError("Choose an active payroll employee.");
      const basis = await openingAdvanceBasis(ctx, args.orgId, advance._id);
      if (basis.kind === "INVALID" || (basis.kind === "OPENING" && plan[0].date < utcDay(basis.basisDate))) {
        throw new ConvexError("Check the opening date and balance before scheduling deductions.");
      }
      if (basis.kind === "ORDINARY") await requireAdvanceSource(ctx, args.orgId, advance._id, true);
      await requireRepaymentSources(ctx, advance);
      for (const row of plan) {
        const date = new Date(row.date);
        const run = await ctx.db.query("payrollRuns").withIndex("by_org_period", q => q.eq("orgId", args.orgId)
          .eq("periodYear", date.getUTCFullYear()).eq("periodMonth", date.getUTCMonth() + 1))
          .filter(q => q.neq(q.field("status"), "CANCELLED")).first();
        if (run?.status === "PAID") throw new ConvexError("That payroll month is already paid. Choose an unpaid month.");
        if (run) {
          const item = await ctx.db.query("payrollItems").withIndex("by_org_user_run", q =>
            q.eq("orgId", args.orgId).eq("userId", advance.userId).eq("runId", run._id)).first();
          if (!item) throw new ConvexError("The employee has no payslip for that month. Choose a different month.");
        }
      }
    }
    const now = Date.now();
    await ctx.db.patch(advance._id, {
      repaymentPlan: plan, planRevision: revision + 1, planChangedBy: auth.user._id, planChangedAt: now, updatedAt: now,
    });
    return revision + 1;
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    console.error("payroll.setAdvancePlan failed", error);
    throw new ConvexError("Unable to save the repayment plan. Please try again.");
  }
}

/** No carry-forward, automatic full payoff or substitution of another debt. */
export async function allocationsForMonth(
  ctx: QueryCtx, orgId: Id<"organizations">, userId: Id<"users">, currency: string, period: Period,
): Promise<Allocations> {
  const rows = await ctx.db.query("employeeAdvances").withIndex("by_org_user_status",
    q => q.eq("orgId", orgId).eq("userId", userId).eq("status","OUTSTANDING")).collect();
  const start = Date.UTC(period.periodYear, period.periodMonth - 1, 1);
  const end = Date.UTC(period.periodYear, period.periodMonth, 1);
  const result: Allocations = [];
  for (const a of rows) {
    if (a.isDeleted) continue;
    const plan = a.repaymentPlan ?? [];
    const due = plan.filter(i => i.date >= start && i.date < end);
    if (!due.length) continue;
    assertSameCurrency(a.currency, currency, "a scheduled advance");
    if (due.length !== 1 || !(due[0].date >= utcDay(a.date)) || due[0].date !== utcDay(due[0].date) ||
        !(planTotal(plan) <= a.amountMinor - a.recoveredMinor)) {
      throw new ConvexError("Review this advance's repayment plan before processing payroll.");
    }
    result.push({ advanceId: a._id, date: due[0].date, amountMinor: due[0].amountMinor });
  }
  return result.sort((a, b) => a.advanceId.localeCompare(b.advanceId));
}

export function allocationKey(rows: Allocations) {
  return rows.map(row => [row.advanceId, row.date, row.amountMinor]);
}

export function sameAllocations(saved: Allocations | undefined, current: Allocations) {
  return JSON.stringify(allocationKey(saved ?? [])) === JSON.stringify(allocationKey(current));
}
