import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { requireOwnedRow } from "./tenancy";
import { getOrgCurrency } from "./orgCurrency";

export function assertFiniteNumber(val: unknown, name: string): void {
  if (val !== undefined && (typeof val !== "number" || !Number.isFinite(val))) {
    throw new ConvexError(`${name} must be a finite number.`);
  }
}

export async function validateQuoteInputs(ctx: MutationCtx, args: {
  orgId: Id<"organizations">; customerId: Id<"customers">; mode?: string;
  vehiclePrice: number; desiredProfit?: number; downPayment: number; termMonths: number;
  totalFinancedAmount?: number; monthlyInstallment?: number; profitRateApplied?: number; totalProfit?: number;
  manualProfitRate?: number; manualInsuranceRate?: number; manualAdminFees?: number; manualCommission?: number;
}) {
  // Finite checks on all numeric inputs and caller-supplied outputs
  assertFiniteNumber(args.vehiclePrice, "Vehicle price");
  assertFiniteNumber(args.desiredProfit, "Desired profit");
  assertFiniteNumber(args.downPayment, "Down payment");
  assertFiniteNumber(args.termMonths, "Term months");
  assertFiniteNumber(args.totalFinancedAmount, "Total financed amount");
  assertFiniteNumber(args.monthlyInstallment, "Monthly installment");
  assertFiniteNumber(args.profitRateApplied, "Profit rate applied");
  assertFiniteNumber(args.totalProfit, "Total profit");
  assertFiniteNumber(args.manualProfitRate, "Manual profit rate");
  assertFiniteNumber(args.manualInsuranceRate, "Manual insurance rate");
  assertFiniteNumber(args.manualAdminFees, "Manual admin fees");
  assertFiniteNumber(args.manualCommission, "Manual commission");

  if (args.downPayment < 0) {
    throw new ConvexError("Down payment cannot be negative.");
  }
  if (args.termMonths < 0) {
    throw new ConvexError("Term months cannot be negative.");
  }
  if (
    (args.mode === "CONFIGURED_FINANCE_COMPANY" || args.mode === "MANUAL_FINANCE_COMPANY") &&
    (!Number.isInteger(args.termMonths) || args.termMonths <= 0)
  ) {
    throw new ConvexError("Term months must be a positive integer.");
  }
  if (!Number.isInteger(args.termMonths)) {
    throw new ConvexError("Term months must be a non-negative integer.");
  }

  await requireOwnedRow(ctx, args.orgId, "customers", args.customerId, "Customer not found in this organization.");
  return await getOrgCurrency(ctx, args.orgId);
}
