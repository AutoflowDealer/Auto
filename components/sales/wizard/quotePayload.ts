import { fromStored, toStored } from "./saleDraft";
import { OTHER_COMPANY_ID, PaymentType, WizardData } from "./types";

/** Autosave transports only the governed durable draft fields. */
export function buildWizardDraftData(data: WizardData) {
  return toStored(fromStored(data));
}

export type QuoteMode =
  | "CASH"
  | "CONFIGURED_FINANCE_COMPANY"
  | "MANUAL_FINANCE_COMPANY";

type SelectedResult = {
  totalFinancedAmount?: number;
  monthlyInstallment?: number;
  profitRateApplied?: number;
  totalProfit?: number;
  companyName?: string;
};

export function buildWizardQuotePayload({
  orgId,
  customerId,
  paymentType,
  wizardData,
  selectedResult,
  recipientName,
  manualProviderName,
}: {
  orgId: string;
  customerId: string;
  paymentType: PaymentType;
  wizardData: WizardData;
  selectedResult: SelectedResult;
  recipientName?: string;
  manualProviderName?: string;
}) {
  // A cash quote carries no finance figure, whatever the draft held.
  const isCash = paymentType === "CASH";
  const isManualFinance = !isCash && wizardData.selectedCompanyId === OTHER_COMPANY_ID;
  // Several cars: the price is the sum of the cars sent, never a separate figure.
  const items = wizardData.vehicleItems;
  const isMulti = !!items && items.length > 1;
  const desiredProfit = isMulti ? 0 : wizardData.desiredProfit || 0;
  const vehiclePrice = isMulti
    ? items.reduce((sum, item) => sum + item.unitPrice, 0)
    : wizardData.vehiclePrice + desiredProfit;
  const mode: QuoteMode =
    isCash
      ? "CASH"
      : isManualFinance
        ? "MANUAL_FINANCE_COMPANY"
        : "CONFIGURED_FINANCE_COMPANY";
  const trimmedRecipientName = recipientName?.trim();
  const providerName = (manualProviderName ?? selectedResult.companyName ?? "Other finance option").trim();

  return {
    orgId,
    vehicleId: wizardData.vehicleId,
    vehicleItems: wizardData.vehicleItems,
    customerId,
    leadId: wizardData.leadId || undefined,
    companyId: isCash || isManualFinance ? undefined : wizardData.selectedCompanyId,
    customerEligibilityStatusIds:
      mode === "CONFIGURED_FINANCE_COMPANY" && wizardData.customerStatuses
        ? (wizardData.customerStatuses as any)
        : undefined,
    mode,
    vehiclePrice,
    // Sent separately from the folded-in price so the backend can check it
    // against the vehicle's minimum profit — the price alone cannot be
    // decomposed once the user edits it.
    desiredProfit,
    downPayment: isCash ? 0 : wizardData.downPayment,
    termMonths: isCash ? 0 : wizardData.termMonths,
    totalFinancedAmount: selectedResult.totalFinancedAmount,
    monthlyInstallment: selectedResult.monthlyInstallment,
    profitRateApplied: selectedResult.profitRateApplied,
    totalProfit: selectedResult.totalProfit,
    recipientName: trimmedRecipientName || undefined,
    ...(isManualFinance
      ? {
          manualProviderName: providerName || "Other finance option",
          manualProfitRate: wizardData.manualProfitRate ?? 0,
          manualInsuranceRate: wizardData.manualInsuranceRate ?? 0,
          manualAdminFees: wizardData.manualExecutionFees,
          manualCommission: wizardData.manualExecutionCommission ?? 0,
          manualIncludesCommissionInDebt: wizardData.manualIncludesCommissionInDebt ?? true,
        }
      : {}),
  };
}
