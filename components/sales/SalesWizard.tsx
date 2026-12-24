"use client";

import { useState, useEffect, useEffectEvent, useRef } from "react";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useQuery, useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";

import { StepIndicator } from "@/components/sales/wizard/components/StepIndicator";
import Step1QuoteSetup from "@/components/sales/wizard/steps/Step1QuoteSetup";
import Step2Customer from "@/components/sales/wizard/steps/Step2Customer";
import { Step3Review } from "@/components/sales/wizard/steps/Step3Review";
import { Step4QuoteSuccess } from "@/components/sales/wizard/steps/Step4QuoteSuccess";
import { quoteWizardStepCounter } from "@/components/sales/wizard/stepCounter";

import { X, Banknote, CreditCard, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";

import type { WizardData, PaymentType, WizardLaunchSeed } from "@/components/sales/wizard/types";
import { buildWizardDraftData } from "@/components/sales/wizard/quotePayload";
import { fromStored, toStored } from "@/components/sales/wizard/saleDraft";
import { CustomerRecordRead } from "@/components/sales/wizard/components/CustomerRecordRead";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";

export interface WizardDraft {
  paymentType: PaymentType;
  currentStep: number;
  wizardData: WizardData;
  selectedCustomerId: string | null;
  savedAt: number;
}

/**
 * A review needs its customer, so a sale saved without one resumes no later than step 2.
 * No `Math.min`: the contract-skew check cannot prove the type of a step that passes through it.
 */
function resumeStep(draft: WizardDraft) {
  return draft.selectedCustomerId || draft.currentStep < 2 ? draft.currentStep : 2;
}

export function SalesWizard({
  paymentType,
  onClose,
  initialDraft,
  resumeDraft,
  initialCustomerId,
  saveOnOpen = true,
}: {
  paymentType: PaymentType;
  onClose: () => void;
  /** Pre-filled from an approval snapshot — starts at step 1 */
  initialDraft?: Partial<WizardData> & WizardLaunchSeed;
  /** Direct resume from the sales page draft card — restores step + customer */
  resumeDraft?: WizardDraft;
  /** Pre-selected customer when launching from a lead's context */
  initialCustomerId?: string;
  /**
   * False when a link opened the wizard: following an address must write
   * nothing, so the first draft waits until the person completes a step.
   */
  saveOnOpen?: boolean;
}) {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();

  const saveDraftMutation = useMutation(api.wizardDrafts.saveDraft);
  const clearDraftMutation = useMutation(api.wizardDrafts.clearDraft);

  // Only query the DB draft when neither an approval snapshot nor a direct resume is supplied
  const skipDbDraftQuery = !!(initialDraft || resumeDraft);
  const dbDraft = useQuery(
    api.wizardDrafts.getMyDraft,
    activeOrgId && !skipDbDraftQuery ? { orgId: activeOrgId as Id<"organizations"> } : "skip"
  );

  const [currentStep, setCurrentStep] = useState<number>(() => (resumeDraft ? resumeStep(resumeDraft) : 1));
  const [wizardData, setWizardData] = useState<WizardData>(() => {
    if (resumeDraft) return toStored(fromStored(resumeDraft.wizardData));
    return {
      vehicleId: initialDraft?.vehicleId ?? "",
      vehiclePrice: initialDraft?.vehiclePrice ?? 0,
      desiredProfit: initialDraft?.desiredProfit ?? 0,
      downPayment: initialDraft?.downPayment ?? 0,
      termMonths: initialDraft?.termMonths ?? 84,
      selectedCompanyId: initialDraft?.selectedCompanyId,
      manualProfitRate: initialDraft?.manualProfitRate,
      manualInsuranceRate: initialDraft?.manualInsuranceRate,
      manualExecutionCommission: initialDraft?.manualExecutionCommission,
      manualExecutionFees: initialDraft?.manualExecutionFees,
      manualIncludesCommissionInDebt: initialDraft?.manualIncludesCommissionInDebt,
      leadId: initialDraft?.leadId,
    };
  });
  const openedWith = useRef(wizardData);
  // SCRUM-746: the "source another like this" seed is a one-shot UI hint, kept out
  // of wizardData (the saved-draft validator is strict) and consumed on Next so
  // Back to step 1 does not reopen the form.
  const [pendingSourceLike, setPendingSourceLike] = useState(
    resumeDraft ? undefined : initialDraft?.sourceLikeVehicle
  );
  // SCRUM-1255: the wizard holds the customer by id and reads the record.
  const [customerId, setCustomerId] = useState<string | undefined>(
    resumeDraft ? resumeDraft.selectedCustomerId ?? undefined : initialCustomerId
  );
  const [customerRecord, setCustomerRecord] = useState<Doc<"customers"> | null>(null);
  // A record that could not be read selects nobody. Its id stays, so the saved
  // draft keeps it: the cause is not known here and may pass.
  const [unreadableId, setUnreadableId] = useState<string>();
  const customerUnavailable = !!customerId && customerId === unreadableId;
  const selectedCustomer =
    !customerUnavailable && customerRecord && customerRecord._id === customerId ? customerRecord : null;
  const isCustomerPending = !!customerId && !selectedCustomer && !customerUnavailable;

  function handleSelectCustomer(customer: Doc<"customers"> | null) {
    setCustomerRecord(customer);
    setCustomerId(customer?._id);
    setUnreadableId(undefined);
  }

  function handleCustomerUnavailable() {
    // A finished quote keeps the record it was made with.
    if (currentStep === 4) return;
    setUnreadableId(customerId);
    setCurrentStep((step) => Math.min(step, 2));
  }
  const [finalQuoteData, setFinalQuoteData] = useState<{
    quoteId: Id<"quotes">;
    selectedVehicle?: Doc<"vehicles">;
    selectedVehicles?: Array<{ vehicle: Doc<"vehicles">; unitPrice: number }>;
    selectedCompany?: Doc<"financeCompanies">;
    selectedResult: any;
  } | null>(null);

  // Resume prompt — only shown when coming in cold (no initialDraft / resumeDraft)
  const [storedDraft, setStoredDraft] = useState<WizardDraft | null>(null);
  const [showResumePrompt, setShowResumePrompt] = useState(false);
  const hasCheckedDraft = useRef(false);
  const reportAutosaveFailure = useEffectEvent(() => toast.error(t("FailedToSave")));

  useEffect(() => {
    if (hasCheckedDraft.current) return;
    if (dbDraft === undefined) return; // Still loading
    hasCheckedDraft.current = true;

    if (dbDraft && dbDraft.paymentType === paymentType && dbDraft.currentStep > 1) {
      setStoredDraft({
        paymentType: dbDraft.paymentType as PaymentType,
        currentStep: dbDraft.currentStep,
        wizardData: dbDraft.wizardData as WizardData,
        selectedCustomerId: dbDraft.selectedCustomerId ?? null,
        savedAt: dbDraft.savedAt,
      });
      setShowResumePrompt(true);
    }
  }, [dbDraft, paymentType]);

  // Debounced auto-save to DB on every meaningful state change
  useEffect(() => {
    if (!activeOrgId || showResumePrompt) return;
    if (currentStep === 4) return;
    if (!saveOnOpen && currentStep === 1 && wizardData === openedWith.current) return;

    let active = true;
    const timer = setTimeout(() => {
      void saveDraftMutation({
        orgId: activeOrgId as Id<"organizations">,
        paymentType,
        currentStep,
        wizardData: buildWizardDraftData(wizardData),
        selectedCustomerId: customerId,
      }).catch(() => {
        if (active) reportAutosaveFailure();
      });
    }, 1500);

    return () => { active = false; clearTimeout(timer); };
    // saveDraftMutation is stable; omitting it avoids a spurious extra save
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeOrgId, paymentType, currentStep, wizardData, customerId, showResumePrompt]);

  function handleResumeDraft() {
    if (!storedDraft) return;
    setWizardData(toStored(fromStored(storedDraft.wizardData)));
    setCustomerId(storedDraft.selectedCustomerId ?? undefined);
    setCurrentStep(resumeStep(storedDraft));
    setShowResumePrompt(false);
  }

  function handleDiscardDraft() {
    if (activeOrgId) clearDraftMutation({ orgId: activeOrgId as Id<"organizations"> });
    setShowResumePrompt(false);
  }

  function handleClose() {
    // Closing does not wait for an in-flight autosave.
    onClose();
  }

  function handleSuccess(data: typeof finalQuoteData) {
    if (activeOrgId) clearDraftMutation({ orgId: activeOrgId as Id<"organizations"> });
    setFinalQuoteData(data);
    setCurrentStep(4);
  }

  const accentGradient =
    paymentType === "CASH"
      ? "from-teal-950/40 to-background"
      : "from-indigo-950/40 to-background";

  const Icon = paymentType === "CASH" ? Banknote : CreditCard;
  const stepCounter = quoteWizardStepCounter(currentStep);

  return (
    <div
      className={cn(
        "min-h-[calc(100vh-8rem)] rounded-2xl border bg-gradient-to-b p-6 md:p-8",
        accentGradient
      )}
    >
      {/* HEADER */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl md:text-2xl font-bold flex items-center gap-2">
            <Icon className="w-6 h-6 text-indigo-400" />
            {t(paymentType === "CASH" ? "NewCashQuote" as any : "NewInstallmentQuote" as any)}
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            {stepCounter.kind === "COMPLETE"
              ? t("QuoteWizardComplete" as any)
              : `${t("StepLabel" as any)} ${stepCounter.step} ${t("StepOf" as any)} ${stepCounter.total}`}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleClose}
            aria-label={t("Close" as any)}
            className="p-2 rounded-full hover:bg-muted transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* RESUME PROMPT */}
      {showResumePrompt && storedDraft && (
        <div className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-medium text-amber-700 dark:text-amber-400 text-sm">
              {t("DraftFound" as any) ?? "You have an unsaved draft from a previous session."}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("DraftFoundDesc" as any) ?? `Saved at step ${storedDraft.currentStep} — ${new Date(storedDraft.savedAt).toLocaleTimeString()}`}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={handleDiscardDraft}>
              {t("StartFresh" as any) ?? "Start Fresh"}
            </Button>
            <Button size="sm" onClick={handleResumeDraft} className="bg-amber-600 hover:bg-amber-700 text-white">
              <RotateCcw className="w-3.5 h-3.5 me-1.5" />
              {t("ResumeDraft" as any) ?? "Resume Draft"}
            </Button>
          </div>
        </div>
      )}

      {/* STEP INDICATOR */}
      <StepIndicator currentStep={currentStep} paymentType={paymentType} />

      {/* STEPS */}
      <div className="mt-6">
        {currentStep === 1 && (
          <Step1QuoteSetup
            paymentType={paymentType}
            initialData={wizardData}
            initialSourceData={pendingSourceLike}
            onNext={(data) => {
              setPendingSourceLike(undefined);
              setWizardData(data);
              setCurrentStep(2);
            }}
          />
        )}

        {activeOrgId && customerId && !customerUnavailable && (
          <MoneySurfaceErrorBoundary key={customerId} fallback={null} onError={handleCustomerUnavailable}>
            <CustomerRecordRead
              orgId={activeOrgId as Id<"organizations">}
              customerId={customerId as Id<"customers">}
              onRead={setCustomerRecord}
            />
          </MoneySurfaceErrorBoundary>
        )}

        {(currentStep === 2 || currentStep === 3) && isCustomerPending && (
          <p className="text-sm text-muted-foreground" aria-busy="true">{t("Loading")}</p>
        )}

        {currentStep === 2 && !isCustomerPending && (
          <>
            {customerUnavailable && (
              <p role="alert" className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-700 dark:text-amber-300">
                {t("WizardCustomerUnavailable")}
              </p>
            )}
            <Step2Customer
              paymentType={paymentType}
              selectedCustomer={selectedCustomer}
              onSelectCustomer={handleSelectCustomer}
              onNext={() => setCurrentStep(3)}
              onBack={() => setCurrentStep(1)}
            />
          </>
        )}

        {currentStep === 3 && selectedCustomer && (
          <Step3Review
            paymentType={paymentType}
            wizardData={wizardData}
            selectedCustomer={selectedCustomer}
            onBack={() => setCurrentStep(2)}
            onSuccess={(data) => handleSuccess(data)}
          />
        )}

        {currentStep === 4 && selectedCustomer && finalQuoteData && (
          <Step4QuoteSuccess
            paymentType={paymentType}
            wizardData={wizardData}
            selectedCustomer={selectedCustomer}
            quoteId={finalQuoteData.quoteId}
            selectedVehicle={finalQuoteData.selectedVehicle}
            selectedVehicles={finalQuoteData.selectedVehicles}
            selectedCompany={finalQuoteData.selectedCompany}
            selectedResult={finalQuoteData.selectedResult}
            onClose={onClose}
          />
        )}
      </div>
    </div>
  );
}
