/** The server payloads `DealCockpitWorkflowTail.test.tsx` renders the deal page from. */
import type { Id } from "@/convex/_generated/dataModel";

export const APP = "app_2048" as Id<"financeApplications">;

/**
 * The rail as the server draws it at each point in the tail.
 *
 * Written as the real five-state shape rather than a two-state stand-in: the
 * step after handover is a BLOCKED settlement stage, and an action attached to a
 * stage the rail reports as merely PENDING would never render.
 */
export function stages(point: "AWAITING_HANDOVER" | "AFTER_HANDOVER") {
  return point === "AWAITING_HANDOVER"
    ? [
        { key: "APPROVED_PURCHASE", state: "COMPLETE" },
        { key: "DELIVERY_ACTIONS", state: "COMPLETE" },
        { key: "HANDOVER", state: "CURRENT" },
        { key: "SETTLEMENT", state: "PENDING" },
      ]
    : [
        { key: "APPROVED_PURCHASE", state: "COMPLETE" },
        { key: "DELIVERY_ACTIONS", state: "COMPLETE" },
        { key: "HANDOVER", state: "COMPLETE" },
        { key: "SETTLEMENT", state: "BLOCKED", blocker: "AwaitingSettlement" },
      ];
}

export function cockpit(overrides: Record<string, unknown> = {}) {
  return {
    dealKind: "FINANCED",
    dealRef: APP,
    applicationId: APP,
    saleId: null,
    canonicalSaleId: null,
    status: "APPROVED",
    createdAt: Date.UTC(2026, 6, 28),
    updatedAt: Date.UTC(2026, 7, 9),
    customer: { id: "c1", name: "سامر الخطيب", phone: "0790112233" },
    vehicle: {
      id: "v1",
      label: "Volkswagen e-Golf 2020",
      vin: "WVWZZZAUZLW901234",
      consigned: false,
      supplierName: "",
    },
    salespersonName: "ليث العمري",
    financeCompanyName: "شركة التمويل الوطني",
    settlementAdviceRequiresReconciliation: false,
    settlementAdviceDiscrepancy: null,
    expectedPaymentRegistered: false,
    supplierSettlementRouteRequired: false,
    stages: stages("AWAITING_HANDOVER"),
    documents: [],
    timeline: [],
    money: null,
    ...overrides,
  };
}
