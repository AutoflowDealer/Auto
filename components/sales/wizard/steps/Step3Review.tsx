"use client";

import { useMemo } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id, Doc } from "@/convex/_generated/dataModel";
import { useOrg } from "@/components/providers/OrgProvider";
import { toast } from "@/components/ui/sonner";
import { panel } from "@/components/page-kit/styles";
import { quietLink } from "@/components/tasks/TaskBoard";
import { cn } from "@/lib/utils";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { calculateUnifiedMurabaha, isRequestedFinancingTermValid } from "@/lib/financing";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { StepFooter, STEP_NAMES } from "../components/WizardFrame";
import { blockerWords } from "../reasonWords";
import type { Blocker, WizardStep } from "../readiness";
import { OTHER_COMPANY_ID } from "../types";

import { FileText } from "lucide-react";

import ReviewVehicleCard from "../components/ReviewVehicleCard";
import ReviewVehicleListCard from "../components/ReviewVehicleListCard";
import ReviewCustomerCard from "../components/ReviewCustomerCard";
import ReviewFinanceSummary, { documentDisplayName } from "../components/ReviewFinanceSummary";
import { buildWizardQuotePayload } from "../quotePayload";
import type { QuoteCompletionLock } from "./quoteCompletionLock";

export function Step3Review({
  cashPriceRequests,
  canChangePayment,
  paymentType,
  wizardData,
  selectedCustomer,
  unfinished,
  onStep,
  onBack,
  submission,
  onSuccess,
}: {
  cashPriceRequests?: Id<"profitApprovalRequests">[];
  canChangePayment: boolean;
  paymentType: "CASH" | "INSTALLMENT";
  wizardData: any;
  selectedCustomer: Doc<"customers">;
  /** The first step that is not finished (`readiness`): the quote is not made until it is. */
  unfinished: { step: 1 | 2 | 3; blocker: Blocker | null } | null;
  onStep: (step: WizardStep) => void;
  onBack: () => void;
  submission: QuoteCompletionLock<"QUOTE">;
  onSuccess: (data: {
    quoteId: Id<"quotes">;
    selectedVehicle?: Doc<"vehicles">;
    selectedVehicles?: Array<{ vehicle: Doc<"vehicles">; unitPrice: number }>;
    selectedCompany?: Doc<"financeCompanies">;
    selectedResult: any;
  }) => void;
}) {
  const { activeOrgId } = useOrg();
  const { t, isRtl } = useLanguage();
  const saveQuote = useMutation(api.quotes.saveQuote);
  const isSubmitting = submission.busy !== null;

  // SCRUM-689: resolve the quoted car(s) from the org's whole live stock rather
  // than per-status lists, so a held, sold or sourced car still reviews and
  // prints with its own data. Deleted cars are excluded server-side.
  const orgVehicles = useQuery(
    api.vehicles.listAll,
    activeOrgId ? { orgId: activeOrgId } : "skip"
  );
  const allVehicles = useMemo(() => orgVehicles ?? [], [orgVehicles]);

  const financeCompanies = useQuery(
    api.finance.listCompanies,
    activeOrgId && paymentType === "INSTALLMENT" && wizardData.selectedCompanyId !== OTHER_COMPANY_ID
      ? { orgId: activeOrgId }
      : "skip"
  );

  const documentRules = useQuery(
    api.documents.listRules,
    activeOrgId ? { orgId: activeOrgId } : "skip"
  );

  const selectedVehicle = allVehicles.find(
    (v: Doc<"vehicles">) => v._id === wizardData.vehicleId
  );

  const selectedVehicles = wizardData.vehicleItems?.length > 1
    ? (wizardData.vehicleItems
        .map((item: { vehicleId: string; unitPrice: number }) => {
          const vehicle = allVehicles.find((v: Doc<"vehicles">) => v._id === item.vehicleId);
          return vehicle ? { vehicle, unitPrice: item.unitPrice } : null;
        })
        .filter(Boolean) as Array<{ vehicle: Doc<"vehicles">; unitPrice: number }>)
    : undefined;

  const carsReady = selectedVehicles
    ? selectedVehicles.length === wizardData.vehicleItems.length
    : !!selectedVehicle;

  const isManualFinance = wizardData.selectedCompanyId === OTHER_COMPANY_ID;

  const selectedCompany = financeCompanies?.find(
    (c: Doc<"financeCompanies">) => c._id === wizardData.selectedCompanyId
  );

  const effectivePrice =
    wizardData.vehiclePrice + (wizardData.desiredProfit || 0);

  // SCRUM-609 F-25: a financed quote needs something left to finance. The
  // server refuses the same case (assertFinancedQuoteContributionValid); this
  // stops the review from showing negative figures behind an enabled button.
  const downPaymentCoversPrice =
    paymentType === "INSTALLMENT" && !((wizardData.downPayment || 0) < effectivePrice);

  const selectedResult = useMemo(() => {
    if (paymentType === "CASH") {
      return {
        isCash: true,
        companyName: t("CashDeal"),
        totalFinancedAmount: wizardData.vehiclePrice,
        monthlyInstallment: 0,
        totalProfit: 0,
        takafulAmount: 0,
      };
    }

    if (isManualFinance) {
      if (wizardData.manualExecutionFees === undefined) {
        return null;
      }
      if (
        !isRequestedFinancingTermValid({
          termMonths: wizardData.termMonths,
          gracePeriodMonths: 0,
        })
      ) {
        return null;
      }
      const result = calculateUnifiedMurabaha({
        vehiclePrice: effectivePrice,
        downPayment: wizardData.downPayment,
        commission: wizardData.manualExecutionCommission || 0,
        processingFees: wizardData.manualExecutionFees,
        annualProfitRate: wizardData.manualProfitRate || 0,
        annualInsuranceRate: wizardData.manualInsuranceRate || 0,
        termMonths: wizardData.termMonths,
        gracePeriodMonths: 0,
        includesCommissionInDebt: wizardData.manualIncludesCommissionInDebt ?? true,
      });

      return {
        isCash: false,
        companyName: t("OtherFinanceOption" as any),
        profitRateApplied: wizardData.manualProfitRate || 0,
        totalFinancedAmount: result.financedAmount,
        monthlyInstallment: result.monthlyInstallment,
        totalProfit: result.totalProfit,
        takafulAmount: result.takafulAmount,
        // A manual financier has no rules of its own, but org-wide ones (e.g. ID) still apply.
        companyDocs: documentRules?.filter((r: Doc<"companyDocumentRules">) => !r.companyId) ?? [],
      };
    }

    if (!selectedCompany || selectedCompany.adminFees === undefined) return null;

    if (
      !isRequestedFinancingTermValid({
        termMonths: wizardData.termMonths,
        maxTermMonths: selectedCompany.maxTermMonths,
        gracePeriodMonths: selectedCompany.gracePeriodMonths,
      })
    ) {
      return null;
    }

    const result = calculateUnifiedMurabaha({
      vehiclePrice: effectivePrice,
      downPayment: wizardData.downPayment,
      commission: selectedCompany.commission || 0,
      processingFees: selectedCompany.adminFees,
      annualProfitRate: selectedCompany.profitRate,
      annualInsuranceRate: selectedCompany.insuranceRate || 0,
      termMonths: wizardData.termMonths,
      gracePeriodMonths: selectedCompany.gracePeriodMonths,
      includesCommissionInDebt: selectedCompany.includesCommissionInDebt,
    });

    const companyDocs =
      documentRules?.filter(
        (r: Doc<"companyDocumentRules">) => r.companyId === selectedCompany._id || !r.companyId
      ) || [];

    return {
      isCash: false,
      companyName: selectedCompany.name,
      profitRateApplied: selectedCompany.profitRate,
      totalFinancedAmount: result.financedAmount,
      monthlyInstallment: result.monthlyInstallment,
      totalProfit: result.totalProfit,
      takafulAmount: result.takafulAmount,
      companyDocs,
    };
  }, [
    paymentType,
    isManualFinance,
    selectedCompany,
    documentRules,
    wizardData,
    effectivePrice,
    t,
  ]);

  const recipientName = wizardData.recipientName?.trim() ?? "";

  const blocked = isSubmitting || !!unfinished || !carsReady || downPaymentCoversPrice;
  const handleGenerate = async () => {
    if (blocked || !activeOrgId || !selectedResult) return;

    try {
      await submission.run("QUOTE", async () => {
        const quotePayload = buildWizardQuotePayload({
          orgId: activeOrgId,
          customerId: selectedCustomer._id,
          paymentType,
          wizardData,
          selectedResult,
          recipientName,
          manualProviderName: t("OtherFinanceOption" as any),
        });

        const quoteId = await saveQuote({
          ...quotePayload,
          ...(paymentType === "CASH" && cashPriceRequests?.length ? { cashPriceRequests } : {}),
          orgId: quotePayload.orgId as Id<"organizations">,
          vehicleId: quotePayload.vehicleId as Id<"vehicles">,
          vehicleItems: quotePayload.vehicleItems as
            | Array<{ vehicleId: Id<"vehicles">; unitPrice: number }>
            | undefined,
          customerId: quotePayload.customerId as Id<"customers">,
          leadId: quotePayload.leadId as Id<"leads"> | undefined,
          companyId: quotePayload.companyId as Id<"financeCompanies"> | undefined,
          customerEligibilityStatusIds: quotePayload.customerEligibilityStatusIds as
            | Id<"orgCustomerStatuses">[]
            | undefined,
        });

        toast.success(t("QuoteSavedSuccess"));
        onSuccess({
          quoteId: quoteId as Id<"quotes">,
          selectedVehicle,
          selectedVehicles,
          selectedCompany,
          selectedResult: {
            ...selectedResult,
            recipientName: recipientName || `${selectedCustomer.firstName} ${selectedCustomer.lastName}`,
          },
        });
      });
    } catch (error) {
      console.error(error);
      toast.error(getLocalizedErrorMessage(error, t));
    }
  };

  return (
    <div className="space-y-6">
      {/* FINANCE SUMMARY */}
      {downPaymentCoversPrice ? (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {t("DownPaymentMustBeBelowPrice" as any)}
        </div>
      ) : (
        selectedResult && (
          <ReviewFinanceSummary
            {...selectedResult}
            desiredProfit={wizardData.desiredProfit}
            salePrice={effectivePrice}
            downPayment={wizardData.downPayment || 0}
            termMonths={wizardData.termMonths}
          />
        )
      )}

      <div className="divide-y border-y [overflow-wrap:anywhere]">
        <div className="space-y-2 py-4">
          {!carsReady ? (
            !unfinished?.blocker && (
              orgVehicles === undefined
                ? <p role="status">{t("WizChecking")}</p>
                : <p role="alert" className="text-(--show-amber-text)">{t("WizReviewCarsMissing")}</p>
            )
          ) : selectedVehicles ? (
            <ReviewVehicleListCard vehicles={selectedVehicles} />
          ) : (
            selectedVehicle && (
              <ReviewVehicleCard
                vehicle={selectedVehicle}
                basePrice={wizardData.vehiclePrice}
                desiredProfit={wizardData.desiredProfit}
              />
            )
          )}
          <div className="flex flex-wrap gap-x-6">
            <button type="button" disabled={isSubmitting} onClick={() => onStep(1)} className={quietLink}>
              {t("WizReviewCar")}
            </button>
            {canChangePayment && (
              <button type="button" disabled={isSubmitting} onClick={() => onStep(2)} className={quietLink}>
                {t("WizReviewPayment")}
              </button>
            )}
          </div>
        </div>
        <div className="space-y-2 py-4">
          <ReviewCustomerCard customer={selectedCustomer} />
          {recipientName && (
            <p>
              <span className="text-muted-foreground">{t("QuoteTo")}: </span>
              <bdi className="font-bold">{recipientName}</bdi>
            </p>
          )}
          <button type="button" disabled={isSubmitting} onClick={() => onStep(3)} className={quietLink}>
            {t("WizReviewCustomer")}
          </button>
        </div>
      </div>

      {/* DOCUMENTS */}
      {selectedResult && !selectedResult.isCash && !downPaymentCoversPrice && (
        <div className="space-y-3 [overflow-wrap:anywhere]">
          <p className="text-lg font-extrabold flex items-center gap-1">
            <FileText className="w-3.5 h-3.5" />
            {t("RequiredDocuments")}
          </p>

          {documentRules === undefined ? (
            <p className="text-sm text-muted-foreground" aria-busy="true">{t("Loading" as any)}</p>
          ) : (selectedResult.companyDocs?.length ?? 0) === 0 ? (
            <p className="text-sm text-muted-foreground">{t("NoRequiredDocuments" as any)}</p>
          ) : (
            <div className="grid gap-3 @min-[540px]:grid-cols-2">
              {selectedResult.companyDocs?.map((doc: Doc<"companyDocumentRules">) => (
                <div key={doc._id} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "w-1.5 h-1.5 rounded-full",
                      doc.isRequired ? "bg-amber-400" : "bg-muted-foreground"
                    )}
                  />
                  <span className={doc.isRequired ? "text-foreground/80" : "text-muted-foreground"}>
                    {documentDisplayName(doc.documentName, isRtl)}
                    {doc.isRequired && (
                      <span className="text-(--show-amber-text) ms-1" data-testid="doc-required-marker">*</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {unfinished?.blocker && unfinished.blocker.kind !== "pending" && (
        <div role="alert" data-testid="review-not-ready" className={cn(panel, "p-4 @min-[640px]:p-5")}>
          <p className="font-extrabold text-(--show-amber-text)">{t("WizNotReady")}</p>
          <p>{blockerWords(unfinished.blocker, t)}</p>
          <button type="button" disabled={isSubmitting} onClick={() => onStep(unfinished.step)} className={quietLink}>
            {interpolate(t("WizGoToStep"), { step: t(STEP_NAMES[unfinished.step]) })}
          </button>
        </div>
      )}

      <StepFooter
        onBack={onBack}
        back={t("Back")}
        backDisabled={isSubmitting}
        onNext={handleGenerate}
        next={t(isSubmitting ? "GeneratingQuote" : "GenerateQuote")}
        disabled={blocked || !activeOrgId || !selectedResult}
        note={unfinished?.blocker?.kind === "pending" ? t("WizChecking") : null}
      />
    </div>
  );
}
