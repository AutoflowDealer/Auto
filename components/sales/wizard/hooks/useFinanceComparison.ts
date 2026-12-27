import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/components/providers/OrgProvider";
import { isRequestedFinancingTermValid, matchingCustomerEligibilityStatusIds } from "@/lib/financing";
import { financeOffer } from "../financeOffer";

interface UseFinanceComparisonParams {
  vehiclePrice: number;
  downPayment: number;
  termMonths: number;
  vehicleId: string;
  customerStatuses?: string[];
}

export interface FinanceComparisonResult {
  companyId: string;
  companyName: string;
  profitRate: number;
  feesConfigured: boolean;

  monthlyInstallment?: number;
  totalFinancedAmount?: number;
  totalProfit?: number;
  takafulAmount?: number;

  maxFinancingAllowed: number;

  exceedsValuation: boolean;
  minimumDownPayment?: number;

  companyDocs: Doc<"companyDocumentRules">[];
}

export function useFinanceComparison({
  vehiclePrice,
  downPayment,
  termMonths,
  vehicleId,
  customerStatuses = [],
}: UseFinanceComparisonParams) {
  const { activeOrgId } = useOrg();

  const financeCompanies = useQuery(
    api.finance.listCompanies,
    activeOrgId ? { orgId: activeOrgId } : "skip"
  );

  const documentRules = useQuery(
    api.documents.listRules,
    activeOrgId ? { orgId: activeOrgId } : "skip"
  );

  const valuations = useQuery(
    api.finance.listValuations,
    activeOrgId && vehicleId ? { orgId: activeOrgId, vehicleId: vehicleId as Id<"vehicles"> } : "skip"
  );

  const comparisons = useMemo((): FinanceComparisonResult[] => {
    // Without a customer status no company's requirements are known, so none matches.
    if (!financeCompanies || !valuations || !vehicleId || vehiclePrice <= 0 || customerStatuses.length === 0) {
      return [];
    }

    return financeCompanies
      .filter((company: Doc<"financeCompanies">) => company.isActive)
      // A company with no accepted statuses configured accepts them all.
      .filter(
        (company: Doc<"financeCompanies">) =>
          matchingCustomerEligibilityStatusIds(customerStatuses, company.acceptedStatuses?.map((id) => String(id))).length > 0
      )
      // Never show a calculation for a term that the quote boundary would reject.
      .filter((company: Doc<"financeCompanies">) =>
        isRequestedFinancingTermValid({
          termMonths,
          maxTermMonths: company.maxTermMonths,
          gracePeriodMonths: company.gracePeriodMonths,
        })
      )
      .map((company: Doc<"financeCompanies">) => {
        const offer = financeOffer(company, valuations, { price: vehiclePrice, downPayment, termMonths });
        return {
          companyId: company._id as string,
          companyName: company.name,
          profitRate: company.profitRate,
          feesConfigured: company.adminFees !== undefined,
          monthlyInstallment: offer.result?.monthlyInstallment,
          totalFinancedAmount: offer.result?.financedAmount,
          totalProfit: offer.result?.totalProfit,
          takafulAmount: offer.result?.takafulAmount,
          maxFinancingAllowed: offer.maxFinancingAllowed,
          exceedsValuation: offer.exceedsValuation,
          minimumDownPayment: offer.minimumDownPayment,
          companyDocs:
            documentRules?.filter(
              (rule: Doc<"companyDocumentRules">) => rule.companyId === company._id || !rule.companyId
            ) ?? [],
        };
      });
  }, [financeCompanies, documentRules, valuations, vehicleId, vehiclePrice, downPayment, termMonths, customerStatuses]);

  return {
    comparisons,
    /** The car's limits are part of the answer: until they arrive nothing can be chosen (SCRUM-1255, D8). */
    loading: financeCompanies === undefined || (!!vehicleId && valuations === undefined),
    hasVehicle: !!vehicleId && vehiclePrice > 0,
  };
}
