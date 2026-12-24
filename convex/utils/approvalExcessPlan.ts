/**
 * SCRUM-613 / SCRUM-1229: the parts of the approval excess E (F + P above the approved value A) that the plan
 * builder, the sale posting, the completion and the commission recalculation share, kept out of those
 * oversized files. `approvalExcessLeg.ts` decides when a deal may carry one.
 */
import { ConvexError } from "convex/values";
import type { LineSpec } from "../accounting/postingRules";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { SYSTEM_KEYS } from "./defaultChart";

/** What the excess is used for. One owner-ruled treatment (SCRUM-613 comment 25987); no option list. */
export const APPROVAL_EXCESS_TREATMENT = "DEALER_PROFIT" as const;

/** E fits the deal: whole, not negative, taken out of the held deposit H, and never beside a contribution D. */
export function approvalExcessFits(e: number, h: number, d: number): boolean {
  return Number.isSafeInteger(e) && e >= 0 && e <= h && (e === 0 || d === 0);
}

/** The plan fields that exist only when E is above zero (so every other plan is unchanged). */
export function approvalExcessFields(e: number) {
  return e > 0
    ? { approvalExcessMinor: e, excessTreatment: APPROVAL_EXCESS_TREATMENT }
    : {};
}

/**
 * The sale entry's one credit for E, or nothing. The account follows who owns the car: vehicle sales revenue on
 * an owned one, commission revenue on a consigned one (ADR 2026-12-23, decision 2).
 */
export function approvalExcessLines(
  plan: { approvalExcessMinor?: number } | undefined,
  car: "owned" | "consigned",
  dims: Partial<Pick<LineSpec, "vehicleId" | "customerId" | "salespersonId" | "financeCompanyId" | "payerNameSnapshot">>,
): LineSpec[] {
  const excessMinor = plan?.approvalExcessMinor ?? 0;
  if (excessMinor <= 0) return [];
  const accountSystemKey = car === "owned" ? SYSTEM_KEYS.SALES_REVENUE : SYSTEM_KEYS.CONSIGNMENT_COMMISSION_REVENUE;
  return [{ accountSystemKey, debitMinor: 0, creditMinor: excessMinor, description: "Approval excess", ...dims }];
}

/**
 * Freezes on the sale the net revenue the ledger posted for a plan-v3 financed sale, which the reports read,
 * with K beside it and E when it carries one.
 */
export async function freezeFinancedNetRevenue(
  ctx: MutationCtx,
  saleId: Id<"sales">,
  frozen: {
    minor: number;
    currency: string;
    considerationMinor: number | undefined;
    plan: { approvalExcessMinor?: number } | undefined;
  },
): Promise<void> {
  if (!Number.isSafeInteger(frozen.minor)) {
    throw new ConvexError(
      "This financed sale's net revenue is not a representable amount, so it cannot be recorded. Re-derive the deal's settlement before completing it.",
    );
  }
  const excessMinor = frozen.plan?.approvalExcessMinor ?? 0;
  await ctx.db.patch(saleId, {
    financedNetRevenue: {
      minor: frozen.minor,
      currency: frozen.currency,
      // K, frozen beside the net so the readers bound the entitlement by what completion did.
      considerationMinor: frozen.considerationMinor,
      ...(excessMinor > 0 ? { approvalExcessMinor: excessMinor } : {}),
    },
  });
}

/**
 * The frozen net less E: what a consigned car's commission is taken on, because E earns none (SCRUM-613 comment
 * 26026). `null` when a frozen figure cannot be trusted, so the caller refuses rather than guesses.
 */
export function frozenCommissionBaseMinor(
  frozen: NonNullable<Doc<"sales">["financedNetRevenue"]>,
  orgCurrency: string,
): number | null {
  const excess = frozen.approvalExcessMinor;
  if (excess !== undefined && !(Number.isSafeInteger(excess) && excess > 0)) return null;
  if (!Number.isSafeInteger(frozen.minor) || frozen.currency !== orgCurrency) return null;
  return frozen.minor - (excess ?? 0);
}
