import type { MoneyLocale } from "@/lib/moneyDisplay";
import type { ClosingReadinessView } from "../DealClosingReadinessList";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import type { DealCockpitData } from "../DealStagePresentation";
import type { SettlementDenominationDetail, WorkflowAction } from "../DealWorkflowAction";
import type { CostGap } from "./dealCostGaps";
import {
  coveredChecks, stopRemedy, stopText, waitingTurn, type HandoverAnswer, type PapersAnswer, type StopCode,
} from "./dealHandoverAnswer";
import { closingItems, costsItem, paperItems, routeItem, type MissingItem, type MissingList, type RowAction } from "./dealMissingItems";
import { profitStanding, type DealProfitView } from "./dealPageMoney";
import { isCashDeal, isDealClosed } from "./dealPageJourney";
import { fill, known, type T } from "./dealPageText";
import { financierTurn, reasonText, reasonTurn, stepWords } from "./dealStepWords";
import type { DealSectionKey } from "./useDealSections";

export type NowPanel = Readonly<{
  tone: "NOW" | "DONE" | "STOPPED";
  turn: string;
  title: string;
  why: readonly string[];
  /** The page's one main button. */
  main?: RowAction | Readonly<{ label: string; href: string }>;
  second?: RowAction;
  /** A figure in a currency the page cannot spell, under the reason it withholds the step for. */
  denomination?: SettlementDenominationDetail;
  lists: readonly MissingList[];
}>;

export type NowPanelInput = Readonly<{
  deal: DealCockpitData;
  live: DealCockpitData["stages"][number] | undefined;
  allComplete: boolean;
  /** The step's action with its button already resolved: no `onStart` means nothing opens it here. */
  action: WorkflowAction | undefined;
  handover: HandoverAnswer;
  papers: PapersAnswer;
  /** `asked` is false for someone who may not read the closing checks. */
  closing: Readonly<{ asked: boolean; readiness: ClosingReadinessView | undefined; failed: boolean }>;
  unwind: Readonly<{ resume?: () => void }> | undefined;
  /** A stopped deal's deposit. `decide` is absent once its form is open. */
  deposits: Readonly<{ waiting: boolean; mayDecide: boolean; heldLabel?: string; decide?: () => void }>;
  /** This person can do something about the missing papers. */
  documentsActionable: boolean;
  recordCustomerPayment?: () => void;
  /** The deposit receipts could not be read, so nothing opens the dialog that records a payment. */
  receiptsUnavailable?: boolean;
  recordInvoice?: () => void;
  /** Opens a section, for one that is on the page. */
  open: (section: DealSectionKey) => (() => void) | undefined;
  /** Who the finance company pays: asked on the panel itself while it stops the close, otherwise behind `choose`. */
  route: Readonly<{ onPanel: boolean; choose?: () => void }>;
  /** Costs the deal expects that have no recorded amount. */
  costGaps: readonly CostGap[];
  checkAgain: () => void;
  profit: DealProfitView;
  summary: FinancialSummaryData | undefined;
  /** Absent when the figures cannot be spelled. */
  money: ((minor: number) => string) | undefined;
  now: number;
  locale: MoneyLocale;
  t: T;
}>;

const PAPER_STAGES: ReadonlySet<string> = new Set(["APPLICATION", "CREDIT_DECISION", "DELIVERY_ACTIONS"]);
type Main = Pick<NowPanel, "turn" | "title" | "why" | "main" | "second" | "denomination">;

const list = (id: string, title: string, items: readonly MissingItem[]): MissingList[] =>
  items.length > 0 ? [{ id, title, items }] : [];

function stageTitle({ live, deal, t }: NowPanelInput): string {
  if (!live) return t("DealPageAt_other");
  if (live.key === "SETTLEMENT" && isDealClosed(deal)) return t("DealPageAt_SETTLEMENT_closed");
  return known(t, `DealPageAt_${live.key}`) ?? t("DealPageAt_other");
}

/** The step as the page's own model of the deal gives it. */
function plainStep(input: NowPanelInput): Main {
  const { action, deal, live, summary, money, now, locale, t } = input;
  const at = stageTitle(input);
  const financierHasIt = live?.key === "CREDIT_DECISION" && deal.status === "UNDER_REVIEW";
  if (!action) {
    const blocker = live?.blocker ? known(t, `Blocker${live.blocker}`) : undefined;
    const waitsForThem = live?.authority === "MIRROR" && live.key !== "APPRAISAL";
    const papers = live?.blocker === "DocumentsIncomplete" && input.documentsActionable ? input.open("papers") : undefined;
    return {
      main: papers && { label: t("DealPageDo_CompleteDocumentsAction_do"), onPress: papers },
      turn: financierHasIt || waitsForThem ? financierTurn(deal, now, t, locale) : t("DealPageTurnBefore"),
      title: at,
      why: blocker ? [blocker] : [],
    };
  }
  const words = stepWords({ action, deal, summary, money, stageTitle: at, t });
  const reason = action.unavailableReasonKey;
  // Recording the money is ours, but nothing can be recorded until the finance company sends it.
  const owesUs = action.actionKey === "ConfirmDisbursement";
  const second = action.secondary && {
    label: known(t, `DealPageDo_${action.secondary.actionKey}_do`) ?? t(action.secondary.actionKey),
    onPress: action.secondary.onStart,
  };
  if (reason === undefined) {
    return {
      turn: owesUs || (financierHasIt && action.actionKey === "RecordCreditDecisionAction")
        ? financierTurn(deal, now, t, locale)
        : t("DealPageTurnYou"),
      title: words.title,
      why: words.why ? [words.why] : [],
      main: action.onStart && { label: words.label, onPress: action.onStart },
      second,
    };
  }
  const why = [reasonText(t, reason)];
  if (!action.unavailableLink && action.unavailableNoteKey) why.push(t(action.unavailableNoteKey));
  return {
    turn: financierHasIt || owesUs ? financierTurn(deal, now, t, locale) : reasonTurn(t, reason),
    // Asking for a settlement nobody can record here would be a dead end: say only that something is open.
    title: action.actionKey === "SettleSupplierAction" ? at : words.title,
    why,
    main: action.unavailableLink && { label: t(action.unavailableLink.labelKey), href: action.unavailableLink.href },
    second,
    denomination: action.unavailableDetail,
  };
}

function remedyFor(code: StopCode, input: NowPanelInput): RowAction | undefined {
  const { open, recordCustomerPayment, receiptsUnavailable, t } = input;
  const remedy = stopRemedy(code);
  if (remedy === undefined) return undefined;
  if (remedy === "CUSTOMER_PAYMENT" && receiptsUnavailable) {
    const papers = open("papers");
    return papers && { label: t("DealPageSectionPapers"), onPress: papers };
  }
  if (remedy === "CUSTOMER_PAYMENT" && recordCustomerPayment) {
    return { label: t("DealPageRecordCustomerPayment"), onPress: recordCustomerPayment };
  }
  if (remedy === "PAPERS") {
    const papers = open("papers");
    return papers && { label: t("DealPageDo_CompleteDocumentsAction_do"), onPress: papers };
  }
  const finance = open("finance");
  return finance && { label: t("DealPageOpenFinance"), onPress: finance, opensOnly: true };
}

/** A main button does the step. One that only shows a section would promise what nobody can do from there. */
const doesTheStep = (action: RowAction | undefined) => (action?.opensOnly ? undefined : action);

const checkDidNotFinish = ({ checkAgain, t }: NowPanelInput, title: string): Main => ({
  turn: t("DealPageTurnUnsure"),
  title: t(title),
  why: [t("DealPageHandoverUnknownWhy")],
  main: { label: t("DealPageCheckAgain"), onPress: checkAgain },
});

/**
 * The customer's documents, when the server's answer is about them. The button that does that step comes from the
 * server's `DO` only, so while the deal waits for its documents and the answer is loading or failed, it is not offered.
 * Nothing on a deal the server does not answer for, or at the handover without an answer: the other step shows.
 */
function papersStep(input: NowPanelInput): Main | null {
  const { papers, action, open, t } = input;
  switch (papers.kind) {
    case "DO": {
      const own = action?.actionKey === "CompleteDocumentsAction" ? action : undefined;
      // The page knows why this person cannot do it (the server does not look at the read): the other step says so.
      if (own?.unavailableReasonKey !== undefined) return null;
      const onPress = own?.onStart ?? open("papers");
      return {
        turn: t("DealPageTurnYou"),
        title: t("DealPageDo_CompleteDocumentsAction_title"),
        why: [t("DealPageDo_CompleteDocumentsAction_why")],
        main: onPress && { label: t("DealPageDo_CompleteDocumentsAction_do"), onPress },
      };
    }
    case "WAIT":
      return {
        turn: waitingTurn(t, papers.waitingOn),
        title: t(papers.waitingOn === "DOCUMENT_VERIFIER" ? "DealPagePapersToCheckTitle" : "DealPageAt_DELIVERY_ACTIONS"),
        why: [t("DealPageNothingFromYou")],
      };
    case "UNKNOWN":
      return checkDidNotFinish(input, "DealPagePapersUnknownTitle");
    case "CLOSE_HELD": {
      const own = action?.actionKey === "CompleteDocumentsAction" ? action : undefined;
      const onPress = papers.offerPapers && own?.unavailableReasonKey === undefined
        ? own?.onStart ?? open("papers")
        : undefined;
      return {
        turn: waitingTurn(t, papers.waitingOn),
        title: t("DealPageCannotCloseYet"),
        why: [t("DealPageStop_REQUIRED_DOCUMENTS_INCOMPLETE")],
        main: onPress && { label: t("DealPageDo_CompleteDocumentsAction_do"), onPress },
      };
    }
    case "CLOSE_UNKNOWN":
      return checkDidNotFinish(input, "DealPageCloseUnknownTitle");
    case "UNCHECKED":
      // At the handover, `handoverStep` speaks for a missing answer.
      if (input.live?.key !== "DELIVERY_ACTIONS") return null;
      return papers.because === "LOADING"
        ? { turn: t("DealPageTurnChecking"), title: t("DealPageAt_DELIVERY_ACTIONS"), why: [] }
        : checkDidNotFinish(input, "DealPagePapersUnknownTitle");
    case "NOT_COVERED":
      return null;
  }
}

/** The handover. The server's answer decides it; without one, the page never says that the car is ready. */
function handoverStep(input: NowPanelInput): Main {
  const { handover, action, deal, summary, money, t } = input;
  const plain = plainStep(input);
  // Before the approval a cash deal's rail already points at the handover, with the approval as its step.
  if (action && action.actionKey !== "RegisterHandoverAction") return plain;
  switch (handover.kind) {
    case "READY":
      return action?.onStart
        ? { ...plain, turn: t("DealPageTurnYou"), title: t("DealPageDo_RegisterHandoverAction_title"),
            why: [t("DealPageDo_RegisterHandoverAction_why")],
            main: { label: t("DealPageDo_RegisterHandoverAction_do"), onPress: action.onStart } }
        : plain;
    case "STOPPED": {
      if (handover.waitingOn === "HANDOVER_STAFF") {
        return { turn: waitingTurn(t, "HANDOVER_STAFF"), title: t("DealPageAt_HANDOVER"), why: [t("DealPageWhy_HandoverNeedsPermission")] };
      }
      const [first] = handover.stops;
      // The dialog that records the payment is in a part that could not be read: say why there is no button for it.
      const noDialog = input.receiptsUnavailable && first && stopRemedy(first) === "CUSTOMER_PAYMENT";
      return {
        turn: waitingTurn(t, handover.waitingOn),
        title: t("DealPageDoNotHandOver"),
        why: first ? [stopText(t, first, { deal, summary, money }), ...(noDialog ? [t("DealPagePartFailed")] : [])] : [],
        main: first && doesTheStep(remedyFor(first, input)),
      };
    }
    case "UNKNOWN":
      return checkDidNotFinish(input, "DealPageHandoverUnknownTitle");
    case "UNCHECKED":
      if (action?.unavailableReasonKey !== undefined) return { ...plain, title: t("DealPageAt_HANDOVER") };
      // Nothing was checked, so the handover is not offered: the main button asks again.
      return handover.because === "LOADING"
        ? { turn: t("DealPageTurnChecking"), title: t("DealPageHandoverCheckingTitle"), why: [t("DealPageHandoverCheckingWhy")] }
        : checkDidNotFinish(input, "DealPageHandoverUncheckedTitle");
    case "NOT_COVERED":
      if (action?.unavailableReasonKey !== undefined) return { ...plain, title: t("DealPageAt_HANDOVER") };
      return action
        ? { ...plain, title: t("DealPageHandoverPlainTitle"), why: [t("DealPageHandoverPlainWhy")] }
        : plain;
  }
}

/** The close, on a deal whose handover is recorded. */
function closingStep(input: NowPanelInput, rows: readonly MissingItem[]): Main {
  const { action, closing, t } = input;
  const plain = plainStep(input);
  if (!action) {
    const checking = closing.asked && !closing.failed && closing.readiness === undefined;
    return checking ? { ...plain, turn: t("DealPageTurnChecking") } : plain;
  }
  if (action.actionKey !== "FinalizeDealAction") return plain;
  switch (action.unavailableReasonKey) {
    case undefined:
      return plain;
    case "FinalizeWaitsForReadiness":
      return checkDidNotFinish(input, "DealPageCloseUnknownTitle");
    case "FinalizeNeedsClosingReadiness": {
      const next = rows.find((row) => !row.done && doesTheStep(row.action));
      return { turn: t("DealPageTurnBefore"), title: t("DealPageCannotCloseYet"), why: [t("DealPageCannotCloseWhy")], main: next?.action };
    }
    case "FinalizeNeedsPermission":
      return closing.readiness?.state === "READY"
        ? { ...plain, title: t("DealPageReadyForAccountant"), why: [t("DealPageNothingFromYou")] }
        : { ...plain, title: t("DealPageAccountantCloses") };
    default:
      return { ...plain, title: t("DealPageCannotCloseYet") };
  }
}

/** A closed deal that is still owed money by its customer. */
function customerOwes(input: NowPanelInput): Main | null {
  const { deal, live, action, open, money, t } = input;
  if (live?.key !== "SETTLEMENT" || !isDealClosed(deal) || deal.customerInvoiceState !== "OPEN") return null;
  if (action && action.unavailableReasonKey === undefined) return null;
  const owed = deal.money?.customerInvoice.outstandingMinor ?? null;
  // The invoice's receipts are kept from someone who may not see the deal's money.
  const papers = deal.money === null ? undefined : open("papers");
  return {
    turn: t("DealPageTurnCustomer"),
    title: owed !== null && money
      ? fill(t, "DealPageAt_SETTLEMENT_customer", { amount: money(owed) })
      : t("DealPageAt_SETTLEMENT_closed"),
    why: [t("DealPageCustomerInvoiceOpen")],
    main: papers && { label: t("DealPageRecordCustomerPayment"), onPress: papers },
  };
}

function stoppedPanel({ deal, deposits, t }: NowPanelInput): NowPanel {
  const titles: Partial<Record<string, string>> = {
    REJECTED: isCashDeal(deal) ? "DealPageRejectedCashTitle" : "DealPageRejectedTitle",
    CANCELLED: "DealPageCancelledTitle",
  };
  let why = t("DealPageStoppedNothingLeft");
  if (deposits.waiting) {
    why = deposits.heldLabel ? fill(t, "DealPageStoppedWithDepositOf", { amount: deposits.heldLabel }) : t("DealPageStoppedWithDeposit");
  }
  let turn = t("DealPageTurnClosedDeal");
  if (deposits.waiting) turn = t(deposits.mayDecide ? "DealPageTurnYou" : "DealPageTurnManager");
  return {
    tone: "STOPPED",
    turn,
    title: t(titles[deal.status] ?? "DealPageStoppedTitle"),
    why: [why],
    main: deposits.waiting && deposits.decide ? { label: t("DealPageDecideDeposit"), onPress: deposits.decide } : undefined,
    lists: [],
  };
}

function finishedPanel({ profit, money, t }: NowPanelInput): NowPanel {
  let title = t("DealPageFinishedTitle");
  const why = [t("DealPageNothingFromYou")];
  if (typeof profit !== "string" && profit.available && money) {
    const standing = profitStanding(profit, true);
    const loss = profit.amountMinor < 0;
    const amount = money(Math.abs(profit.amountMinor));
    // Only a profit the books hold is the deal's headline. Any other is a line that says what it is.
    if (standing === "DealPageProfitFinal") {
      title = fill(t, loss ? "DealPageFinishedLossTitle" : "DealPageFinishedProfitTitle", { amount });
    } else {
      why.unshift(fill(t, loss ? "DealPageFinishedLossStanding" : "DealPageFinishedProfitStanding", { amount, standing: t(standing) }));
    }
  }
  return { tone: "DONE", turn: t("DealPageTurnDone"), title, why, lists: [] };
}

/** What must be true before the sale closes, from the server's own checks. */
function beforeClose(input: NowPanelInput, handedOver: boolean): MissingItem[] {
  const { deal, closing, handover, open, recordInvoice, route, action, costGaps, locale, t } = input;
  const links = { open, recordInvoice };
  const covered = coveredChecks(!handedOver && handover.kind === "STOPPED" ? handover.stops : []);
  const figuresSaid = !handedOver && handover.kind === "STOPPED" && handover.stops.includes("HANDOVER_APPROVAL_FIGURES_UNPOSTABLE");
  // The same excess that stops the handover stops the closing check from giving any verdict: one fact, said once.
  const sameFact = figuresSaid && (closing.readiness?.unavailableReasonCode?.startsWith("EXCESS_") ?? false);
  const checks = closing.asked && !sameFact
    ? closingItems({
        readiness: closing.readiness, failed: closing.failed, covered, beforeHandover: !handedOver, costGaps, links, locale, t,
      })
    : [];
  const items = [...(route.onPanel ? [] : routeItem({ deal, choose: route.choose, t })), ...checks];
  const verdictOnCosts = (closing.readiness?.checks.length ?? 0) > 0;
  if (costGaps.length > 0 && !verdictOnCosts) items.push(costsItem({ gaps: costGaps, links, t, locale }));
  if (handedOver && "expectedPaymentRegistered" in deal && action?.actionKey !== "RegisterExpectedPaymentAction") {
    items.unshift({
      id: "method",
      title: t(isCashDeal(deal) ? "DealPageMethodCash" : "DealPageMethod"),
      done: deal.expectedPaymentRegistered === true,
      detail: deal.expectedPaymentRegistered ? undefined : t("DealPageRowMissing"),
    });
  }
  return items;
}

/** The one panel: whose turn it is, one sentence, why, one main button, and what else is missing. */
export function buildNowPanel(input: NowPanelInput): NowPanel {
  const { deal, live, allComplete, action, handover, unwind, summary, money, t } = input;
  if (unwind) {
    return {
      tone: "NOW",
      turn: t("DealPageTurnUnwinding"),
      title: t("DealPageUnwindingTitle"),
      why: [t("DealPageUnwindingWhy")],
      main: unwind.resume && { label: t("DealPageUnwindResume"), onPress: unwind.resume },
      lists: [],
    };
  }
  if (allComplete) return finishedPanel(input);
  if (!live) return stoppedPanel(input);

  const approvedOpen = deal.status === "APPROVED";
  const atHandover = live.key === "HANDOVER";
  // The papers come right before the handover, and the server may ask for them while the rail already points at it.
  const papersFirst = atHandover || live.key === "DELIVERY_ACTIONS" ? papersStep(input) : null;
  const papersNeeded =
    papersFirst !== null || PAPER_STAGES.has(live.key) || (action?.actionKey.startsWith("CompleteDocuments") ?? false);
  const papers = papersNeeded ? list("papers", t("DealPageListPapers"), paperItems(deal.documents, t)) : [];
  const atClose = live.key === "SETTLEMENT" && !isDealClosed(deal);
  let rows = approvedOpen ? beforeClose(input, atClose) : [];

  let main: Main;
  if (papersFirst) main = papersFirst;
  else if (atHandover) main = handoverStep(input);
  else if (atClose) main = closingStep(input, rows);
  else main = customerOwes(input) ?? plainStep(input);
  // A row whose button became the main one keeps its words and loses the second button.
  rows = rows.map((row) => (row.action !== undefined && row.action === main.main ? { ...row, action: undefined } : row));

  let rowsTitle = "DealPageListBeforeClose";
  if (atHandover && handover.kind === "STOPPED") {
    const others = handover.stops.slice(1).map((code): MissingItem => ({
      id: `stop-${code}`, title: stopText(t, code, { deal, summary, money }), done: false, action: remedyFor(code, input),
    }));
    rows = [...others, ...rows];
    rowsTitle = "DealPageListAlso";
  } else if (rows.every((row) => row.done)) rowsTitle = "DealPageListChecked";
  return { tone: "NOW", ...main, lists: [...papers, ...list("closing", t(rowsTitle), rows)] };
}
