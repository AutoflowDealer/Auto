import { useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useCurrency } from "@/hooks/useCurrency";
import { toast } from "@/components/ui/sonner";
import { buildDealCockpitStageView } from "./dealCockpitStageView";
import type { DealCockpitViewProps } from "./DealCockpitViewProps";
import { DealQuoteDepositReceipts } from "./DealQuoteDepositReceipts";
import { DealRecordedFeedback } from "./DealRecordedFeedback";
import { useDealAdviceCorrection } from "./useDealAdviceCorrection";
import { useDealFinanceDecision } from "./useDealFinanceDecision";
import { useDealMoneyPresentation } from "./useDealMoneyPresentation";
import { useSupplierReceiptAction } from "./useSupplierReceiptAction";
import { buildDealSections } from "./page/buildDealSections";
import { buildNowPanel } from "./page/buildNowPanel";
import { DealFigures } from "./page/DealFigures";
import { DealMoneyCells } from "./page/DealMoneyCells";
import { DealNowPanel } from "./page/DealNowPanel";
import { DealOptionsMenu } from "./page/DealOptionsMenu";
import { DealPageDialogs } from "./page/DealPageDialogs";
import { DealPageHead } from "./page/DealPageHead";
import { DealPageFrame, DealPageLoading, DealPageNotFound } from "./page/DealPageStates";
import { DealPanelExceptions, DEPOSITS_ID } from "./page/DealPanelExceptions";
import { DealSection } from "./page/DealSection";
import { DealSteps } from "./page/DealSteps";
import { dealCorrections } from "./page/dealCorrections";
import { unrecordedCosts } from "./page/dealCostGaps";
import { handoverAnswer, papersAnswer } from "./page/dealHandoverAnswer";
import { dealJourney } from "./page/dealPageJourney";
import { dealMoneyView, dealProfit } from "./page/dealPageMoney";
import { resolveStepAction } from "./page/resolveStepAction";
import { useDealPageClock } from "./page/useDealPageClock";
import { reveal, ROUTE_ID, useDealSections, type DealSectionKey } from "./page/useDealSections";
import { useNextDocumentFocus } from "./page/useNextDocumentFocus";

/** The deal page: where the deal is, what to do now, where the money is, and everything else closed below. */
export function DealCockpitView(
  props: DealCockpitViewProps & Readonly<{ dealNumberLabel: string | null; supplierAdviceDisabled: boolean }>,
) {
  const {
    orgId, deal, stageDeepLink, financeDecision, handoverCosts, financialOverview, workflowAction,
    canCorrectAdvice = false, documentsActionable = true, recordedFeedback,
    depositAwaitingResolution = false, quoteDepositReceipts, unwind, settlementRoute, documents, deposits,
    closingChecklist, supplierAdviceDisabled,
  } = props;
  const { t, locale } = useLanguage();
  const currency = useCurrency();
  const { now } = useDealPageClock();

  // S7: with no container feedback (a plain view), a step's success is said at once.
  const trackStep: NonNullable<typeof recordedFeedback>["track"] =
    recordedFeedback?.track ??
    (async <T,>(run: () => Promise<T>, fallbackKey: string) => {
      const value = await run();
      toast.success(t(fallbackKey));
      return value;
    });
  const recordedStep = recordedFeedback?.recorded ?? null;
  useNextDocumentFocus(recordedStep, deal);
  const sections = useDealSections(deal, stageDeepLink);
  const adviceCorrection = useDealAdviceCorrection(props.onCorrectSettlementAdvice, t);
  const supplierReceiptAction = useSupplierReceiptAction({
    deal,
    orgId,
    callerMaySettleSupplier: props.canSettleSupplier ?? false,
    supplierSettlementHref: props.supplierSettlementHref,
    onRecordSupplierReceipt: props.onRecordSupplierReceipt,
    trackStep,
    t,
  });
  const figures = useDealMoneyPresentation({ deal, currency, locale, pinnedDecisionCurrency: financeDecision?.currency, t });
  const { denominationUnusable, money, factor, discrepancy } = figures;

  // SCRUM-1018: the deposit dialog, opened by "Deposit receipts", by the first-payment choice and by the panel. The last
  // two are offered exactly when that section shows "Record deposit" enabled.
  const [depositDialogQuoteId, setDepositDialogQuoteId] = useState<Id<"quotes">>();
  // The dialog lives inside that section's part: when the part's read fails, neither is offered.
  const [failedReceiptsQuote, setFailedReceiptsQuote] = useState<Id<"quotes">>();
  const offeredQuoteId = quoteDepositReceipts?.canRecord && !quoteDepositReceipts.hasPendingRequest
    ? quoteDepositReceipts.receiptQuoteId
    : undefined;
  const receiptsUnavailable = offeredQuoteId !== undefined && failedReceiptsQuote === quoteDepositReceipts?.quoteId;
  const depositQuoteId = receiptsUnavailable ? undefined : offeredQuoteId;
  const recordCustomerPayment = depositQuoteId ? () => setDepositDialogQuoteId(depositQuoteId) : undefined;
  const [decidingDeposit, setDecidingDeposit] = useState(false);

  const financeActions = useDealFinanceDecision({
    financeDecision,
    currentEconomicsStamp: deal && "economicsStamp" in deal ? deal.economicsStamp : undefined,
    decisionFactor: figures.decisionFactor,
    decisionMoney: figures.decisionMoney,
    trackStep,
    t,
    onRecordShowroomPayment: recordCustomerPayment,
  });

  if (deal === undefined) return <DealPageLoading />;
  if (deal === null) return <DealPageNotFound />;

  const stageView = buildDealCockpitStageView({
    deal,
    activeAppraisalProvider: props.activeAppraisalProvider ?? null,
    requestedStageKey: null,
    closingReadiness: closingChecklist?.readiness,
    routeRecorded: settlementRoute ? settlementRoute.route !== undefined : undefined,
    workflowAction,
    t,
  });
  const { live, allComplete } = stageView;
  const routeOnPanel = stageView.routeBlocksClose && settlementRoute !== undefined;
  const summary = financialOverview?.data?.financialSummary ?? undefined;
  const profit = dealProfit(deal, financialOverview);

  const rows = buildDealSections({
    ...props,
    deal,
    routeOnPanel,
    goTo: sections.goTo,
    financePanel: financeActions.panel,
    moneyRecord: deal.money !== null && !denominationUnusable && (
      <DealFigures
        deal={deal}
        figures={figures}
        view={props}
        showProfit={profit !== "WITHHELD"}
        supplier={supplierReceiptAction}
        locale={locale}
        t={t}
      />
    ),
    depositReceipts: quoteDepositReceipts && (
      <DealQuoteDepositReceipts
        {...quoteDepositReceipts}
        dialogQuoteId={depositDialogQuoteId}
        onDialogQuoteIdChange={setDepositDialogQuoteId}
      />
    ),
    onDepositReceiptsFailed: () => setFailedReceiptsQuote(quoteDepositReceipts?.quoteId),
    profit,
    finished: allComplete,
    summary,
    money,
    denominationUnusable,
    locale,
    t,
  });
  const open = (key: DealSectionKey) => (rows.some((row) => row.key === key) ? () => sections.goTo(key) : undefined);

  const held = summary?.customerPaidToDealer?.totalMinor ?? 0;
  const mayDecideDeposit = deposits?.canResolve === true;
  const panel = buildNowPanel({
    deal,
    live,
    allComplete,
    action: live && workflowAction?.stageKey === live.key
      ? resolveStepAction(workflowAction, {
          financeDialogs: financeActions.openDialog,
          openPapers: documents !== undefined || deal.documents.length > 0 ? open("papers") : undefined,
          settleSupplier: supplierReceiptAction.resolveAction,
        })
      : undefined,
    handover: handoverAnswer(props.handoverDecision),
    papers: papersAnswer(props.handoverDecision),
    closing: {
      asked: closingChecklist !== undefined,
      readiness: closingChecklist?.readiness,
      failed: closingChecklist?.serviceUnavailable === true,
    },
    unwind: unwind?.status.status === "ACTIVE"
      ? { resume: unwind.offered ? () => unwind.onOpenChange(true) : undefined }
      : undefined,
    deposits: {
      waiting: depositAwaitingResolution,
      mayDecide: mayDecideDeposit,
      heldLabel: held > 0 && !denominationUnusable ? money(held) : undefined,
      decide: mayDecideDeposit && !decidingDeposit
        ? () => {
            setDecidingDeposit(true);
            reveal(() => document.getElementById(DEPOSITS_ID));
          }
        : undefined,
    },
    documentsActionable,
    recordCustomerPayment,
    receiptsUnavailable,
    recordInvoice: closingChecklist?.legalInvoice?.onRecord,
    open,
    route: {
      onPanel: routeOnPanel,
      choose: settlementRoute && !routeOnPanel ? () => sections.goTo("finance", ROUTE_ID) : undefined,
    },
    costGaps: unrecordedCosts(handoverCosts, t),
    checkAgain: () => window.location.reload(),
    profit,
    summary,
    money: denominationUnusable ? undefined : money,
    now,
    locale,
    t,
  });

  return (
    <DealPageFrame>
      <DealPageHead
        deal={deal}
        number={props.dealNumberLabel}
        backHref={props.backHref}
        menu={
          <DealOptionsMenu
            number={props.dealNumberLabel}
            corrections={dealCorrections({
              deal, financeDecision, stageCorrection: props.stageCorrection, open: financeActions,
            })}
            forwardCorrection={props.forwardCorrection}
            chequeReturn={props.chequeReturn}
            cancel={props.cancel}
            cashCancel={props.cashCancel}
            cancelHint={props.cancelHint}
            unwind={unwind}
            t={t}
          />
        }
        locale={locale}
        t={t}
      />
      <DealSteps steps={dealJourney(deal)} t={t} />
      <div className="mt-5 empty:hidden">
        <DealRecordedFeedback
          recorded={recordedStep !== null}
          checklistItems={live ? stageView.checklistOf(live) : null}
          live={live}
          otherStage={undefined}
          allComplete={allComplete}
          onDismiss={recordedFeedback?.onDismiss}
          t={t}
        />
      </div>
      <DealNowPanel panel={panel} t={t}>
        <DealPanelExceptions
          deal={deal}
          figures={figures}
          decidingDeposit={decidingDeposit}
          correctAdvice={adviceCorrection.open}
          adviceDisabled={supplierAdviceDisabled}
          settlementRoute={routeOnPanel ? settlementRoute : undefined}
          view={props}
          formatDepositAmount={(amount) => currency.format(amount)}
          t={t}
        />
      </DealNowPanel>
      <DealMoneyCells
        view={dealMoneyView({
          deal,
          overview: financialOverview,
          overviewFailed: props.failedReads?.overview === true,
          denominationUnusable,
          finished: allComplete,
          money,
          t,
        })}
        t={t}
      />
      <div className="mt-10 border-t">
        <h2 className="sr-only">{t("DealPageSections")}</h2>
        {rows.map(({ key, title, summary: line, content }) => (
          <DealSection
            key={key}
            section={key}
            title={title}
            summary={line}
            open={sections.isOpen(key)}
            onToggle={() => sections.toggle(key)}
          >
            {content}
          </DealSection>
        ))}
      </div>

      {supplierReceiptAction.renderDialog(factor, money)}
      {financeActions.dialogs}
      <DealPageDialogs
        orgId={orgId}
        deal={deal}
        gapResolution={props.gapResolution}
        handover={props.handover}
        expectedPayment={props.expectedPayment}
        finalize={props.finalize}
        creditDecision={props.creditDecision}
        handoverEvidence={"handoverEvidence" in deal ? deal.handoverEvidence : undefined}
        profit={summary?.profit}
        factor={factor}
        money={money}
        forwardCorrection={props.forwardCorrection}
        chequeReturn={props.chequeReturn}
        unwind={unwind}
        cancel={props.cancel}
        cashCancel={props.cashCancel}
        disbursement={props.disbursement}
        t={t}
      />
      {adviceCorrection.renderDialog(
        {
          discrepancy,
          discrepancyFactor: figures.discrepancyFactor,
          adviceRecordedLabel: figures.adviceRecordedLabel,
          adviceApprovedLabel: figures.adviceApprovedLabel,
        },
        Boolean(discrepancy && canCorrectAdvice && !supplierAdviceDisabled),
      )}
    </DealPageFrame>
  );
}
