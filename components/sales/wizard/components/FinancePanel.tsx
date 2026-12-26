"use client";

import { ChevronDown } from "lucide-react";
import { FinanceCompanyCard } from "./FinanceCompanyCard";
import { ManualFinanceCard } from "./ManualFinanceCard";
import { useFinanceComparison, type FinanceComparisonResult } from "../hooks/useFinanceComparison";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { OTHER_COMPANY_ID } from "../types";

interface FinancePanelProps {
  vehiclePrice: number;
  downPayment: number;
  termMonths: number;
  vehicleId: string;

  selectedCompanyId?: string;
  onSelectCompany: (companyId: string) => void;
  customerStatuses?: string[];

  manualProfitRate: number;
  manualInsuranceRate: number;
  onChangeManualProfitRate: (value: number) => void;
  onChangeManualInsuranceRate: (value: number) => void;
  manualExecutionCommission: number;
  onChangeManualExecutionCommission: (value: number) => void;
  manualExecutionFees: number | undefined;
  onChangeManualExecutionFees: (value: number | undefined) => void;
  manualIncludesCommissionInDebt: boolean;
  onChangeManualIncludesCommissionInDebt: (value: boolean) => void;
}

// The list is for comparison only. Never change the chosen id when the order changes.
function byInstalment(a: FinanceComparisonResult, b: FinanceComparisonResult) {
  const available = (item: FinanceComparisonResult) =>
    item.feesConfigured && !item.exceedsValuation && item.monthlyInstallment !== undefined;
  if (available(a) !== available(b)) return available(a) ? -1 : 1;
  if (!available(a)) return 0;
  return (a.monthlyInstallment ?? 0) - (b.monthlyInstallment ?? 0);
}

export function FinancePanel({
  vehiclePrice,
  downPayment,
  termMonths,
  vehicleId,
  selectedCompanyId,
  onSelectCompany,
  customerStatuses = [],
  manualProfitRate,
  manualInsuranceRate,
  onChangeManualProfitRate,
  onChangeManualInsuranceRate,
  manualExecutionCommission,
  onChangeManualExecutionCommission,
  manualExecutionFees,
  onChangeManualExecutionFees,
  manualIncludesCommissionInDebt,
  onChangeManualIncludesCommissionInDebt,
}: FinancePanelProps) {
  const { t } = useLanguage();

  const { comparisons, loading, hasVehicle } = useFinanceComparison({
    vehiclePrice,
    downPayment,
    termMonths,
    vehicleId,
    customerStatuses,
  });

  if (!hasVehicle) {
    return (
      <div className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
        {t("SelectVehiclePrice")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-extrabold">{t("WizOffers")}</h2>
        {!loading && comparisons.length > 1 && (
          <p className="text-sm text-muted-foreground">{t("WizLowestFirst")}</p>
        )}
      </div>
      <div className="min-w-0">
        {loading ? (
          <div className="col-span-full text-sm text-muted-foreground text-center py-4">
            {t("LoadingFinance")}
          </div>
        ) : customerStatuses.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t("SelectStatusFilter")}
          </div>
        ) : comparisons.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t("NoFinanceCompanies")}
          </div>
        ) : (
          [...comparisons].sort(byInstalment).map((comparison) => (
            <FinanceCompanyCard
              key={comparison.companyId}
              result={comparison}
              selected={selectedCompanyId === comparison.companyId}
              onSelect={onSelectCompany}
            />
          ))
        )}

        {/* Manual "Others" card — always available regardless of company/status matching */}
        <details className="group mt-2 border-t" open={selectedCompanyId === OTHER_COMPANY_ID}>
          <summary className="flex min-h-12 flex-wrap cursor-pointer list-none items-center gap-2 font-bold text-(--show-accent-text)">
            {selectedCompanyId === OTHER_COMPANY_ID ? t("OtherFinanceOption") : t("WizManualTerms")}
            {selectedCompanyId === OTHER_COMPANY_ID && <span className="text-sm">{t("CompanySelected")}</span>}
            <ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
          </summary>
          <ManualFinanceCard
            vehiclePrice={vehiclePrice}
            downPayment={downPayment}
            termMonths={termMonths}
            selected={selectedCompanyId === OTHER_COMPANY_ID}
            profitRate={manualProfitRate}
            insuranceRate={manualInsuranceRate}
            onChangeProfitRate={onChangeManualProfitRate}
            onChangeInsuranceRate={onChangeManualInsuranceRate}
            executionCommission={manualExecutionCommission}
            onChangeExecutionCommission={onChangeManualExecutionCommission}
            executionFees={manualExecutionFees}
            onChangeExecutionFees={onChangeManualExecutionFees}
            includesCommissionInDebt={manualIncludesCommissionInDebt}
            onChangeIncludesCommissionInDebt={onChangeManualIncludesCommissionInDebt}
            onSelect={() => onSelectCompany(OTHER_COMPANY_ID)}
          />
        </details>
      </div>

      {/* Legend */}
      <div className="text-sm text-muted-foreground">
        <span className="text-(--show-amber-text)">*</span> {t("RequiredDocument")}
        &nbsp;·&nbsp;
        {t("ClickToSelectFinance")}
      </div>
    </div>
  );
}
