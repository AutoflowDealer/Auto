import type { ComponentProps } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { DEAL_STAGE_ORDER, type FinancedDealStageKey } from "@/convex/utils/financingEconomics";
import { formatMinorAmount } from "@/lib/moneyDisplay";
import type { DealCockpitView } from "../../DealCockpitView";
import type { DealCockpitViewProps } from "../../DealCockpitViewProps";
import type { ClosingReadinessView } from "../../DealClosingReadinessList";
import type { FinancedDealOverviewData, FinancialSummaryData } from "../../DealFinancialOverview";
import type { DealCockpitData, DealStageState } from "../../DealStagePresentation";
import type { DealDecision, DealDecisionRead } from "../useDealPageDecision";

/** The deals of the agreed design, in the servers' own shapes. Names are examples. */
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

type AvailableProfit = Extract<FinancialSummaryData["profit"], { available: true }>;
type ManagementEstimate = Extract<AvailableProfit, { basis: "MANAGEMENT_ESTIMATE" }>;

/** The deal's profit as the server serves it. It says itself whether it is still an estimate. */
export const profitOf = (changes: Partial<ManagementEstimate> = {}): ManagementEstimate => ({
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
  ...changes,
});

/** A profit the books already hold. */
export const postedProfit = (amountMinor: number): Extract<AvailableProfit, { basis: "ACCOUNTING_RESULT" }> => ({
  available: true, basis: "ACCOUNTING_RESULT", amountMinor, currency: "JOD", lines: [], reconcilesToLedger: true,
});

type Money = NonNullable<FinancedDeal["money"]>;
const MONEY: Money = {
  currency: "JOD",
  settlesDirectToSupplier: false,
  routeKnown: true,
  profit: profitOf(),
  managementProfit: profitOf(),
  expenses: { lines: [], actualTotalMinor: 0, awaitingActuals: 0 },
  parties: [],
  supplierReceipt: { actionable: false, reason: "NOT_DIRECT_ROUTE" },
  appraisalGapMinor: 0,
  shortfall: { method: "NET", totalMinor: 0, valuationMinor: 0, termsMinor: 0 },
  forward: { dueMinor: 0, depositMinor: 0, approvalExcessMinor: 0, contributionMinor: 0, onBooksMinor: 0 },
  customerInvoice: { state: "NONE", outstandingMinor: null, currency: "JOD" },
};

type Paper =FinancedDeal["documents"][number];
export const paper = (id: string, name: string, status: Paper["status"]): Paper => ({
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
    fcCheque: { live: { kind: "NONE" }, attestTarget: null },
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

/** The figures of a deal that is approved and not closed: nothing spent, no profit yet. */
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
      dealerOutlay: {
        plannedContributionMinor: 0,
        recordedCostsMinor: 0,
        recordedCostsReason: null,
        awaitingActuals: 0,
        knownCommittedMinor: 0,
        expectedCostsRemainingMinor: 0,
        expectedCostsReason: null,
        totalExpectedMinor: 0,
        aggregateReason: null,
      },
      supplier: { consigned: false, direction: "NOT_INVOLVED", amountMinor: null, route: "UNKNOWN" },
      unreadable: [],
      profit: { available: false, reason: "ExpensesAwaitingActual" },
      ...changes,
    },
    vehicleCostBasis: null,
    dealerPreparation: null,
  };
}
export const loaded = (data: FinancedDealOverviewData) => ({ data, loading: false });

export const decision = (
  now: DealDecision["now"],
  blockers: DealDecision["blockers"] = [],
  mode: DealDecision["mode"] = "ACTIVE",
): DealDecisionRead => ({ state: "ANSWERED", decision: { mode, journey: [], now, blockers, also: [] } });

export const mayHandOver = decision({ kind: "DO", action: "HAND_OVER" });
export const cannotTell = decision({ kind: "UNKNOWN", action: "HAND_OVER" });
type WaitingOn = Extract<DealDecision["now"], { kind: "WAIT" }>["waitingOn"];
export const handoverStopped = (waitingOn: WaitingOn, blockers: DealDecision["blockers"]) =>
  decision({ kind: "WAIT", action: "HAND_OVER", waitingOn, since: null }, blockers);

export const papersYours = decision({ kind: "DO", action: "COMPLETE_PAPERS" });
export const papersUnknown = decision({ kind: "UNKNOWN", action: "COMPLETE_PAPERS" });
export const papersWaitOn = (waitingOn: WaitingOn) =>
  decision({ kind: "WAIT", action: "COMPLETE_PAPERS", waitingOn, since: null });

export function readinessOf(
  state: ClosingReadinessView["state"],
  checks: ClosingReadinessView["checks"],
  extra: Partial<ClosingReadinessView> = {},
): ClosingReadinessView {
  return { open: true, state, checks, ...extra } as ClosingReadinessView;
}

export type Costs = NonNullable<DealCockpitViewProps["handoverCosts"]>;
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
export const inJod = (minor: number, currency = "JOD") =>
  `${formatMinorAmount(minor, JOD)} ${currency === "JOD" ? "د.أ" : currency}`;

/** What the costs come to, recorded and still expected, as the server adds them up. */
const COST_STATES = {
  NONE: { lines: [], recorded: 0, waiting: 0 },
  PAID: {
    lines: [costLine("FINANCE_COMPANY_FEE", "رسوم التنفيذ", 180), costLine("OWNERSHIP_TRANSFER", "نقل الملكية", 120)],
    recorded: 300 * JOD,
    waiting: 0,
  },
  FEE_MISSING: { lines: [costLine("FINANCE_COMPANY_FEE", "رسوم التنفيذ", undefined)], recorded: 0, waiting: 500 * JOD },
};

/** Costs as the cost read serves them. */
export function costsOf(state: keyof typeof COST_STATES): Costs {
  const { lines, recorded, waiting } = COST_STATES[state];
  return {
    loading: false,
    costs: {
      lines,
      summary: {
        lineCount: lines.length,
        // Every line, recorded or not, carries what it was expected to cost.
        estimatedTotalMinor: recorded + waiting,
        actualTotalMinor: recorded,
        linesAwaitingActual: waiting > 0 ? 1 : 0,
        linesAwaitingReconciliation: 0,
      },
      summaryUnavailable: null,
    },
    denomination: { code: "JOD" },
    money: inJod,
    scaleOf: () => 3,
  } as unknown as Costs;
}

export type PageProps = ComponentProps<typeof DealCockpitView>;

/** What every rendered deal page needs, whatever the deal. */
export const basePageProps = {
  orgId: "org_1" as Id<"organizations">,
  backHref: "/org_1/deals",
  dealNumberLabel: "D-000101",
  supplierAdviceDisabled: false,
  custodyMoney: inJod,
  onRecordSupplierReceipt: async () => {},
} satisfies Partial<PageProps>;
