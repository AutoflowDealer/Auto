import type { DealRow, ServedFigures } from "./dealTypes";
import type { Paging } from "./MoreRows";

/** Every source read whole. */
export const WHOLE: Paging = { complete: true, canLoadMore: false, loadingMore: false, onLoadMore: () => {} };
/** Older rows can still be loaded. */
export const PARTIAL: Paging = { ...WHOLE, complete: false, canLoadMore: true };

/** One financed deal that is our turn; a test names only what it is about. */
export function dealRowFor(overrides: Partial<DealRow> = {}): DealRow {
  return {
    key: "app_1",
    href: "/org1/applications/app_1/deal",
    kind: "FINANCED",
    customerName: "Test Customer",
    vehicleDesc: "2024 Kia Sportage",
    financierLabel: "Jordan Auto Finance",
    statusLabel: "Approved",
    statusTone: "active",
    reason: "READY_FOR_HANDOVER",
    waitingOn: "DEALERSHIP",
    since: Date.UTC(2026, 8, 1),
    sinceKind: "UPDATED",
    salespersonName: "Sales One",
    amountLabel: "15,000 JD",
    source: { kind: "APPLICATION", id: "app_1" },
    ...overrides,
  };
}

export function servedFigures(overrides: Partial<ServedFigures> = {}): ServedFigures {
  return {
    photoUrl: null,
    consigned: false,
    stages: [
      { key: "APPLICATION", state: "COMPLETE" },
      { key: "CREDIT_DECISION", state: "BLOCKED" },
    ],
    sellingPriceMinor: 15_000_000,
    sellingPriceReason: null,
    netProfitMinor: 640_500,
    netProfitReason: null,
    currency: "JOD",
    ...overrides,
  };
}
