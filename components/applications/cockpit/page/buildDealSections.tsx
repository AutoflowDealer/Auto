import type { ReactNode } from "react";
import type { Locale } from "@/lib/i18n/dictionaries";
import { formatLocalized } from "@/lib/dateLocale";
import { buildDealRecordPanels } from "../buildDealRecordPanels";
import { DealActivityLog } from "../DealActivityLog";
import { DealDocumentsPanel } from "../DealDocumentsPanel";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import { DealActualExpenses } from "../DealMoneyPanel";
import { dealStatusLabelKey, type DealCockpitData } from "../DealStagePresentation";
import { Row, rowList, rowWarning, sectionNote } from "../SectionRows";
import { SettlementRouteControl } from "../SettlementRouteControl";
import { isRenderableMoment, renderMoment } from "../dealCockpitDate";
import { DealPartBoundary } from "./DealPageStates";
import type { DealProfitView } from "./dealPageMoney";
import type { T } from "./dealPageText";
import {
  carSummary, costsSummary, financeSummary, papersSummary, profitSummary, saleCostsSummary, type SectionSummary,
} from "./dealSectionSummaries";
import { closingSection, ROUTE_ID, type DealSectionKey } from "./useDealSections";

export type SectionView = Readonly<{ key: DealSectionKey; title: string; summary: SectionSummary; content: ReactNode }>;

type Input = Pick<
  DealCockpitViewProps,
  | "settlementRoute" | "financingPlan" | "handoverCosts" | "closingChecklist" | "noCostCloseout" | "custody"
  | "custodyMoney" | "documents" | "failedReads" | "invoiceReceipts"
> &
  Readonly<{
    deal: DealCockpitData;
    /** The panel itself asks who the finance company pays, so it is not asked twice. */
    routeOnPanel: boolean;
    goTo: (section: DealSectionKey, elementId?: string) => void;
    financePanel: ReactNode;
    /** Every figure, and how the profit is made up; absent for someone who may not see the deal's money. */
    moneyRecord: ReactNode;
    depositReceipts: ReactNode;
    /** That part's read failed: the dialog it holds cannot be opened from anywhere. */
    onDepositReceiptsFailed: () => void;
    profit: DealProfitView;
    /** Every step of the deal is done. */
    finished: boolean;
    summary: FinancialSummaryData | undefined;
    money: (minor: number) => string;
    denominationUnusable: boolean;
    locale: Locale;
    t: T;
  }>;

const NO_UPLOADS: ReadonlySet<string> = new Set();
const nothing = () => {};

/**
 * A cash sale's costs are already inside the price of the car and the profit, so an empty list there would invite
 * taking them off twice. On a financed deal "nothing recorded yet" is news.
 */
function listedExpenses({ dealKind, money }: DealCockpitData) {
  const expenses = money?.expenses;
  if (!expenses) return undefined;
  return dealKind === "FINANCED" || expenses.lines.length > 0 || expenses.actualTotalMinor !== 0 ? expenses : undefined;
}

/** The closed sections this person has something to read in. One with nothing in it is not listed. */
export function buildDealSections(input: Input): SectionView[] {
  const { deal, settlementRoute, financePanel, profit, summary, money, locale, t } = input;
  const custody = (input.custody?.records?.length ?? 0) > 0 ? input.custody : undefined;
  const costs = readableCosts(input);
  const { vehicleNode, planNode, handoverCostsNode, closingNode, custodyNode } = buildDealRecordPanels({
    deal,
    // The route is asked with the financing, not beside the car.
    routeBlocksClose: true,
    settlementRoute: undefined,
    financingPlan: input.financingPlan,
    handoverCosts: costs,
    closingChecklist: input.closingChecklist,
    noCostCloseout: input.noCostCloseout,
    custody,
    custodyMoney: input.custodyMoney,
    goToPanel: (id) => input.goTo("costs", id),
    money,
    locale,
    t,
  });
  const shownMoney = input.denominationUnusable ? undefined : money;
  const closesWith = closingSection(deal);
  const sections: SectionView[] = [];

  if (input.moneyRecord) {
    sections.push({
      key: "money",
      title: t(typeof profit !== "string" && profit.available ? "DealPageSectionProfit" : "DealPageSectionMoney"),
      summary: profitSummary(profit, input.finished, money, t),
      content: input.moneyRecord,
    });
  }

  const costsClosing = closesWith === "costs" ? closingNode : null;
  const saleExpenses = !input.handoverCosts && shownMoney ? listedExpenses(deal) : undefined;
  const costsFailed = input.failedReads?.costs === true;
  // Costs were asked for and the answer is that this person may not read them: the section says so, nothing more.
  const costsWithheld = input.handoverCosts !== undefined && !costs && !costsFailed;
  if (costs || costsFailed || costsWithheld || saleExpenses || custodyNode || costsClosing) {
    const readable = costs || costsFailed || costsWithheld || saleExpenses;
    let line: SectionSummary = { text: costsWithheld && !costsClosing ? "" : t("DealPageBeforeCloseSummary") };
    if (costsFailed) line = { text: t("DealPagePartFailed"), missing: true };
    else if (costs) line = costsSummary(costs, t, locale);
    else if (saleExpenses && shownMoney) line = saleCostsSummary(saleExpenses, shownMoney, t, locale);
    sections.push({
      key: "costs",
      title: t(readable ? "DealPageSectionCosts" : "DealPageSectionBeforeClose"),
      summary: line,
      content: (
        <>
          {costsFailed && <p role="alert" className={rowWarning}>{t("DealPagePartFailed")}</p>}
          {input.failedReads?.costNames && <p role="alert" className={rowWarning}>{t("DealPageButtonsOff")}</p>}
          {!costsFailed && handoverCostsNode}
          {costsWithheld && (
            <p className={sectionNote} data-testid="deal-handover-costs">{t("HandoverCostsUnavailable")}</p>
          )}
          {saleExpenses && shownMoney && <DealActualExpenses expenses={saleExpenses} money={shownMoney} t={t} />}
          {custodyNode}
          {costsClosing}
        </>
      ),
    });
  }

  const financeClosing = closesWith === "finance" ? closingNode : null;
  const routeNode = settlementRoute && !input.routeOnPanel && (
    <div id={ROUTE_ID}>
      <SettlementRouteControl
        route={settlementRoute.route}
        canSettleDirectToSupplier={settlementRoute.canSettleDirectToSupplier}
        directRouteRefusal={settlementRoute.directRouteRefusal}
        supplierName={settlementRoute.supplierName}
        disabled={settlementRoute.locked}
        t={t}
        onChoose={settlementRoute.onChoose}
      />
    </div>
  );
  const financeFailed = input.failedReads?.finance === true;
  if (financePanel || planNode || routeNode || financeClosing || financeFailed) {
    sections.push({
      key: "finance",
      title: t("DealPageSectionFinance"),
      summary: financeFailed
        ? { text: t("DealPagePartFailed"), missing: true }
        : financeSummary(deal, summary, shownMoney, t),
      content: (
        <>
          {financeFailed && <p role="alert" className={rowWarning}>{t("DealPagePartFailed")}</p>}
          {routeNode}{financePanel}{planNode}{financeClosing}
        </>
      ),
    });
  }

  sections.push({
    key: "car",
    title: t("DealPageSectionCar"),
    summary: carSummary(deal, t),
    content: <>{vehicleNode}<People deal={deal} locale={locale} t={t} /></>,
  });

  const documentsNode = documents(input);
  if (input.depositReceipts || documentsNode || input.invoiceReceipts) {
    sections.push({
      key: "papers",
      title: t("DealPageSectionPapers"),
      summary: papersSummary(deal.documents, t, locale),
      content: (
        <>
          {input.depositReceipts && (
            <DealPartBoundary onFailure={input.onDepositReceiptsFailed}>{input.depositReceipts}</DealPartBoundary>
          )}
          {documentsNode}
          {input.invoiceReceipts && <DealPartBoundary>{input.invoiceReceipts}</DealPartBoundary>}
        </>
      ),
    });
  }

  sections.push({
    key: "log",
    title: t("DealPageSectionLog"),
    summary: { text: t("DealPageLogSummary") },
    content: (
      <DealActivityLog
        entries={deal.timeline}
        formatMoment={(moment) =>
          isRenderableMoment(moment) ? formatLocalized(moment, "d MMM yyyy HH:mm", locale) : null
        }
        statusLabel={(status) => t(dealStatusLabelKey(status))}
        t={t}
      />
    ),
  });
  return sections;
}

/** The recorded costs, or nothing for someone who may not read them: no panel, total or button is drawn for them. */
function readableCosts({ handoverCosts, failedReads }: Input) {
  if (!handoverCosts || failedReads?.costs) return undefined;
  return handoverCosts.loading || handoverCosts.costs ? handoverCosts : undefined;
}

function documents({ deal, documents: wired, failedReads, t }: Input): ReactNode {
  if (!wired && deal.documents.length === 0) return null;
  return (
    <>
      {failedReads?.documents && <p role="alert" className={rowWarning}>{t("DealPagePartFailed")}</p>}
      <DealDocumentsPanel
        documents={wired?.items}
        history={wired?.history}
        checklist={deal.documents}
        canUpload={wired?.canUpload ?? false}
        canVerify={wired?.canVerify ?? false}
        uploadingRuleIds={wired?.uploadingRuleIds ?? NO_UPLOADS}
        t={t}
        onUpload={wired?.onUpload ?? nothing}
        onVerify={wired?.onVerify ?? nothing}
      />
    </>
  );
}

function People({ deal, locale, t }: Readonly<{ deal: DealCockpitData; locale: Locale; t: T }>) {
  const facts: [string, ReactNode][] = [];
  if (deal.customer?.name) facts.push(["Customer", <bdi key="name">{deal.customer.name}</bdi>]);
  if (deal.customer?.phone) facts.push(["DealPagePhone", <bdi key="phone" dir="ltr">{deal.customer.phone}</bdi>]);
  if (deal.salespersonName) facts.push(["DealPageSalesperson", <bdi key="seller">{deal.salespersonName}</bdi>]);
  facts.push(["DealPageOpenedOn", <bdi key="opened">{renderMoment(deal.createdAt, "d MMMM yyyy", locale)}</bdi>]);
  return (
    <dl className={rowList}>
      {facts.map(([label, value]) => <Row key={label} label={t(label)}>{value}</Row>)}
    </dl>
  );
}
