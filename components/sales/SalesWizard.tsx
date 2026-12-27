"use client";

import { useCallback, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { CustomerRecordRead } from "@/components/sales/wizard/components/CustomerRecordRead";
import { StepFooter, WizardFrame } from "@/components/sales/wizard/components/WizardFrame";
import { draftWords } from "@/components/sales/wizard/draftWords";
import { useDraftCleanup, type DraftRevision, type HeldRevision } from "@/components/sales/wizard/hooks/useDraftCleanup";
import { cashPriceEnabled } from "@/convex/utils/cashPricePolicy";
import { PriceApproval } from "./wizard/components/PriceApproval";
import { useSaleFacts } from "@/components/sales/wizard/hooks/useSaleFacts";
import {
  effectivePayment,
  hasContent,
  isSeveralCars,
  openStored,
  readiness,
  storedSale,
  type LiveFacts,
  type SaleState,
  type StoredSale,
  type WizardStep,
} from "@/components/sales/wizard/readiness";
import { DEFAULT_TERM_MONTHS, fromStored, saleDraftReducer, type SaleDraftAction } from "@/components/sales/wizard/saleDraft";
import { CarStep } from "@/components/sales/wizard/steps/CarStep";
import { CustomerStep } from "@/components/sales/wizard/steps/CustomerStep";
import { FinanceStep, PaymentChoice } from "@/components/sales/wizard/steps/PaymentStep";
import { Step3Review } from "@/components/sales/wizard/steps/Step3Review";
import { Step4QuoteSuccess } from "@/components/sales/wizard/steps/Step4QuoteSuccess";
import { useQuoteCompletionLock } from "@/components/sales/wizard/steps/quoteCompletionLock";
import type { PaymentType, WizardData, WizardLaunchSeed } from "@/components/sales/wizard/types";
import { BoardSkeleton } from "@/components/tasks/TaskBoard";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { cn } from "@/lib/utils";

/** A stored sale plus the precise revision to preserve during cleanup. */
export interface WizardDraft extends StoredSale, DraftRevision {
  currentStep: number;
}

type Seed = Partial<WizardData> & WizardLaunchSeed;

const AUTOSAVE_DELAY_MS = 1500;

/** A sale that was not saved before: empty, from a link, or from an approved request. */
function newSale(payment: PaymentType | null, seed: Seed | undefined, customerId: string | undefined): SaleState {
  const draft = fromStored({
    vehicleId: seed?.vehicleId ?? "",
    vehiclePrice: seed?.vehiclePrice ?? 0,
    desiredProfit: seed?.desiredProfit ?? 0,
    downPayment: seed?.downPayment ?? 0,
    termMonths: seed?.termMonths ?? DEFAULT_TERM_MONTHS,
    selectedCompanyId: seed?.selectedCompanyId,
    manualProfitRate: seed?.manualProfitRate,
    manualInsuranceRate: seed?.manualInsuranceRate,
    manualExecutionCommission: seed?.manualExecutionCommission,
    manualExecutionFees: seed?.manualExecutionFees,
    manualIncludesCommissionInDebt: seed?.manualIncludesCommissionInDebt,
    leadId: seed?.leadId,
  });
  return {
    draft: payment === "CASH" ? saleDraftReducer(draft, { type: "clearFinance" }) : draft,
    payment,
    customerId: customerId ?? null,
  };
}

/**
 * The new sale, in four steps. A person has one saved sale, so whatever opened
 * the wizard, an unfinished one is asked about before anything can replace it.
 */
export function SalesWizard({ paymentType, onClose, initialDraft, resumeDraft, initialCustomerId }: Readonly<{
  /** Chosen before opening (a link that names it), or null. */
  paymentType: PaymentType | null;
  onClose: () => void;
  /** First values from a link or an approved request. */
  initialDraft?: Seed;
  /** The unfinished sale, when the person already chose to carry on with it. */
  resumeDraft?: WizardDraft;
  /** The customer a link names. */
  initialCustomerId?: string;
}>) {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const cleanup = useDraftCleanup(activeOrgId);
  const [opening, setOpening] = useState<SaleState | null>(() => (resumeDraft ? openStored(resumeDraft) : null));
  const saved = useQuery(api.wizardDrafts.getMyDraft, activeOrgId && !opening ? { orgId: activeOrgId } : "skip");
  const [carriedOn, setCarriedOn] = useState(!!resumeDraft);
  const discardTarget = useRef<DraftRevision | undefined>(undefined);
  const [revision, setRevision] = useState<DraftRevision | undefined>(
    () => resumeDraft ? { id: resumeDraft.id, savedAt: resumeDraft.savedAt } : undefined,
  );

  if (opening)
    return (
      <SaleInProgress
        opening={opening}
        openedRevision={revision}
        seed={carriedOn ? undefined : initialDraft?.sourceLikeVehicle}
        unpricedLink={carriedOn || initialDraft?.vehiclePrice !== undefined ? undefined : initialDraft?.vehicleId}
        onClose={onClose}
      />
    );

  const startNew = () => setOpening(newSale(paymentType, initialDraft, initialCustomerId));
  const unfinished = saved && {
    paymentType: saved.paymentType,
    wizardData: saved.wizardData as WizardData,
    selectedCustomerId: saved.selectedCustomerId ?? null,
  };
  if (saved && unfinished && hasContent(unfinished))
    return (
      <WizardFrame title={t("WizTitleUnfinished")} onClose={onClose} closeDisabled={cleanup.state === "clearing"}>
        <div data-testid="unfinished-sale" className={cn(panel, "p-5")}>
          <p className="text-lg font-extrabold">{draftWords(unfinished, t, (amount) => money.format(amount)).join(" · ")}</p>
          <p className="mt-1 text-muted-foreground">{t("WizStartAgainNote")}</p>
          {cleanup.state === "failed" && <p role="alert" className="mt-2 text-destructive">{t("WizDiscardFailed")}</p>}
          {cleanup.state === "changed" && <p role="status" className="mt-2">{t("QuoDraftMoved")}</p>}
        </div>
        <StepFooter
          onBack={async () => {
            discardTarget.current ??= { id: saved._id, savedAt: saved.savedAt };
            const result = await cleanup.discard(discardTarget.current);
            if (result === "cleared") startNew();
            if (result === "changed") discardTarget.current = undefined;
          }}
          back={t(cleanup.state === "clearing" ? "Loading" : "WizStartAgain")}
          backDisabled={cleanup.state === "clearing"}
          disabled={cleanup.state === "clearing"}
          onNext={() => {
            setCarriedOn(true);
            setRevision({ id: saved._id, savedAt: saved.savedAt });
            setOpening(openStored(unfinished));
          }}
          next={t("WizCarryOn")}
        />
      </WizardFrame>
    );

  // Nothing to ask about: open during this render, so an empty page never flashes.
  if (saved !== undefined) startNew();
  return (
    <WizardFrame title={t("ShowNewSale")} onClose={onClose}>
      <BoardSkeleton label={t("Loading")} />
    </WizardFrame>
  );
}

type FinishedQuote = {
  quoteId: Id<"quotes">;
  selectedVehicle?: Doc<"vehicles">;
  selectedVehicles?: Array<{ vehicle: Doc<"vehicles">; unitPrice: number }>;
  selectedCompany?: Doc<"financeCompanies">;
  selectedResult: any;
};
/** The ready page keeps what the quote was made with, whatever changes after. */
type ReadyQuote = FinishedQuote & {
  paymentType: PaymentType;
  wizardData: WizardData;
  customer: Doc<"customers">;
  revision: HeldRevision;
};

/** The customer is held by id and the record is read. An id that cannot be read selects nobody. */
function useSaleCustomer(openedWith: string | null) {
  const [customerId, setCustomerId] = useState(openedWith);
  const [record, setRecord] = useState<Doc<"customers"> | null>(null);
  // The id stays on the sale, so the saved draft keeps it: the cause is not known here and may pass.
  const [unreadableId, setUnreadableId] = useState<string | null>(null);
  const unavailable = !!customerId && customerId === unreadableId;
  const customer = !unavailable && record && record._id === customerId ? record : null;
  const markUnreadable = useCallback(() => setUnreadableId(customerId), [customerId]);
  let state: LiveFacts["customer"] = "none";
  if (customer) state = "ready";
  else if (unavailable) state = "unavailable";
  else if (customerId) state = "pending";
  return {
    customerId,
    customer,
    state,
    setRecord,
    select: (chosen: Doc<"customers"> | null) => {
      if ((chosen?._id ?? null) === customerId && !unavailable) return;
      setRecord(null);
      setCustomerId(chosen?._id ?? null);
      setUnreadableId(null);
    },
    markUnreadable,
  };
}

function SaleInProgress({ opening, openedRevision, seed: openedSeed, unpricedLink, onClose }: Readonly<{
  opening: SaleState;
  openedRevision: DraftRevision | undefined;
  seed: WizardLaunchSeed["sourceLikeVehicle"];
  unpricedLink?: string;
  onClose: () => void;
}>) {
  const { activeOrgId: orgId } = useOrg();
  const { t } = useLanguage();
  const saveDraft = useMutation(api.wizardDrafts.saveDraft);
  const cleanup = useDraftCleanup(orgId);

  const [draft, dispatch] = useReducer(saleDraftReducer, opening.draft);
  const [payment, setPayment] = useState(opening.payment);
  // Keys locate requests on resume. Only a server-verified grant authorizes a price.
  const [lines, setLines] = useState(() => cashPriceEnabled() ? opening.draft.lines.map(({ vehicleId }) => ({
    vehicleId, lineKey: opening.draft.cashLines?.find(l => l.vehicleId === vehicleId)?.lineKey ?? crypto.randomUUID(),
  })) : undefined);
  function renewLines() {
    if (lines) setLines(draft.lines.map(({ vehicleId }) => ({ vehicleId, lineKey: crypto.randomUUID() })));
  }
  const { customerId, customer, state: customerState, setRecord, select, markUnreadable } = useSaleCustomer(opening.customerId);
  const [seed, setSeed] = useState(openedSeed);
  const [unpricedVehicleId, setUnpricedVehicleId] = useState(unpricedLink);
  const applyAskingPrice = useCallback((action: SaleDraftAction) => {
    setUnpricedVehicleId(undefined);
    dispatch(action);
  }, []);
  // Following a link writes nothing: the first save waits for something the person did.
  const [touched, setTouched] = useState(false);
  const [step, setStep] = useState<WizardStep | null>(null);
  const customerUnavailable = useCallback(() => {
    markUnreadable();
    setStep((now) => (now === 4 ? 3 : now));
  }, [markUnreadable]);
  /** Back from the finance page returns to the question, with the answer kept. */
  const [asking, setAsking] = useState(false);
  const [ready, setReady] = useState<ReadyQuote | null>(null);
  const submission = useQuoteCompletionLock<"QUOTE">();
  const submitting = submission.busy !== null;
  const [pendingSources, setPendingSources] = useState(0);
  const working = submitting || pendingSources > 0;
  const savedRevision = useRef<HeldRevision>(Promise.resolve(openedRevision));

  const sale = useMemo(() => ({
    draft: { ...draft, cashLines: lines }, payment, customerId,
  }), [draft, payment, customerId, lines]);
  const facts = useSaleFacts(orgId, sale, customerState);
  const { types } = facts;
  const progress = readiness(sale, facts);
  const stored = useMemo(() => storedSale(sale, types), [sale, types]);
  const pays = effectivePayment(payment, types);
  const financed = pays === "INSTALLMENT" && !isSeveralCars(draft);

  // The first page is the first unfinished step, once its facts are here (D4).
  if (step === null && progress.settled) {
    setStep(progress.resumeStep);
    if (financed) dispatch({ type: "startFinance" });
  }

  function saveRevision(
    { paymentType, currentStep, wizardData }: ReturnType<typeof storedSale>,
    selectedCustomerId: string | undefined,
  ) {
    if (!orgId) return Promise.resolve(null);
    const previous = savedRevision.current;
    const saved = saveDraft({ orgId, paymentType, currentStep, wizardData, selectedCustomerId });
    // Cleanup can use only the revision written by this wizard or explicitly opened by it.
    savedRevision.current = saved.then((next) => next ?? previous, () => previous);
    return saved;
  }
  const save = () => saveRevision(stored, customerId ?? undefined);
  const autosave = useEffectEvent(save);
  const reportSaveFailure = useEffectEvent(() => toast.error(t("FailedToSave")));
  useEffect(() => {
    if (!orgId || !touched || ready || submitting) return;
    let active = true;
    const timer = setTimeout(() => {
      autosave().catch(() => {
        if (active) reportSaveFailure();
      });
    }, AUTOSAVE_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [orgId, touched, ready, stored, customerId, submitting]);

  function edit(action: SaleDraftAction) {
    if ((action.type === "setLine" && action.index === 0) || (action.type === "setPrice" && action.vehicleId === unpricedVehicleId)) {
      setUnpricedVehicleId(undefined);
    }
    if (lines) {
      const next = saleDraftReducer(draft, action);
      if (next.lines !== draft.lines) {
        setLines(next.lines.map(({ vehicleId, unitPrice }) => {
          const same = draft.lines.some(line => line.vehicleId === vehicleId && line.unitPrice === unitPrice);
          const previous = same && lines.find(line => line.vehicleId === vehicleId);
          return previous || { vehicleId, lineKey: crypto.randomUUID() };
        }));
      }
    }
    setTouched(true);
    dispatch(action);
  }
  function go(to: WizardStep) {
    if (working) return;
    setTouched(true);
    setAsking(false);
    // The dealership may allow only finance, so nobody was asked: finance starts here.
    if (to === 2 && financed) dispatch({ type: "startFinance" });
    setStep(to);
  }
  function choose(chosen: PaymentType) {
    edit({ type: chosen === "CASH" ? "clearFinance" : "startFinance" });
    if (chosen !== pays) renewLines();
    setPayment(chosen);
    setAsking(false);
    if (chosen === "CASH") setStep(3);
  }
  function close() {
    if (working) return;
    // Closing does not wait for the save, but the last edit is not left behind.
    if (touched && !ready) save().catch(() => toast.error(t("FailedToSave")));
    onClose();
  }
  function finish(quote: FinishedQuote) {
    if (!pays || !customer) return;
    const revision = savedRevision.current;
    setReady({ ...quote, paymentType: pays, wizardData: stored.wizardData, customer, revision });
    void cleanup.discard(revision);
  }

  if (ready) {
    const mayClose = cleanup.state === "cleared" || cleanup.state === "changed";
    return (
      <WizardFrame title={t("WizTitleReady")} onClose={onClose} closeDisabled={!mayClose} wide>
        {cleanup.state === "clearing" && <p role="status">{t("WizClearingDraft")}</p>}
        {cleanup.state === "failed" && (
          <div className="mb-4 space-y-2">
            <p role="alert" className="text-destructive">{t("WizQuoteDraftCleanupFailed")}</p>
            <button type="button" className={outlineButton} onClick={() => void cleanup.discard(ready.revision)}>{t("WorkRetry")}</button>
          </div>
        )}
        {cleanup.state === "changed" && <p role="status">{t("WizNewerDraftKept")}</p>}
        <Step4QuoteSuccess
          paymentType={ready.paymentType}
          wizardData={ready.wizardData}
          selectedCustomer={ready.customer}
          quoteId={ready.quoteId}
          selectedVehicle={ready.selectedVehicle}
          selectedVehicles={ready.selectedVehicles}
          selectedCompany={ready.selectedCompany}
          selectedResult={ready.selectedResult}
          onClose={mayClose ? onClose : undefined}
        />
      </WizardFrame>
    );
  }

  const customerRead = orgId && customerId && customerState !== "unavailable" && (
    <MoneySurfaceErrorBoundary
      key={customerId}
      fallback={null}
      onError={customerUnavailable}
    >
      <CustomerRecordRead orgId={orgId} customerId={customerId} onRead={setRecord} onMissing={customerUnavailable} />
    </MoneySurfaceErrorBoundary>
  );

  if (step === null)
    return (
      <WizardFrame title={t("ShowNewSale")} onClose={close}>
        {customerRead}
        <BoardSkeleton label={t("WizChecking")} />
      </WizardFrame>
    );

  const oneType = types?.length === 1;
  const financePage = financed && (!asking || oneType);
  const titles = {
    1: t("WizTitleCar"),
    2: t(financePage ? "WizTitleFinance" : "WizTitlePayment"),
    3: t("WizTitleCustomer"),
    4: t("WizTitleReview"),
  };
  // Cash as the only way to pay leaves nothing to ask at step 2.
  const cashOnly = oneType && pays === "CASH";
  const unfinishedStep = progress.canGenerate ? null : ([1, 2, 3] as const).find((one) => progress.blockers[one]);
  const financeUnavailable = financed && facts.financeFailed && (step === 4 || (step === 2 && financePage));
  const backFromFinance = () => {
    if (oneType) go(1);
    else setAsking(true);
  };

  return (
    <WizardFrame title={titles[step]} step={step} onStep={go} onClose={close} closeDisabled={working} wide={step === 4}>
      {customerRead}
      {step === 1 && (
        <CarStep
          draft={draft}
          dispatch={edit}
          unpricedVehicleId={unpricedVehicleId}
          onAskingPrice={applyAskingPrice}
          payment={pays}
          verdicts={facts.verdicts}
          blocker={progress.blockers[1]}
          seed={seed}
          onSeedUsed={() => setSeed(undefined)}
          onSourcePending={(change) => setPendingSources((count) => count + change)}
          onNext={() => go(cashOnly ? 3 : 2)}
          onLater={close}
        />
      )}
      {financeUnavailable && (
        <>
          <p role="alert" className="text-destructive">{t("WizFinanceReadFailed")}</p>
          <StepFooter
            onBack={step === 4 ? () => go(3) : backFromFinance}
            back={t("Back")}
          />
        </>
      )}
      {step === 2 && !financeUnavailable &&
        (financePage ? (
          <FinanceStep
            draft={draft}
            dispatch={edit}
            verdicts={facts.verdicts}
            blocker={progress.blockers[2]}
            onNext={() => go(3)}
            onBack={backFromFinance}
          />
        ) : (
          <PaymentChoice
            draft={draft}
            payment={pays}
            types={types}
            blocker={progress.blockers[2]}
            onChoose={choose}
            onNext={() => go(3)}
            onBack={() => go(1)}
          />
        ))}
      {step === 3 && (
        <CustomerStep
          approvalBlocked={Boolean(lines && customer && pays === "CASH" && (progress.blockers[1] || progress.blockers[3]))}
          approvals={lines && customer && pays === "CASH" && facts.verdicts.map((verdict, index) =>
            verdict.cashIntent && <PriceApproval key={verdict.cashIntent.lineKey} draft={draft} verdict={verdict} cashLine={index + 1} />
          )}
          customer={customer}
          pending={customerState === "pending"}
          unavailable={customerState === "unavailable"}
          recipientName={draft.recipientName ?? ""}
          onSelect={(chosen) => {
            setTouched(true);
            if (customerId !== chosen?._id) renewLines();
            if (customerId && customerId !== chosen?._id) dispatch({ type: "releaseCustomer" });
            select(chosen);
          }}
          onRecipient={(recipientName) => edit({ type: "setRecipient", recipientName })}
          onNext={() => go(progress.resumeStep)}
          onBack={() => go(cashOnly ? 1 : 2)}
        />
      )}
      {step === 4 && customerState === "pending" && (
        <p aria-busy="true" className="text-muted-foreground">
          {t("Loading")}
        </p>
      )}
      {step === 4 && customer && pays && !financeUnavailable && (
        <Step3Review
          cashPriceRequests={facts.verdicts.flatMap(v => v.cashIntent && v.status === "APPROVED" && v.requestId ? [v.requestId] : [])}
          canChangePayment={financed || (!isSeveralCars(draft) && types?.includes("INSTALLMENT") === true)}
          paymentType={pays}
          wizardData={stored.wizardData}
          selectedCustomer={customer}
          unfinished={unfinishedStep ? { step: unfinishedStep, blocker: progress.blockers[unfinishedStep] } : null}
          onStep={go}
          onBack={() => go(3)}
          submission={submission}
          onSuccess={finish}
        />
      )}
    </WizardFrame>
  );
}
