/**
 * The deal the visual gate paints: a financed deal mid-flight with a full overview, a custody, a financing plan and
 * the costed handover. Server-shaped and checked with `satisfies`, so a field the server adds or renames breaks here
 * at compile time rather than painting a screenshot of a stale shape.
 */
import type { Id } from "@/convex/_generated/dataModel";
import type { DealCustodyWiring } from "../../DealCustodyPanel";
import type { FinancedDealOverviewData } from "../../DealFinancialOverview";
import type { DealCockpitData } from "../../DealStagePresentation";

export type VisualDeal = Extract<DealCockpitData, { dealKind: "FINANCED" }>;

const SCALE = 1_000;

export function financedDeal(): VisualDeal {
  const profit = {
    available: true,
    basis: "MANAGEMENT_ESTIMATE",
    amountMinor: 2_410 * SCALE,
    currency: "JOD",
    classification: "ESTIMATED_AWAITING_SETTLEMENT",
    postable: false,
    lines: [
      { key: "APPROVED_PURCHASE", sign: 1, amountMinor: 12_500 * SCALE },
      { key: "SUPPLIER_SETTLEMENT", sign: -1, amountMinor: 9_500 * SCALE },
      { key: "DEALER_CONTRIBUTION", sign: -1, amountMinor: 500 * SCALE },
      { key: "ACTUAL_EXPENSES", sign: -1, amountMinor: 90 * SCALE },
    ],
  } satisfies NonNullable<VisualDeal["money"]>["profit"];

  return {
    dealKind: "FINANCED",
    denomination: { code: "JOD", scale: 3 },
    dealRef: "app_2048",
    dealNumber: 1042,
    applicationId: "app_2048" as Id<"financeApplications">,
    saleId: null,
    canonicalSaleId: null,
    status: "APPROVED",
    createdAt: Date.UTC(2026, 6, 28, 9, 30),
    updatedAt: Date.UTC(2026, 7, 9, 14, 5),
    customer: { id: "c1" as Id<"customers">, name: "سامر الخطيب", phone: "0790112233" },
    vehicle: {
      id: "v1" as Id<"vehicles">,
      label: "Volkswagen e-Golf 2020",
      vin: "WVWZZZAUZLW901234",
      consigned: true,
      supplierName: "شركة عمّان للاستيراد",
      profile: { make: "Volkswagen", model: "e-Golf", year: 2020, color: "أبيض", mileage: 48250, photoUrl: null },
    },
    salespersonName: "ليث العمري",
    financeCompanyName: "شركة التمويل الوطني",
    activeAppraisalProvider: "INDEPENDENT",
    stages: [
      { key: "APPLICATION", state: "COMPLETE", authority: "DEALER" },
      { key: "CREDIT_DECISION", state: "COMPLETE", authority: "MIRROR" },
      { key: "APPRAISAL", state: "COMPLETE", authority: "MIRROR" },
      { key: "APPROVED_PURCHASE", state: "COMPLETE", authority: "MIRROR" },
      { key: "DELIVERY_ACTIONS", state: "BLOCKED", blocker: "DocumentsIncomplete", authority: "DEALER" },
      { key: "DISBURSEMENT", state: "PENDING", authority: "MIRROR" },
      { key: "HANDOVER", state: "PENDING", authority: "DEALER" },
      { key: "SETTLEMENT", state: "PENDING", authority: "DEALER" },
    ],
    forward: { planV2: false, applies: false, state: "NOT_DUE" as const, returnedExceptionOpen: false, onBooksForwardId: null, transferConfirmed: false, mayRecord: false, mayCancelFinalized: false },
    disbursementReturn: { mayReturn: false, chequeId: null, lastReturnedChequeId: null }, pendingForwardSetOff: null,
    documents: [
      { ruleId: "r1" as Id<"companyDocumentRules">, name: "سند نقل الملكية", required: true, status: "MISSING", uploadedAt: undefined },
      { ruleId: "r2" as Id<"companyDocumentRules">, name: "هوية العميل", required: true, status: "VERIFIED", uploadedAt: Date.UTC(2026, 7, 1, 10, 0) },
    ],
    timeline: [
      { fromStatus: undefined, toStatus: "PENDING_DOCS", changedAt: Date.UTC(2026, 6, 28, 9, 30), actorName: "ليث العمري", note: undefined },
      { fromStatus: "PENDING_DOCS", toStatus: "APPROVED", changedAt: Date.UTC(2026, 7, 9, 14, 5), actorName: "رنا حداد", note: undefined },
    ],
    money: {
      currency: "JOD",
      settlesDirectToSupplier: false,
      routeKnown: true,
      profit,
      managementProfit: profit,
      // As the server builds it: the total is summed from live lines only, so a non-zero actual always has a line
      // behind it, and the line still awaiting its actual is one of them.
      expenses: {
        lines: [
          { id: "fee_transfer" as Id<"financeDealFees">, feeType: "OWNERSHIP_TRANSFER", description: "رسوم نقل الملكية", estimatedAmountMinor: 90 * SCALE, actualAmountMinor: 90 * SCALE, currency: "JOD", reconciled: false },
          { id: "fee_insurance" as Id<"financeDealFees">, feeType: "INSURANCE", description: "تأمين", estimatedAmountMinor: 250 * SCALE, actualAmountMinor: undefined, currency: "JOD", reconciled: false },
        ],
        actualTotalMinor: 90 * SCALE,
        awaitingActuals: 1,
      },
      parties: [
        { party: "CUSTOMER", name: "سامر الخطيب", position: "DEALERSHIP_HOLDS", amountMinor: 500 * SCALE, currency: "JOD", reference: undefined },
        { party: "FINANCIER", name: "شركة التمويل الوطني", position: "OWED_TO_DEALERSHIP", amountMinor: 12_000 * SCALE, currency: "JOD" },
        { party: "SUPPLIER", name: "شركة عمّان للاستيراد", position: "DEALERSHIP_OWES", amountMinor: 9_500 * SCALE, currency: "JOD", reference: undefined, receivableId: undefined },
      ],
      // THROUGH_DEALERSHIP: nothing to collect from the supplier on this route.
      supplierReceipt: { actionable: false, reason: "NOT_DIRECT_ROUTE" },
      appraisalGapMinor: 300 * SCALE,
      shortfall: { method: "NET" as const, totalMinor: 255 * SCALE, valuationMinor: 255 * SCALE, termsMinor: 0 },
      forward: { dueMinor: 0, depositMinor: 0, approvalExcessMinor: 0, contributionMinor: 0, onBooksMinor: 0 },
      customerInvoice: { state: "NONE", outstandingMinor: null, currency: "JOD" },
    },
    customerInvoiceState: "NONE",
    handoverEvidence: {
      approvedPurchaseAmountMinor: 12_500 * SCALE,
      financeCompanyFundedPortionMinor: 12_000 * SCALE,
      dealerContributionMinor: 500 * SCALE,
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
    chequeFaceAttested: false, fcCheque: { live: { kind: "NONE" }, attestTarget: null },
    supplierSettlementRouteRequired: false,
    economicsRecorded: true,
    economicsStamp: "fixture-economics-stamp",
    pendingDepositResolution: false,
    pendingDepositRequests: [],
    firstPaymentCorrection: { block: "NOT_ZERO", quoteDownPaymentMinor: null },
  } satisfies VisualDeal;
}

/**
 * The overview the server composes for the same deal: every figure consistent with the money payload above, the cost
 * basis on a consigned car (the supplier's cost, no landed cost, no capitalized expenses by construction).
 */
export function financedOverview(): FinancedDealOverviewData {
  return {
    financialSummary: {
      currency: "JOD",
      customerSalePrice: { amountMinor: 13_200 * SCALE, basis: "TARGET_SELLING_AMOUNT" },
      approvedPurchaseAmountMinor: 12_500 * SCALE,
      customerPaidToDealer: { heldDepositMinor: 500 * SCALE, totalMinor: 500 * SCALE },
      // Agreed under the gap resolution, not received: its own row, never inside "paid".
      customerGapCashPlannedMinor: 200 * SCALE,
      customerGapToFinanceCompanyPlannedMinor: null,
      customerGapToFinanceCompanyUnconfirmedMinor: null,
      customerFirstPaymentMinor: 1_200 * SCALE,
      financier: {
        receivedMinor: null,
        fundedPortionMinor: 12_000 * SCALE,
        // Pre-finalization: no receivable yet, so the expected remittance, as an estimate.
        outstanding: { state: "ESTIMATED_PRE_RECEIVABLE", amountMinor: 11_500 * SCALE, basis: "EXPECTED_DEALER_REMITTANCE" },
      },
      dealerOutlay: {
        plannedContributionMinor: 500 * SCALE,
        recordedCostsMinor: 90 * SCALE,
        recordedCostsReason: null,
        awaitingActuals: 1,
        knownCommittedMinor: 590 * SCALE,
        expectedCostsRemainingMinor: 250 * SCALE,
        expectedCostsReason: null,
        totalExpectedMinor: 840 * SCALE,
        aggregateReason: null,
      },
      supplier: { consigned: true, direction: "DEALERSHIP_OWES", amountMinor: 9_500 * SCALE, route: "THROUGH_DEALERSHIP" },
      unreadable: [],
      profit: {
        available: true,
        basis: "MANAGEMENT_ESTIMATE",
        amountMinor: 2_350 * SCALE,
        currency: "JOD",
        classification: "ESTIMATED_AWAITING_SETTLEMENT",
        postable: false,
        lines: [
          { key: "APPROVED_PURCHASE", sign: 1, amountMinor: 12_500 * SCALE },
          { key: "SUPPLIER_SETTLEMENT", sign: -1, amountMinor: 9_500 * SCALE },
          { key: "DEALER_CONTRIBUTION", sign: -1, amountMinor: 500 * SCALE },
          { key: "ACTUAL_EXPENSES", sign: -1, amountMinor: 90 * SCALE },
          { key: "PREPARATION_EXPENSES", sign: -1, amountMinor: 60 * SCALE },
        ],
      },
    },
    vehicleCostBasis: {
      available: true,
      currency: "JOD",
      consigned: true,
      baseMinor: 9_500 * SCALE,
      landedCostMinor: null,
      expenses: [],
      eligibleExpensesMinor: 0,
      totalBeforeDealMinor: 9_500 * SCALE,
      excluded: { pendingCount: 0, reversedCount: 0, periodExpenseCount: 1, afterCutoffCount: 0 },
      cutoffCreationTime: Date.UTC(2026, 6, 28, 9, 30),
      lineDetail: "SERVED",
    },
    // The dealership detailed the supplier's car before the deal: shown beside the supplier's cost, subtracted once
    // from the headline above.
    dealerPreparation: {
      available: true,
      currency: "JOD",
      expenses: [
        { id: "exp_1" as Id<"expenses">, title: "تلميع وتنظيف", category: "DETAILING", date: Date.UTC(2026, 6, 20), netMinor: 60 * SCALE },
      ],
      totalMinor: 60 * SCALE,
      excluded: { pendingCount: 0, reversedCount: 0, otherCount: 1, afterCutoffCount: 0 },
      lineDetail: "SERVED",
    },
  };
}

/** One open custody, mid-handover: 700 advanced, 340 spent, 360 still held. */
export function custodyWiring(): DealCustodyWiring {
  return {
    records: [
      {
        _id: "cust_1" as Id<"financeDealCustody">,
        userId: "u_rami" as Id<"users">,
        userName: "رامي حسن",
        currency: "JOD",
        status: "OPEN",
        issuedMinor: 700 * SCALE,
        returnedMinor: 0,
        reimbursedMinor: 0,
        summary: {
          actualExpensesMinor: 340 * SCALE,
          employeeOwesDealerMinor: 360 * SCALE,
          reimbursementOutstandingMinor: 0,
          reimbursementOverpaidMinor: 0,
          overReturnedMinor: 0,
          settled: false,
        },
      },
    ],
    loading: false,
    truncated: false,
    currency: "JOD",
    expectedTotalMinor: 340 * SCALE,
    // The log is a live paginated query in the app; the static fixture has none.
    renderMovements: () => null,
    // The disbursement tier's view: every money control paints, enabled, exactly as the operator sees it.
    accounting: { ready: true },
    openPeriodToday: true,
    plannedCustody: null,
    recommended: { recommendedMinor: 90 * SCALE, reason: null, outstandingCount: 1 },
    actions: {
      members: [{ userId: "u_rami" as Id<"users">, name: "رامي حسن" }],
      eligibleFees: [],
      scaleOf: () => 3,
      onPlan: async () => {},
      onClearPlan: async () => {},
      onOpen: async () => {},
      onMove: async () => {},
      onReverse: async () => {},
      onAttach: async () => {},
      onClose: async () => {},
      onReopen: async () => {},
      onAbandonOpen: () => {},
      onAbandonMove: () => {},
      onAbandonClose: () => {},
    },
  };
}

/** What the customer agreed to pay. The financier is the deal's own (production derives it from the deal). */
export const FINANCING_PLAN = {
  financierName: "شركة التمويل الوطني",
  currency: "JOD",
  vehiclePrice: 13_200,
  downPayment: 1_200,
  termMonths: 60,
  monthlyInstallment: 238.5,
  totalFinancedAmount: 12_000,
  nationalId: "9876543210",
} as const;

/**
 * The costed handover for the SAME two lines the money payload and the overview carry: ownership transfer (90
 * expected, 90 recorded) and insurance (250 expected, no actual), so every surface agrees.
 */
export function handoverCostsWiring(money: (minor: number, currency: string) => string) {
  return {
    loading: false,
    costs: {
      lines: [
        { _id: "fee_transfer", feeType: "OWNERSHIP_TRANSFER", currency: "JOD", description: "رسوم نقل الملكية", estimatedAmountMinor: 90 * SCALE, actualAmountMinor: 90 * SCALE, paidBy: "DEALER", paidTo: "GOVERNMENT", status: "ACTUAL_RECORDED" },
        { _id: "fee_insurance", feeType: "INSURANCE", currency: "JOD", description: "تأمين", estimatedAmountMinor: 250 * SCALE, paidBy: "DEALER", paidTo: "INSURER", status: "ESTIMATED_ONLY" },
      ],
      summary: {
        lineCount: 2,
        estimatedTotalMinor: 340 * SCALE,
        actualTotalMinor: 90 * SCALE,
        linesAwaitingActual: 1,
        linesAwaitingReconciliation: 1,
      },
      summaryUnavailable: null,
      expected: {
        source: "COMPANY_RULE_SNAPSHOT" as const,
        currency: "JOD",
        rows: [
          { templateIndex: 0, feeType: "OWNERSHIP_TRANSFER" as const, description: "رسوم نقل الملكية", expectedAmountMinor: 90 * SCALE, expectedAmountReason: null, duplicateIdentity: false, actual: { feeId: "fee_transfer", actualAmountMinor: 90 * SCALE, currency: "JOD", status: "ACTUAL_RECORDED" } },
          { templateIndex: 1, feeType: "INSURANCE" as const, description: "تأمين", expectedAmountMinor: 250 * SCALE, expectedAmountReason: null, duplicateIdentity: false, actual: { feeId: "fee_insurance", actualAmountMinor: undefined, currency: "JOD", status: "ESTIMATED_ONLY" } },
        ],
        expectedTotalMinor: 340 * SCALE,
        expectedTotalReason: null,
        actualTotalMinor: 90 * SCALE,
        differenceMinor: 250 * SCALE,
        unplannedLineIds: [],
      },
    },
    denomination: { code: "JOD" },
    scaleOf: () => 3,
    money,
    canManage: true,
    dealClosed: false,
    costSource: { kind: "PENDING" as const },
    onAdd: async () => {},
    onAbandonAdd: () => {},
    onRecordActual: async () => {},
    onVoid: async () => {},
  };
}
