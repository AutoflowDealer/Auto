"use client";

import { Badge } from "@/components/ui/badge";
import { FinanceCompanyCard } from "./FinanceCompanyCard";
import { ManualFinanceCard } from "./ManualFinanceCard";
import { useFinanceComparison } from "../hooks/useFinanceComparison";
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
        {t("SelectVehiclePrice" as any)}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Selected Company Indicator */}
      {selectedCompanyId && (
        <Badge
          variant="outline"
          className="bg-indigo-500/10 text-indigo-400 border-indigo-500/30"
        >
          {t("CompanySelected" as any)}
        </Badge>
      )}

      {/* Finance Company Cards */}
      <div className="grid grid-cols-1 items-start gap-3 @min-[640px]:grid-cols-2">
        {loading ? (
          <div className="col-span-full text-sm text-muted-foreground text-center py-4">
            {t("LoadingFinance" as any)}
          </div>
        ) : customerStatuses.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t("SelectStatusFilter")}
          </div>
        ) : comparisons.length === 0 ? (
          <div className="col-span-full rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
            {t("NoFinanceCompanies" as any)}
          </div>
        ) : (
          comparisons.map((comparison) => (
            <FinanceCompanyCard
              key={comparison.companyId}
              result={comparison}
              selected={selectedCompanyId === comparison.companyId}
              onSelect={onSelectCompany}
            />
          ))
        )}

        {/* Manual "Others" card — always available regardless of company/status matching */}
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
      </div>

      {/* Legend */}
      <div className="text-xs text-muted-foreground">
        <span className="text-amber-400">*</span> {t("RequiredDocument" as any)}
        &nbsp;·&nbsp;
        {t("ClickToSelectFinance" as any)}
      </div>
    </div>
  );
}