/**
 * SCRUM-446 (UI half), CONTAINER level: the cockpit given a CLOSED financed deal
 * whose DISBURSEMENT stage the server marks NOT_APPLICABLE (no finance company
 * pays the dealership).
 *
 * The defect this pins is a contradiction: a page that reads the payment step as
 * not needed beside an action slot that still offers to confirm a payment, or
 * refuses it with "nothing is expected from the finance company". Both read the
 * same stage list, so they must agree.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, screen } from "@testing-library/react";
import { renderOpened as render } from "./page/__fixtures__/openDealPage";
import type { Id } from "../../../convex/_generated/dataModel";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));

vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({
    code: "JOD",
    symbol: "JD",
    displayLabel: "Jordanian Dinar",
    format: (n: number) => `JD ${n}`,
    scale: 3,
  }),
}));

const stubs = vi.hoisted(() => ({
  queryResults: new Map<string, unknown>(),
  permissions: new Set<string>(),
}));

vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => stubs.permissions.has(permission),
    isLoading: false,
    membership: { userId: "user_manager" },
  }),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQueries: (queries: Record<string, { query: never }>) =>
      Object.fromEntries(
        Object.entries(queries).map(([key, { query }]) => [key, stubs.queryResults.get(getFunctionName(query))])
      ),
    useQuery: (reference: never, args: unknown) =>
      args === "skip" ? undefined : stubs.queryResults.get(getFunctionName(reference)),
    useMutation: () => async () => null,
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));

vi.mock("@/components/ui/sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { DealCockpit } from "./DealCockpit";
import { PERMISSIONS } from "@/convex/utils/permissions";

const { queryResults, permissions } = stubs;

const ORG = "org1" as Id<"organizations">;
const APP = "app_2048" as Id<"financeApplications">;
const COCKPIT_QUERY = "dealWorkspace:financedDealCockpit";
const GET_QUERY = "applications:get";

function cockpit(overrides: Record<string, unknown> = {}) {
  return {
    dealKind: "FINANCED",
    dealRef: APP,
    applicationId: APP,
    saleId: null,
    canonicalSaleId: null,
    status: "CLOSED",
    createdAt: Date.UTC(2026, 6, 28),
    updatedAt: Date.UTC(2026, 7, 9),
    customer: { id: "c1", name: "سامر الخطيب", phone: "0790112233" },
    vehicle: { id: "v1", label: "Volkswagen e-Golf 2020", vin: "WVWZZZAUZLW901234", consigned: false, supplierName: "" },
    salespersonName: "ليث العمري",
    financeCompanyName: "",
    settlementAdviceRequiresReconciliation: false,
    settlementAdviceDiscrepancy: null,
    expectedPaymentRegistered: true,
    supplierSettlementRouteRequired: false,
    stages: [],
    documents: [],
    timeline: [],
    money: null,
    activeAppraisalProvider: null,
    pendingDepositResolution: false,
    ...overrides,
  };
}

function application(overrides: Record<string, unknown> = {}) {
  return {
    _id: APP,
    quoteId: "quote_1",
    status: "CLOSED",
    salespersonId: "user_sales",
    companyId: undefined,
    economicsCurrency: "JOD",
    quote: { totalFinancedAmount: 15000, downPayment: 500, vehiclePrice: 17000 },
    vehicle: { sourceType: "OWNED", sourcedFromName: undefined },
    deposits: [],
    hasExternalFinancier: false,
    canSettleDirectToSupplier: false,
    directRouteRefusal: null,
    supplierSettlementRoute: undefined,
    disbursedAt: undefined,
    supplierDisbursementStatus: undefined,
    approvedDealerPurchaseAmountMinor: 16_500_000,
    ...overrides,
  };
}

/** A closed deal with no finance company: every stage finished, DISBURSEMENT not needed. */
const FINISHED_NA_STAGES = [
  { key: "APPLICATION", state: "COMPLETE", authority: "DEALER" },
  { key: "CREDIT_DECISION", state: "COMPLETE", authority: "MIRROR" },
  { key: "APPROVED_PURCHASE", state: "COMPLETE", authority: "MIRROR" },
  { key: "DELIVERY_ACTIONS", state: "COMPLETE", authority: "DEALER" },
  { key: "DISBURSEMENT", state: "NOT_APPLICABLE", authority: "MIRROR" },
  { key: "HANDOVER", state: "COMPLETE", authority: "DEALER" },
  { key: "SETTLEMENT", state: "COMPLETE", authority: "DEALER" },
];

function renderCockpit() {
  return render(<DealCockpit orgId={ORG} applicationId={APP} />);
}

function arrange(stages: unknown[]) {
  permissions.add(PERMISSIONS.CONFIRM_FINANCE_DISBURSEMENT);
  permissions.add(PERMISSIONS.MANAGE_SUPPLIER_SETTLEMENT);
  queryResults.set(COCKPIT_QUERY, cockpit({ stages }));
  queryResults.set(GET_QUERY, application());
}

/** Neither the confirmation nor any sentence that says the payment is owed or withheld. */
function expectNoPaymentActionOrRefusal(container: HTMLElement) {
  expect(screen.queryByRole("button", { name: /ConfirmDisbursement|ConfirmSupplierDisbursement/ })).toBeNull();
  expect(container.textContent).not.toContain("DisbursementUnavailable");
  expect(container.textContent).not.toContain("DisbursementNeedsPermission");
  expect(container.textContent).not.toContain("SupplierDisbursementUnavailable");
}

const panelTone = () => screen.getByTestId("deal-next-step").getAttribute("data-tone");

afterEach(() => {
  cleanup();
  queryResults.clear();
  permissions.clear();
});

describe("a CLOSED deal whose DISBURSEMENT stage is NOT_APPLICABLE", () => {
  test("is a finished deal, not one waiting on something, and offers no payment action or refusal", () => {
    arrange(FINISHED_NA_STAGES);
    const { container } = renderCockpit();

    expect(panelTone()).toBe("DONE");
    expect(screen.queryByTestId("deal-stopped")).toBeNull();
    expectNoPaymentActionOrRefusal(container);
  });

  test("a caller without the confirmation permission gets the same answer: not needed, not 'ask a manager'", () => {
    arrange(FINISHED_NA_STAGES);
    permissions.delete(PERMISSIONS.CONFIRM_FINANCE_DISBURSEMENT);
    const { container } = renderCockpit();

    expect(panelTone()).toBe("DONE");
    expectNoPaymentActionOrRefusal(container);
  });
});

/**
 * SCRUM-629 F-07 self-attack: a deal with no required document gets a
 * NOT_APPLICABLE documents stage. Read as "documents incomplete", it would send
 * every such deal's approver to a documents step that does not exist instead of
 * the credit decision — a dead end on exactly the deals F-07 is for.
 */
describe("an UNDER_REVIEW deal whose documents stage is NOT_APPLICABLE", () => {
  const underReview = (deliveryState: string) => {
    permissions.add(PERMISSIONS.APPROVE_FINANCE_APPLICATION);
    queryResults.set(
      COCKPIT_QUERY,
      cockpit({
        status: "UNDER_REVIEW",
        stages: [
          { key: "APPLICATION", state: "COMPLETE", authority: "DEALER" },
          { key: "CREDIT_DECISION", state: "CURRENT", authority: "MIRROR" },
          { key: "APPROVED_PURCHASE", state: "PENDING", authority: "MIRROR" },
          { key: "DELIVERY_ACTIONS", state: deliveryState, authority: "DEALER" },
          { key: "DISBURSEMENT", state: "PENDING", authority: "MIRROR" },
          { key: "HANDOVER", state: "PENDING", authority: "DEALER" },
          { key: "SETTLEMENT", state: "PENDING", authority: "DEALER" },
        ],
      })
    );
    queryResults.set(GET_QUERY, application({ status: "UNDER_REVIEW" }));
  };

  test("the approver is offered the credit decision, not a documents step", () => {
    underReview("NOT_APPLICABLE");
    const { container } = renderCockpit();
    expect(screen.getByTestId("deal-next-step-action").textContent).toContain("RecordCreditDecisionAction");
    expect(container.textContent).not.toContain("CompleteDocumentsFirstAction");
    expect(container.textContent).not.toContain("CreditApprovalNeedsDocuments");
  });

  test("control: an outstanding documents stage still sends the approver to the documents first", () => {
    permissions.add(PERMISSIONS.VIEW_FINANCE_APPLICATIONS);
    permissions.add(PERMISSIONS.VERIFY_FINANCE_DOCUMENTS);
    underReview("BLOCKED");
    renderCockpit();
    const main = screen.getByTestId("deal-next-step-action").textContent;
    expect(main).toContain("CompleteDocumentsFirstAction");
    expect(main).not.toContain("RecordCreditDecisionAction");
  });

  test("an approver who cannot touch the documents is told who does, and is not offered the approval as the step", () => {
    underReview("BLOCKED");
    renderCockpit();
    expect(screen.getByTestId("deal-next-step-note").textContent).toContain("DocumentsNeedUploader");
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
    // Recording the decision (a rejection needs no documents) stays one quiet click away.
    expect(screen.getByTestId("deal-next-step-secondary").textContent).toContain("RecordCreditDecisionAction");
  });
});

describe("live-stage selection skips a NOT_APPLICABLE stage", () => {
  const currentStep = () => screen.getByTestId("deal-steps").querySelector('[aria-current="step"]');

  test("the stage after it is the live one, and the payment stage is not", () => {
    arrange(
      FINISHED_NA_STAGES.map((stage) =>
        stage.key === "SETTLEMENT"
          ? { key: "SETTLEMENT", state: "BLOCKED", blocker: "AwaitingSettlement", authority: "DEALER" }
          : stage
      )
    );
    const { container } = renderCockpit();

    expect(currentStep()?.getAttribute("data-step")).toBe("COLLECTION");
    expect(panelTone()).toBe("NOW");
    expectNoPaymentActionOrRefusal(container);
  });

  test("a NOT_APPLICABLE stage does not stop the deal reading as unfinished while another stage is live", () => {
    // The server always makes the first unfinished reachable stage live, so the
    // shape to guard is NA + a BLOCKED settlement, never NA + PENDING alone.
    arrange(
      FINISHED_NA_STAGES.map((stage) => (stage.key === "SETTLEMENT" ? { ...stage, state: "BLOCKED" } : stage))
    );
    renderCockpit();
    expect(panelTone()).toBe("NOW");
    expect(screen.queryByTestId("deal-stopped")).toBeNull();
  });
});
