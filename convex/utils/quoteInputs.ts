import { ConvexError } from "convex/values";
import { assertMajorAmountRepresentable } from "./money";
import { assertQuotableVehicle } from "./vehicleLiveness";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { requireOwnedRow } from "./tenancy";
import { getOrgCurrency } from "./orgCurrency";

function assertFiniteNumber(val: unknown, name: string): void {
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

export async function readPricedLines(ctx: MutationCtx, args: {
  orgId: Id<"organizations">; mode?: string; vehicleId: Id<"vehicles">; vehiclePrice: number;
  vehicleItems?: { vehicleId: Id<"vehicles">; unitPrice: number }[];
}, orgCurrency: string) {
  const isFinancedQuote =
    args.mode === "CONFIGURED_FINANCE_COMPANY" ||
    args.mode === "MANUAL_FINANCE_COMPANY";
  if (isFinancedQuote && args.vehicleItems && args.vehicleItems.length > 0) {
    throw new ConvexError("Financed quotations support exactly one vehicle.");
  }

  let vehicleId = args.vehicleId;
  let vehiclePrice = args.vehiclePrice;
  // Each vehicle at the price it is quoted at, for the minimum-profit check.
  const pricedLines: { vehicle: Doc<"vehicles">; price: number }[] = [];

  if (args.vehicleItems && args.vehicleItems.length > 0) {
    const seen = new Set<string>();
    for (const item of args.vehicleItems) {
      assertFiniteNumber(item.unitPrice, "Vehicle item unit price");
      if (item.unitPrice <= 0) {
        throw new ConvexError("Each vehicle in the quote must have a positive price.");
      }
      assertMajorAmountRepresentable(item.unitPrice, orgCurrency, "Vehicle line item price");
      if (seen.has(item.vehicleId)) {
        throw new ConvexError("The same vehicle cannot be added twice to a quote.");
      }
      seen.add(item.vehicleId);
      const lineVehicle = await requireOwnedRow(ctx, args.orgId, "vehicles", item.vehicleId, "Vehicle not found in this organization.");
      assertQuotableVehicle(lineVehicle);
      pricedLines.push({ vehicle: lineVehicle, price: item.unitPrice });
    }
    vehicleId = args.vehicleItems[0].vehicleId;
    vehiclePrice = args.vehicleItems.reduce((sum, item) => sum + item.unitPrice, 0);
  } else {
    const vehicle = await requireOwnedRow(ctx, args.orgId, "vehicles", args.vehicleId, "Vehicle not found in this organization.");
    assertQuotableVehicle(vehicle);
    pricedLines.push({ vehicle, price: vehiclePrice });
  }

  assertMajorAmountRepresentable(vehiclePrice, orgCurrency, "Vehicle price");

  if (vehiclePrice <= 0) {
    throw new ConvexError("Vehicle price must be positive.");
  }

  return { vehicleId, vehiclePrice, pricedLines };
}
