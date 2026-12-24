/** The server payloads `DealCockpitWizard.test.tsx` renders the deal page from. */
import type { Id } from "@/convex/_generated/dataModel";

export const APP = "app_2048" as Id<"financeApplications">;

export type Stage = { key: string; state: string; blocker?: string; authority?: string };

export function cockpit(status: string, stages: Stage[], overrides: Record<string, unknown> = {}) {
  return {
    dealKind: "FINANCED",
    dealRef: APP,
    applicationId: APP,
    saleId: null,
    canonicalSaleId: null,
    status,
    createdAt: Date.UTC(2026, 6, 28),
    updatedAt: Date.UTC(2026, 7, 9),
    customer: null,
    vehicle: null,
    salespersonName: "",
    financeCompanyName: "",
    settlementAdviceRequiresReconciliation: false,
    settlementAdviceDiscrepancy: null,
    expectedPaymentRegistered: false,
    supplierSettlementRouteRequired: false,
    stages,
    documents: [],
    timeline: [],
    money: null,
    ...overrides,
  };
}

export function economics(application: Record<string, unknown>, appraisals: unknown[] = []) {
  return {
    application: {
      _id: APP,
      status: "UNDER_REVIEW",
      salespersonId: "user_sales",
      economicsCurrency: "JOD",
      ...application,
    },
    appraisals,
    overrides: [],
    requiresLtvPercent: false,
  };
}

export function application(overrides: Record<string, unknown> = {}) {
  return {
    _id: APP,
    quoteId: "quote_1",
    status: "APPROVED",
    salespersonId: "user_sales",
    companyId: "company_1",
    economicsCurrency: "JOD",
    quote: { totalFinancedAmount: 15000 },
    vehicle: { sourceType: "OWNED" },
    deposits: [],
    hasExternalFinancier: true,
    canSettleDirectToSupplier: false,
    directRouteRefusal: null,
    ...overrides,
  };
}
