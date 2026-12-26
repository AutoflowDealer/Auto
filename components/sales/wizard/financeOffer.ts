import type { Doc } from "@/convex/_generated/dataModel";
import { calculateUnifiedMurabaha, minimumDownPaymentForFinancingLimit } from "@/lib/financing";

export type CompanyTerms = Pick<
  Doc<"financeCompanies">,
  | "_id"
  | "isActive"
  | "profitRate"
  | "insuranceRate"
  | "commission"
  | "adminFees"
  | "maxFinancingLTV"
  | "maxTermMonths"
  | "gracePeriodMonths"
  | "acceptedStatuses"
  | "includesCommissionInDebt"
>;

export type CompanyValuation = Pick<Doc<"vehicleValuations">, "companyId" | "valuationAmount">;

export interface FinanceRequest {
  price: number;
  downPayment: number;
  termMonths: number;
}

/**
 * What one company works out for this price, first payment and term, and whether
 * the amount passes its limit for the car. The cards and the wizard's Next and
 * Generate read the same answer (SCRUM-1255, D4).
 */
export function financeOffer(company: CompanyTerms, valuations: readonly CompanyValuation[], request: FinanceRequest) {
  const result =
    company.adminFees === undefined
      ? null
      : calculateUnifiedMurabaha({
          vehiclePrice: request.price,
          downPayment: request.downPayment,
          commission: company.commission || 0,
          processingFees: company.adminFees,
          annualProfitRate: company.profitRate,
          annualInsuranceRate: company.insuranceRate || 0,
          termMonths: request.termMonths,
          gracePeriodMonths: company.gracePeriodMonths,
          includesCommissionInDebt: company.includesCommissionInDebt,
        });
  const actualValuation = valuations.find((valuation) => valuation.companyId === company._id)?.valuationAmount || 0;
  const maxLTV = company.maxFinancingLTV || 0;
  const maxFinancingAllowed =
    maxLTV > 0 && actualValuation > 0 ? actualValuation * (maxLTV / 100) : Number.MAX_SAFE_INTEGER;
  return {
    result,
    actualValuation,
    maxFinancingAllowed,
    exceedsValuation: result !== null && actualValuation > 0 && result.financedAmount > maxFinancingAllowed,
    minimumDownPayment: result
      ? minimumDownPaymentForFinancingLimit({
          currentDownPayment: request.downPayment,
          financedAmount: result.financedAmount,
          maxFinancingAllowed,
        })
      : undefined,
  };
}
