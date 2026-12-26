import { fromStored, toStored } from "./saleDraft";
import type { PaymentType, WizardData } from "./types";

/**
 * The finance state a profit-approval request carried when it was submitted.
 *
 * Mirrors `wizardSnapshotValidator` in `convex/approvals.ts`. Every field is
 * optional because the snapshot is only fully populated once the salesperson
 * has opened the finance panel.
 */
export interface ApprovalWizardSnapshot {
  paymentType?: string;
  vehiclePrice?: number;
  desiredProfit?: number;
  downPayment?: number;
  termMonths?: number;
  selectedCompanyId?: string;
  manualProfitRate?: number;
  manualInsuranceRate?: number;
  manualExecutionCommission?: number;
  manualExecutionFees?: number;
  manualIncludesCommissionInDebt?: boolean;
}

/**
 * Rebuilds the wizard's starting state from an approved profit request.
 *
 * Every field the snapshot carries has to be restored, not just the headline
 * figures. The finance page shows a missing field as a default (a 0 rate,
 * commission included in the debt), so a field left out here is not merely
 * absent, it is silently reset. Dropping the
 * five manual finance overrides meant a salesperson resumed an approved deal
 * whose profit recomputed to something other than the figure the manager had
 * actually approved, with nothing on screen to indicate it had changed.
 *
 * Kept as a pure function, separate from the page, so that correspondence can
 * be tested without mounting the wizard.
 */
export function buildInitialDraftFromApproval(
  vehicleId: string,
  snapshot: ApprovalWizardSnapshot,
): Partial<WizardData> {
  const restored: Partial<WizardData> = {
    vehicleId,
    vehiclePrice: snapshot.vehiclePrice,
    desiredProfit: snapshot.desiredProfit,
    downPayment: snapshot.downPayment,
    termMonths: snapshot.termMonths,
    selectedCompanyId: snapshot.selectedCompanyId,
    manualProfitRate: snapshot.manualProfitRate,
    manualInsuranceRate: snapshot.manualInsuranceRate,
    manualExecutionCommission: snapshot.manualExecutionCommission,
    manualExecutionFees: snapshot.manualExecutionFees,
    manualIncludesCommissionInDebt: snapshot.manualIncludesCommissionInDebt,
  };
  if (snapshot.vehiclePrice === undefined) return restored;

  // SCRUM-1255: the approved price and profit come back as the one price.
  const folded = toStored(
    fromStored({
      vehicleId,
      vehiclePrice: snapshot.vehiclePrice,
      desiredProfit: snapshot.desiredProfit ?? 0,
      downPayment: snapshot.downPayment ?? 0,
      termMonths: snapshot.termMonths ?? 84,
    }),
  );
  return { ...restored, vehiclePrice: folded.vehiclePrice, desiredProfit: folded.desiredProfit };
}

/**
 * The way to pay an approved request already answers. The approval can be asked
 * for on the first page, before that question, so finance counts as chosen only
 * with a company (D5).
 */
export function approvedPayment(snapshot: ApprovalWizardSnapshot): PaymentType | null {
  if (snapshot.paymentType === "CASH") return "CASH";
  return snapshot.selectedCompanyId ? "INSTALLMENT" : null;
}

/**
 * The snapshot fields that describe restorable wizard state.
 *
 * `paymentType` is excluded deliberately: `approvedPayment` reads it, and it
 * seeds no field of the draft. The test asserts this list against
 * `buildInitialDraftFromApproval`'s output so that adding a field to the
 * snapshot without restoring it fails a test instead of silently losing data
 * on resume — which is exactly how the original five went missing.
 */
export const RESTORABLE_SNAPSHOT_FIELDS: readonly (keyof ApprovalWizardSnapshot)[] = [
  "vehiclePrice",
  "desiredProfit",
  "downPayment",
  "termMonths",
  "selectedCompanyId",
  "manualProfitRate",
  "manualInsuranceRate",
  "manualExecutionCommission",
  "manualExecutionFees",
  "manualIncludesCommissionInDebt",
];
