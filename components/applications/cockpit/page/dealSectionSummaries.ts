import type { MoneyLocale } from "@/lib/moneyDisplay";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import { isFinishedStageState, type DealCockpitData } from "../DealStagePresentation";
import { gapsInWords, unrecordedCosts } from "./dealCostGaps";
import { isPaperMissing } from "./dealMissingItems";
import { profitStanding, type DealProfitView } from "./dealPageMoney";
import { isAwaitingApproval } from "./dealPageJourney";
import { counted, fill, isolated, type T } from "./dealPageText";

/** The one line beside a closed section. `missing` marks something somebody still has to do there. */
export type SectionSummary = Readonly<{ text: string; missing?: boolean }>;

const PAID: ReadonlySet<string | undefined> = new Set(["PAID_CUSTODY", "PAID_DIRECT", "ZERO_ACTUAL"]);

export function costsSummary(
  panel: NonNullable<DealCockpitViewProps["handoverCosts"]>,
  t: T,
  locale: MoneyLocale,
): SectionSummary {
  const { costs, loading } = panel;
  if (loading) return { text: t("DealPageChecking") };
  if (!costs) return { text: t("DealPagePartFailed") };
  const gaps = unrecordedCosts(panel, t);
  if (gaps.length > 0) return { text: gapsInWords(gaps, t, locale), missing: true };
  if (!costs.summary) return { text: t("DealPageCostsUnreadable"), missing: true };
  const currency = costs.lines[0]?.currency;
  if (costs.summary.lineCount === 0 || currency === undefined) return { text: t("DealPageCostsNone") };
  const allPaid = costs.lines.every((line) => PAID.has(line.handoverPayment));
  return {
    text: fill(t, allPaid ? "DealPageCostsAllPaid" : "DealPageCostsSoFar", {
      amount: panel.money(costs.summary.actualTotalMinor, currency),
    }),
  };
}

/** A sale with no application keeps its costs on the car; the few recorded on the deal itself are listed. */
export function saleCostsSummary(
  expenses: NonNullable<DealCockpitData["money"]>["expenses"],
  money: (minor: number) => string,
  t: T,
  locale: MoneyLocale,
): SectionSummary {
  if (expenses.awaitingActuals > 0) {
    // The server says how many here, not which.
    return { text: counted(t, locale, "DealPageCostsMissing", expenses.awaitingActuals), missing: true };
  }
  if (expenses.lines.length === 0) return { text: t("DealPageCostsNone") };
  return { text: fill(t, "DealPageCostsSoFar", { amount: money(expenses.actualTotalMinor) }) };
}

/** Only a profit the books hold on a finished deal is what is left "after everything". Any other says what it is. */
export function profitSummary(
  profit: DealProfitView,
  finished: boolean,
  money: (minor: number) => string,
  t: T,
): SectionSummary {
  if (typeof profit === "string" || !profit.available) return { text: t("DealPageMoneySummary") };
  const standing = profitStanding(profit, finished);
  if (standing === "DealPageProfitFinal") {
    return { text: fill(t, "DealPageAfterEverything", { amount: money(profit.amountMinor) }) };
  }
  const key = profit.amountMinor < 0 ? "DealPageFinishedLossStanding" : "DealPageFinishedProfitStanding";
  return { text: fill(t, key, { amount: money(Math.abs(profit.amountMinor)), standing: t(standing) }) };
}

export function financeSummary(
  deal: DealCockpitData,
  summary: FinancialSummaryData | undefined,
  money: ((minor: number) => string) | undefined,
  t: T,
): SectionSummary {
  if ("supplierSettlementRouteRequired" in deal && deal.supplierSettlementRouteRequired) {
    return { text: t("DealPageRouteMissing"), missing: true };
  }
  const approved = summary?.approvedPurchaseAmountMinor ?? null;
  if (approved !== null && money) return { text: fill(t, "DealPageApprovedFor", { amount: money(approved) }) };
  if (deal.status === "REJECTED") return { text: t("DealPageFinancierRejected") };
  return { text: t(isAwaitingApproval(deal) ? "DealPageNoApprovalYet" : "DealPageApproved") };
}

export function carSummary(deal: DealCockpitData, t: T): SectionSummary {
  if (deal.money === null && deal.customerInvoiceState === "OPEN") return { text: t("DealPageCustomerInvoiceOpen") };
  const handover = deal.stages.find((stage) => stage.key === "HANDOVER");
  if (handover && isFinishedStageState(handover.state)) return { text: t("DealPageCarDelivered") };
  if (!deal.vehicle?.consigned) return { text: t("DealPageCarHere") };
  const owner = deal.vehicle.supplierName;
  return { text: owner ? fill(t, "DealPageCarConsigned", { name: isolated(owner) }) : t("DealPageCarConsignedUnnamed") };
}

export function papersSummary(documents: DealCockpitData["documents"], t: T, locale: MoneyLocale): SectionSummary {
  const missing = documents.filter(isPaperMissing).length;
  if (missing > 0) return { text: counted(t, locale, "DealPagePapersMissing", missing), missing: true };
  return { text: t(documents.some((doc) => doc.required) ? "DealPagePapersReady" : "DealPagePapersPlain") };
}
