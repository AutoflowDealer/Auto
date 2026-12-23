import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import { profitBlockedReasonKey, type HeadlineProfit } from "../DealProfitPresentation";
import type { DealCockpitData } from "../DealStagePresentation";
import { isAwaitingApproval, isCashDeal, isDealClosed } from "./dealPageJourney";
import { fill, isolated, toName, type T } from "./dealPageText";

/** One figure, or the words that stand where there is none. Never a zero for a figure nobody has. */
export type MoneyCell = Readonly<{
  id: string;
  label: string;
  value: Readonly<{ amount: string } | { word: string }>;
  note?: string;
  /** The money everybody is waiting for. */
  awaited?: boolean;
}>;

export type MoneyView =
  /** There is no figure to draw and nothing to say about it. */
  | Readonly<{ state: "HIDDEN" }>
  /** This person may not see the deal's money, and is told so. An open invoice is a state, not a figure (SCRUM-571). */
  | Readonly<{ state: "WITHHELD"; invoiceOpen: boolean }>
  | Readonly<{ state: "LOADING" | "FAILED" | "UNUSABLE" }>
  | Readonly<{ state: "READY"; cells: readonly MoneyCell[] }>;

export type DealProfitView = HeadlineProfit | "LOADING" | "WITHHELD";

/** The page shows four figures at most. The rest are in the details. */
const MOST_CELLS = 4;
const WITHHELD_REASONS: ReadonlySet<string> = new Set(["CostAccessRequired", "CommissionAccessRequired"]);

/** The deal's one profit: the overview's on a deal with an application, the sale's management net without one. */
export function dealProfit(
  deal: DealCockpitData,
  overview: DealCockpitViewProps["financialOverview"],
): DealProfitView {
  let profit: HeadlineProfit | undefined;
  if (deal.applicationId === null) {
    if (deal.money && "managementNetProfit" in deal.money) profit = deal.money.managementNetProfit;
  } else {
    if (overview?.loading) return "LOADING";
    profit = overview?.data?.financialSummary?.profit;
  }
  if (!profit || (!profit.available && WITHHELD_REASONS.has(profit.reason))) return "WITHHELD";
  return profit;
}

/**
 * Why this person is shown no profit, as a translation key. Nothing while the profit is shown, loading, or unread
 * because the overview failed: a failure is not a refusal.
 */
export function withheldProfitReason(
  deal: DealCockpitData,
  overview: DealCockpitViewProps["financialOverview"],
): string | undefined {
  if (dealProfit(deal, overview) !== "WITHHELD") return undefined;
  if (deal.applicationId !== null && overview?.data === undefined) return undefined;
  let profit: HeadlineProfit | undefined = overview?.data?.financialSummary?.profit;
  if (deal.applicationId === null) {
    profit = deal.money && "managementNetProfit" in deal.money ? deal.money.managementNetProfit : undefined;
  }
  return profitBlockedReasonKey(profit && !profit.available ? profit.reason : "ManagementNetUnavailable");
}

const isStopped = ({ status }: DealCockpitData) => status === "REJECTED" || status === "CANCELLED";

type Context = Readonly<{
  deal: DealCockpitData;
  money: (minor: number) => string;
  t: T;
}>;

function customerCells({ deal, money, t }: Context, summary: FinancialSummaryData | undefined): MoneyCell[] {
  const cells: MoneyCell[] = [];
  const invoice = deal.money?.customerInvoice;
  if (invoice?.state === "OPEN") {
    cells.push({
      id: "customer-owes",
      label: t("DealPageCustomerOwes"),
      value: invoice.outstandingMinor === null ? { word: t("DealPageUnknown") } : { amount: money(invoice.outstandingMinor) },
      note: t("DealPageNotPaidYet"),
      awaited: isDealClosed(deal),
    });
  } else if (invoice?.state === "CLOSED") {
    cells.push({ id: "customer", label: t("DealPageCustomer"), value: { word: t("DealPagePaidAll") } });
  }
  // The deposits the dealership still holds. After the close they have been used, so nothing is held to speak of.
  if (!summary || isDealClosed(deal)) return cells;
  const held = summary.customerPaidToDealer?.totalMinor;
  if (isStopped(deal) && held !== undefined && held > 0) {
    cells.push({
      id: "customer-held",
      label: t("DealPageCustomerDeposit"),
      value: { amount: money(held) },
      note: t("DealPageStillWithUs"),
      awaited: true,
    });
    return cells;
  }
  const first = summary.customerFirstPaymentMinor;
  let note: string | undefined;
  if (first !== null && first > 0) {
    note = held === first ? t("DealPageFirstPaymentWhole") : fill(t, "DealPageFirstPaymentOf", { amount: money(first) });
  }
  let value: MoneyCell["value"];
  if (held === undefined) value = { word: t("DealPageUnknown") };
  else value = held > 0 ? { amount: money(held) } : { word: t("DealPageNothingYet") };
  cells.push({ id: "customer-held", label: t("DealPageHeldFromCustomer"), value, note });
  return cells;
}

function financierCell({ deal, money, t }: Context, summary: FinancialSummaryData): MoneyCell {
  const { outstanding, receivedMinor } = summary.financier;
  // The company pays the whole approved value, the first payment it was sent included. The financed part is a breakdown.
  const approved = summary.approvedPurchaseAmountMinor;
  const label = t("DealPageFinancier");
  const cell = (value: MoneyCell["value"], note?: string): MoneyCell => ({ id: "financier", label, value, note });
  if (deal.status === "REJECTED") return cell({ word: t("DealPageFinancierRejected") }, t("DealPageNoFinancing"));
  if (deal.status === "CANCELLED" && outstanding.state === "NOT_YET_RECEIVABLE") {
    return cell({ word: t("DealPageNoFinancing") });
  }
  switch (outstanding.state) {
    case "OUTSTANDING":
      return {
        id: "financier",
        label: t("DealPageFinancierOwes"),
        value: { amount: money(outstanding.amountMinor) },
        note: t("DealPageNotArrived"),
        awaited: true,
      };
    case "COLLECTED":
      return receivedMinor === null
        ? cell({ word: t("DealPageArrived") })
        : cell({ amount: money(receivedMinor) }, t("DealPageArrived"));
    case "ESTIMATED_PRE_RECEIVABLE":
      return cell({ amount: money(outstanding.amountMinor) }, t("DealPagePaysAfterClose"));
    case "NONE_DIRECT_ROUTE":
      return approved === null
        ? cell({ word: t("DealPagePaysOwner") })
        : cell({ amount: money(approved) }, t("DealPagePaysOwner"));
    case "NOT_YET_RECEIVABLE":
      if (approved !== null) return cell({ amount: money(approved) }, t("DealPageApprovedValue"));
      return isAwaitingApproval(deal)
        ? cell({ word: t("DealPageNotApprovedYet") }, t("DealPageWaitingAnswer"))
        : cell({ word: t("DealPageUnknown") });
    case "ESTIMATE_WITHHELD":
    case "UNKNOWN":
      return cell({ word: t("DealPageUnknown") }, t("DealPageCouldNotRead"));
  }
}

/** What goes between the customer's money and the profit: the payment to the finance company, and the car's owner. */
function otherCells({ deal, money, t }: Context): MoneyCell[] {
  const cells: MoneyCell[] = [];
  const forward = deal.money && "forward" in deal.money ? deal.money.forward : undefined;
  const forwardState = "forward" in deal ? deal.forward?.state : undefined;
  if (forward && forwardState === "DUE" && forward.dueMinor > 0) {
    cells.push({
      id: "forward",
      label: t("DealPageWeOweFinancier"),
      value: { amount: money(forward.dueMinor) },
      note: t("DealPageMustSend"),
    });
  }
  const supplier = deal.money?.parties.find((party) => party.party === "SUPPLIER");
  // A null amount is the cost of the car withheld from this person: the cell is left out, not emptied.
  if (supplier && supplier.amountMinor !== null) {
    const owner = supplier.name || t("DealPageCarOwner");
    const name = isolated(owner);
    if (supplier.position === "DEALERSHIP_OWES") {
      cells.push({
        id: "supplier",
        label: fill(t, "DealPageWeOwe", { name, toName: toName(owner) }),
        value: { amount: money(supplier.amountMinor) },
        note: t("DealPageForTheCar"),
      });
    } else if (supplier.position === "OWED_TO_DEALERSHIP") {
      cells.push({
        id: "supplier",
        label: fill(t, "DealPageOwesUs", { name }),
        value: { amount: money(supplier.amountMinor) },
        note: t("DealPageToCollect"),
        awaited: isDealClosed(deal),
      });
    }
  }
  if (forward && forwardState !== "DUE" && forward.onBooksMinor > 0) {
    cells.push({
      id: "forward",
      label: t("DealPageSentToFinancier"),
      value: { amount: money(forward.onBooksMinor) },
      note: t("DealPageSent"),
    });
  }
  return cells;
}

type AvailableProfit = Extract<HeadlineProfit, { available: true }>;

/** What a profit figure stands on. No journal will ever stand behind an unpostable one, so it is never called final. */
export function profitStanding(profit: AvailableProfit, finished: boolean) {
  if (profit.basis !== "MANAGEMENT_ESTIMATE") return finished ? "DealPageProfitFinal" : "DealPageProfitEstimate";
  return profit.classification === "ACTUAL_UNPOSTABLE" ? "ProfitActualUnpostable" : "DealPageProfitEstimate";
}

function profitCell({ deal, money, t }: Context, profit: DealProfitView, finished: boolean): MoneyCell | null {
  if (typeof profit === "string") return null;
  if (!profit.available) {
    // A stopped deal's profit is not one that is still to come.
    if (isStopped(deal)) return null;
    return {
      id: "profit",
      label: t("DealPageProfit"),
      value: { word: t("DealPageProfitUnknown") },
      note: t("DealPageProfitUnknownWhy"),
    };
  }
  return {
    id: "profit",
    label: t(profit.amountMinor < 0 ? "DealPageLoss" : "DealPageProfit"),
    value: { amount: money(Math.abs(profit.amountMinor)) },
    note: t(profitStanding(profit, finished)),
  };
}

/** "Where is the money?": at most four figures, each one the server sent. Nothing here adds or subtracts. */
export function dealMoneyView({ deal, overview, overviewFailed, denominationUnusable, finished, money, t }: Context &
  Readonly<{
    overview: DealCockpitViewProps["financialOverview"];
    overviewFailed: boolean;
    denominationUnusable: boolean;
    finished: boolean;
  }>): MoneyView {
  // Said before permission is looked at: it carries no figure, and it explains why there are none.
  if (denominationUnusable) return { state: "UNUSABLE" };
  if (deal.money === null) return { state: "WITHHELD", invoiceOpen: deal.customerInvoiceState === "OPEN" };
  if (deal.applicationId !== null) {
    if (overviewFailed) return { state: "FAILED" };
    if (overview?.loading) return { state: "LOADING" };
  }
  const context: Context = { deal, money, t };
  const summary = overview?.data?.financialSummary ?? undefined;
  const cash = isCashDeal(deal);
  const cells = customerCells(context, summary);
  if (cash && summary?.customerSalePrice) {
    cells.unshift({ id: "price", label: t("DealPageSalePrice"), value: { amount: money(summary.customerSalePrice.amountMinor) } });
  }
  if (!cash && summary) cells.push(financierCell(context, summary));
  const profit = profitCell(context, dealProfit(deal, overview), finished);
  const room = MOST_CELLS - (profit ? 1 : 0);
  const shown = [...cells, ...otherCells(context)].slice(0, room);
  if (profit) shown.push(profit);
  return shown.length > 0 ? { state: "READY", cells: shown } : { state: "HIDDEN" };
}
