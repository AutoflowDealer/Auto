import type { WorkflowAction } from "../DealWorkflowAction";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import type { DealCockpitData } from "../DealStagePresentation";
import { isCashDeal } from "./dealPageJourney";
import { counted, fill, known, type T } from "./dealPageText";
import type { MoneyLocale } from "@/lib/moneyDisplay";

/** Who has the step, for each reason this person cannot take it. A reason with no name here names nobody. */
const REASON_TURN: Readonly<Partial<Record<string, string>>> = {
  CreditDecisionNeedsPermission: "DealPageTurnFinancier",
  CashDealApproveNeedsPermission: "DealPageTurnManager",
  CashDealDecisionNeedsPermission: "DealPageTurnManager",
  CashDealOwnDeal: "DealPageTurnManager",
  CashSaleCompletionNeedsPermission: "DealPageTurnManager",
  GapResolutionNeedsPermission: "DealPageTurnManager",
  GapResolutionSelfDeal: "DealPageTurnManager",
  HandoverBlockedNeedsApproval: "DealPageTurnManager",
  FinalizeNeedsPendingDepositRequestResolved: "DealPageTurnManager",
  FinalizeFirstPaymentUnfunded: "DealPageTurnManager",
  ForwardSetOffPendingReason: "DealPageTurnManager",
  ForwardSetOffPendingRequesterReason: "DealPageTurnManager",
  HandoverNeedsPermission: "DealPageTurnSales",
  ExpectedPaymentNeedsPermission: "DealPageTurnSales",
  DocumentsNeedUploader: "DealPageTurnSales",
  FinalizeNeedsPermission: "DealPageTurnAccountant",
  FinalizeForwardPaymentStale: "DealPageTurnAccountant",
  FinalizeForwardPaymentPosting: "DealPageTurnAccountant",
  FinalizeForwardPaymentPostingFailed: "DealPageTurnAccountant",
  FinalizeForwardPaymentReversing: "DealPageTurnAccountant",
  FinalizeForwardPaymentNeedsReview: "DealPageTurnAccountant",
  ForwardNeedsPermission: "DealPageTurnAccountant",
  ForwardNotSettledReason: "DealPageTurnAccountant",
  ForwardReturnedNotSettledReason: "DealPageTurnAccountant",
  ReconciliationNeedsPermission: "DealPageTurnAccountant",
  SupplierSettlementNeedsPermission: "DealPageTurnAccountant",
};

export const reasonTurn = (t: T, reasonKey: string) => t(REASON_TURN[reasonKey] ?? "DealPageTurnBefore");
/** The page's own words for a reason where it has them; otherwise the ones the app already uses. */
export const reasonText = (t: T, reasonKey: string) => known(t, `DealPageWhy_${reasonKey}`) ?? t(reasonKey);

const DAY_MS = 24 * 60 * 60 * 1000;

/** The statuses in which the deal waits on the finance company: for its answer, and after the close for its money. */
const WAITS_ON_FINANCIER: ReadonlySet<string> = new Set(["UNDER_REVIEW", "CLOSED"]);

/** "Waiting for the finance company for 3 days", counted from when the deal began to wait on them. */
export function financierTurn(deal: DealCockpitData, now: number, t: T, locale: MoneyLocale): string {
  const sentAt = deal.timeline
    .filter((entry) => entry.toStatus === deal.status && WAITS_ON_FINANCIER.has(deal.status))
    .reduce<number | null>((latest, { changedAt }) => (changedAt === undefined ? latest : Math.max(latest ?? 0, changedAt)), null);
  const days = sentAt === null ? 0 : Math.floor((now - sentAt) / DAY_MS);
  return days >= 1 ? counted(t, locale, "DealPageWaitingDays", days) : t("DealPageTurnFinancier");
}

/** The served amount a step is about, where the server sent one to this person. */
function stepAmount(actionKey: string, deal: DealCockpitData, summary: FinancialSummaryData | undefined): number | null {
  const money = deal.money;
  if (!money) return null;
  switch (actionKey) {
    case "ResolveGapAction":
      return "shortfall" in money && money.shortfall?.method !== "UNAVAILABLE" ? (money.shortfall?.totalMinor ?? null) : null;
    case "RecordForwardToFinanceCompany":
      return "forward" in money ? money.forward.dueMinor : null;
    case "ConfirmDisbursement":
      return summary?.financier.outstanding.state === "OUTSTANDING" ? summary.financier.outstanding.amountMinor : null;
    case "SettleSupplierAction": {
      const supplier = money.parties.find((party) => party.party === "SUPPLIER");
      return supplier?.position === "OWED_TO_DEALERSHIP" ? supplier.amountMinor : null;
    }
    default:
      return null;
  }
}

/** What a step asks for: one sentence, why, and its button. */
export function stepWords({ action, deal, summary, money, stageTitle, t }: Readonly<{
  action: WorkflowAction;
  deal: DealCockpitData;
  summary: FinancialSummaryData | undefined;
  money: ((minor: number) => string) | undefined;
  /** What is said for an action this build has no sentence for. */
  stageTitle: string;
  t: T;
}>): { title: string; why: string | undefined; label: string } {
  const family = `DealPageDo_${action.actionKey}`;
  // Its own words say that the car is ready. Only the server's answer may say that (`handoverAnswer`), never a step.
  if (action.actionKey === "RegisterHandoverAction") {
    return { title: t("DealPageHandoverPlainTitle"), why: t("DealPageHandoverPlainWhy"), label: t(`${family}_do`) };
  }
  const own = isCashDeal(deal) && known(t, `${family}_cash_title`) ? `${family}_cash` : family;
  const amount = money ? stepAmount(action.actionKey, deal, summary) : null;
  const withAmount = amount !== null && amount > 0 && money ? known(t, `${family}_amount_title`) : undefined;
  return {
    title: withAmount && money && amount !== null
      ? fill(t, `${family}_amount_title`, { amount: money(amount) })
      : (known(t, `${own}_title`) ?? stageTitle),
    why: known(t, `${own}_why`),
    label: known(t, `${own}_do`) ?? t(action.actionKey),
  };
}
