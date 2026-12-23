import type { ComponentProps } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { DEAL_STAGE_ORDER, type FinancedDealStageKey } from "@/convex/utils/financingEconomics";
import type { DealCockpitView } from "../../DealCockpitView";
import type { ClosingReadinessView } from "../../DealClosingReadinessList";
import type { FinancedDealOverviewData, FinancialSummaryData } from "../../DealFinancialOverview";
import type { DealCockpitData, DealStageState } from "../../DealStagePresentation";
import type { DealDecision, DealDecisionRead } from "../useDealPageDecision";

/**
 * The deals of the agreed design, in the servers' own shapes: the page's tests and its pictures both read them.
 * Names are examples.
 */
export type PageProps = ComponentProps<typeof DealCockpitView>;
export type FinancedDeal = Extract<DealCockpitData, { dealKind: "FINANCED"; denomination: unknown }>;

const JOD = 1_000;
const DAY = 24 * 60 * 60 * 1000;
export const NOW = Date.UTC(2026, 11, 23, 9);

/** Every stage before the live one is done. `null` means the whole deal is. */
export function stagesAt(live: FinancedDealStageKey | null, state: DealStageState = "CURRENT"): FinancedDeal["stages"] {
  // The rail works on the payment last: only a closed deal waits for it.
  const order = [...DEAL_STAGE_ORDER.filter((key) => key !== "DISBURSEMENT"), "DISBURSEMENT" as const];
  const at = live === null ? order.length : order.indexOf(live);
  return DEAL_STAGE_ORDER.map((key) => {
    const position = order.indexOf(key);
    let own: DealStageState = "COMPLETE";
    if (position === at) own = state;
    else if (position > at) own = state === "STOPPED" ? "STOPPED" : "PENDING";
    const mirror = key === "CREDIT_DECISION" || key === "APPRAISAL" || key === "APPROVED_PURCHASE" || key === "DISBURSEMENT";
    return { key, state: own, authority: mirror ? "MIRROR" : "DEALER" } as const;
  });
}

const PROFIT = {
  available: true,
  basis: "MANAGEMENT_ESTIMATE",
  amountMinor: 1_350 * JOD,
  currency: "JOD",
  classification: "ESTIMATED_AWAITING_SETTLEMENT",
  postable: false,
  lines: [
    { key: "APPROVED_PURCHASE", sign: 1, amountMinor: 15_000 * JOD },
    { key: "VEHICLE_COST", sign: -1, amountMinor: 13_200 * JOD },
    { key: "ACTUAL_EXPENSES", sign: -1, amountMinor: 300 * JOD },
    { key: "COMMISSIONS", sign: -1, amountMinor: 150 * JOD },
  ],
} satisfies FinancialSummaryData["profit"];

type Money = NonNullable<FinancedDeal["money"]>;
const MONEY: Money = {
  currency: "JOD",
  settlesDirectToSupplier: false,
  routeKnown: true,
  profit: PROFIT,
  managementProfit: PROFIT,
  expenses: { lines: [], actualTotalMinor: 0, awaitingActuals: 0 },
  parties: [],
  supplierReceipt: { actionable: false, reason: "NOT_DIRECT_ROUTE" },
  appraisalGapMinor: 0,
  shortfall: { method: "NET", totalMinor: 0, valuationMinor: 0, termsMinor: 0 },
  forward: { dueMinor: 0, depositMinor: 0, approvalExcessMinor: 0, contributionMinor: 0, onBooksMinor: 0 },
  customerInvoice: { state: "NONE", outstandingMinor: null, currency: "JOD" },
};

const paper = (id: string, name: string, status: "MISSING" | "UPLOADED" | "VERIFIED"): FinancedDeal["documents"][number] => ({
  ruleId: id as Id<"companyDocumentRules">,
  name,
  required: true,
  status,
  uploadedAt: status === "MISSING" ? undefined : NOW - 5 * DAY,
});

const entry = (toStatus: string, daysAgo: number, actorName: string, fromStatus?: string) =>
  ({ fromStatus, toStatus, changedAt: NOW - daysAgo * DAY, actorName, note: undefined }) as FinancedDeal["timeline"][number];

export function financedDeal(
  changes: Partial<Omit<FinancedDeal, "money">> & { money?: Partial<Money> | null } = {},
): FinancedDeal {
  const { money, ...rest } = changes;
  return {
    dealKind: "FINANCED",
    denomination: { code: "JOD", scale: 3 },
    dealRef: "app_101",
    dealNumber: 101,
    applicationId: "app_101" as Id<"financeApplications">,
    saleId: null,
    canonicalSaleId: null,
    status: "APPROVED",
    createdAt: NOW - 10 * DAY,
    updatedAt: NOW - DAY,
    customer: { id: "c1" as Id<"customers">, name: "العميل ج", phone: "0790000000" },
    vehicle: {
      id: "v1" as Id<"vehicles">,
      label: "Kia Sportage 2023",
      vin: "SAMPLE00000000101",
      consigned: false,
      supplierName: undefined,
      profile: { make: "Kia", model: "Sportage", year: 2023, color: "أبيض", mileage: 21_000, photoUrl: null },
    },
    salespersonName: "سامر",
    financeCompanyName: "شركة تمويل (مثال)",
    activeAppraisalProvider: "INDEPENDENT",
    stages: stagesAt("HANDOVER"),
    forward: {
      planV2: false, applies: false, state: "NOT_DUE", returnedExceptionOpen: false, onBooksForwardId: null,
      transferConfirmed: false, mayRecord: false, mayCancelFinalized: false,
    },
    disbursementReturn: { mayReturn: false, chequeId: null, lastReturnedChequeId: null },
    pendingForwardSetOff: null,
    documents: [
      paper("id", "صورة الهوية", "VERIFIED"),
      paper("salary", "شهادة الراتب", "VERIFIED"),
      paper("bank", "كشف حساب البنك", "VERIFIED"),
    ],
    timeline: [
      entry("PENDING_DOCS", 10, "سامر"),
      entry("UNDER_REVIEW", 3, "سامر", "PENDING_DOCS"),
      entry("APPROVED", 2, "المدير", "UNDER_REVIEW"),
    ],
    customerInvoiceState: "NONE",
    handoverEvidence: {
      approvedPurchaseAmountMinor: 15_000 * JOD,
      financeCompanyFundedPortionMinor: 13_500 * JOD,
      dealerContributionMinor: 0,
      approvedAmountIsFarFromEvidence: false,
      currency: { code: "JOD", scale: 3 },
    },
    settlementAdviceDiscrepancy: null,
    settlementAdviceRequiresReconciliation: false,
    expectedPaymentRegistered: false,
    chequeFaceUnrecorded: false,
    unattestedChequeId: null,
    chequePaymentRegistered: false,
    expectedPaymentCorrectable: false,
    expectedPaymentReRegistrable: false,
    chequeNeedsCorrection: false,
    chequeNeedsAccountingReview: false,
    chequeFaceAttested: false,
    fcCheque: { live: { kind: "NONE" } },
    supplierSettlementRouteRequired: false,
    economicsRecorded: true,
    economicsStamp: "stamp",
    pendingDepositResolution: false,
    pendingDepositRequests: [],
    firstPaymentCorrection: { block: "NOT_ZERO", quoteDownPaymentMinor: null },
    ...rest,
    money: money === null ? null : { ...MONEY, ...money },
    // The server's type is a union over whether the money was sent.
  } as FinancedDeal;
}

const NO_PROFIT: FinancialSummaryData["profit"] = { available: false, reason: "ExpensesAwaitingActual" };

/** What the costs come to, recorded and still expected. The cost list and the figures are both read from here. */
const COST_TOTALS = {
  NONE: { recorded: 0, waiting: 0 },
  PAID: { recorded: 300 * JOD, waiting: 0 },
  FEE_MISSING: { recorded: 0, waiting: 500 * JOD },
};
type CostState = keyof typeof COST_TOTALS;

/** The same costs as `costsOf`, as the figures serve them. */
export function outlayOf(costs: CostState): FinancialSummaryData["dealerOutlay"] {
  const { recorded, waiting } = COST_TOTALS[costs];
  return {
    plannedContributionMinor: 0,
    recordedCostsMinor: recorded,
    recordedCostsReason: null,
    awaitingActuals: waiting > 0 ? 1 : 0,
    knownCommittedMinor: recorded,
    expectedCostsRemainingMinor: waiting,
    expectedCostsReason: null,
    totalExpectedMinor: recorded + waiting,
    aggregateReason: null,
  };
}

export function overviewOf(changes: Partial<FinancialSummaryData> = {}): FinancedDealOverviewData {
  return {
    financialSummary: {
      currency: "JOD",
      customerSalePrice: { amountMinor: 15_000 * JOD, basis: "TARGET_SELLING_AMOUNT" },
      approvedPurchaseAmountMinor: 15_000 * JOD,
      customerPaidToDealer: { heldDepositMinor: 1_500 * JOD, totalMinor: 1_500 * JOD },
      customerGapCashPlannedMinor: null,
      customerGapToFinanceCompanyPlannedMinor: null,
      customerGapToFinanceCompanyUnconfirmedMinor: null,
      customerFirstPaymentMinor: 1_500 * JOD,
      financier: {
        receivedMinor: null,
        fundedPortionMinor: 13_500 * JOD,
        outstanding: { state: "ESTIMATED_PRE_RECEIVABLE", amountMinor: 15_000 * JOD, basis: "EXPECTED_DEALER_REMITTANCE" },
      },
      dealerOutlay: outlayOf("NONE"),
      supplier: { consigned: false, direction: "NOT_INVOLVED", amountMinor: null, route: "UNKNOWN" },
      unreadable: [],
      profit: NO_PROFIT,
      ...changes,
    },
    vehicleCostBasis: null,
    dealerPreparation: null,
  };
}

const decision = (now: DealDecision["now"], blockers: DealDecision["blockers"] = []) =>
  ({
    state: "ANSWERED",
    decision: { mode: "ACTIVE", journey: [], now, blockers, also: [] },
  }) as unknown as DealDecisionRead;
export const mayHandOver = decision({ kind: "DO", action: "HAND_OVER" });
export const cannotTell = decision({ kind: "UNKNOWN", action: "HAND_OVER" });
export const handoverStopped = (
  waitingOn: Extract<DealDecision["now"], { kind: "WAIT" }>["waitingOn"],
  blockers: DealDecision["blockers"],
) => decision({ kind: "WAIT", action: "HAND_OVER", waitingOn, since: null }, blockers);

export function readinessOf(
  state: ClosingReadinessView["state"],
  checks: ClosingReadinessView["checks"],
  extra: Partial<ClosingReadinessView> = {},
): ClosingReadinessView {
  return { open: true, state, checks, ...extra } as ClosingReadinessView;
}

type Costs = NonNullable<PageProps["handoverCosts"]>;
type CostLine = NonNullable<Costs["costs"]>["lines"][number];

const costLine = (feeType: string, description: string, actual: number | undefined): CostLine => ({
  _id: feeType,
  feeType,
  currency: "JOD",
  description,
  estimatedAmountMinor: actual === undefined ? 500 * JOD : actual * JOD,
  actualAmountMinor: actual === undefined ? undefined : actual * JOD,
  paidBy: "DEALER",
  paidTo: "GOVERNMENT",
  status: actual === undefined ? "ESTIMATED_ONLY" : "ACTUAL_RECORDED",
  handoverPayment: actual === undefined ? "NO_ACTUAL" : "PAID_DIRECT",
});
const inJod = (minor: number, currency: string) => `${(minor / JOD).toLocaleString("en-US")} ${currency === "JOD" ? "د.أ" : currency}`;
const done = async () => {};

/** Costs as the cost read serves them. The server adds the total up; here the fixture says it. */
export function costsOf(lines: CostState): Costs {
  const rows = {
    NONE: [],
    PAID: [costLine("FINANCE_COMPANY_FEE", "رسوم التنفيذ", 180), costLine("OWNERSHIP_TRANSFER", "نقل الملكية", 120)],
    FEE_MISSING: [costLine("FINANCE_COMPANY_FEE", "رسوم التنفيذ", undefined)],
  }[lines];
  const { recorded, waiting } = COST_TOTALS[lines];
  return {
    loading: false,
    costs: {
      lines: rows,
      summary: {
        lineCount: rows.length,
        // Every line, recorded or not, carries what it was expected to cost.
        estimatedTotalMinor: recorded + waiting,
        actualTotalMinor: recorded,
        linesAwaitingActual: waiting > 0 ? 1 : 0,
        linesAwaitingReconciliation: 0,
      },
      summaryUnavailable: null,
    },
    denomination: { code: "JOD" },
    scaleOf: () => 3,
    money: inJod,
    canManage: true,
    dealClosed: false,
    costSource: { kind: "PENDING" },
    onRecordTemplateActual: done,
    onAddCost: done,
    onEditCost: done,
    onReconcileCost: done,
    onRemoveCost: done,
  } as unknown as Costs;
}

export const basePageProps = {
  orgId: "org_1" as Id<"organizations">,
  backHref: "/org_1/deals",
  dealNumberLabel: "D-000101",
  supplierAdviceDisabled: false,
  custodyMoney: inJod,
  onRecordSupplierReceipt: done,
} satisfies Partial<PageProps>;
