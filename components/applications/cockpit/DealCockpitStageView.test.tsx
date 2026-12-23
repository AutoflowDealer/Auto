/**
 * SCRUM-966 corrections of completed finance steps, and the `?stage=` deep link.
 *
 * Real `deriveDealStages` output is rendered through the real container, so what
 * is offered is read off what an operator would see.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { openOptions } from "./page/__fixtures__/openDealPage";
import type { Id } from "../../../convex/_generated/dataModel";
import { deriveDealStages } from "@/convex/utils/financingEconomics";
import type { DealStageFacts } from "@/convex/utils/financingEconomics";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));

vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({
    code: "JOD",
    symbol: "JD",
    displayLabel: "Jordanian Dinar",
    format: (n: number) => `JD ${n}`,
    formatCompact: (n: number) => String(n),
    scale: 3,
  }),
}));

vi.mock("@/components/accounting/AccountingTabShared", () => ({
  scaleForCurrency: () => 3,
}));

const stubs = vi.hoisted(() => ({
  queryResults: new Map<string, unknown>(),
  permissions: new Set<string>(),
  replace: vi.fn(),
  approvePurchase: vi.fn().mockResolvedValue(null),
  reopenApproval: vi.fn().mockResolvedValue({ economicsStamp: "v2|8" }),
  recordQuotation: vi.fn().mockResolvedValue(null),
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
    useQuery: (reference: never, args: unknown) =>
      args === "skip" ? undefined : stubs.queryResults.get(getFunctionName(reference)),
    useQueries: (queries: Record<string, { query: never; args: unknown }>) =>
      Object.fromEntries(
        Object.entries(queries).map(([key, { query }]) => [key, stubs.queryResults.get(getFunctionName(query))]),
      ),
    useMutation: (reference: never) => {
      const functionName = getFunctionName(reference);
      if (functionName === "financingEconomics:approveDealerPurchaseAmount") return stubs.approvePurchase;
      if (functionName === "financingEconomics:reopenApproval") return stubs.reopenApproval;
      if (functionName === "financingEconomics:recordSubmittedQuotation") return stubs.recordQuotation;
      return async () => null;
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: stubs.replace, push: vi.fn() }),
}));

vi.mock("@/components/ui/sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { DealCockpit, type FinanceDecisionWiring } from "./DealCockpit";
import type { StageDeepLink } from "./dealStepView";

const { queryResults, permissions } = stubs;
const ORG = "org1" as Id<"organizations">;
const APP = "app_2048" as Id<"financeApplications">;

const facts = (overrides: Partial<DealStageFacts>): DealStageFacts => ({
  status: "APPROVED",
  creditDecision: "APPROVED",
  appraisalStatus: "FINALIZED",
  approvedDealerPurchaseAmountMinor: 12_500_000,
  documentRulesApply: true,
  requiredDocumentsComplete: true,
  ...overrides,
});

function renderDeal(
  overrides: Partial<DealStageFacts>,
  {
    stageDeepLink,
    salespersonId = "user_sales",
    deliveredApprovalCorrection,
  }: Pick<FinanceDecisionWiring, "deliveredApprovalCorrection"> & {
    stageDeepLink?: StageDeepLink;
    salespersonId?: string;
  } = {},
) {
  const stages = deriveDealStages(facts(overrides));
  queryResults.set("dealWorkspace:financedDealCockpit", {
    dealKind: "FINANCED",
    dealRef: APP,
    applicationId: APP,
    saleId: null,
    canonicalSaleId: null,
    status: overrides.status ?? "APPROVED",
    createdAt: Date.UTC(2026, 6, 28),
    updatedAt: Date.UTC(2026, 7, 9),
    economicsStamp: "v2|7",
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
  });
  queryResults.set("applications:get", {
    _id: APP,
    quoteId: "quote_1",
    status: overrides.status ?? "APPROVED",
    salespersonId,
    companyId: "company_1",
    economicsCurrency: "JOD",
    quote: { totalFinancedAmount: 15000 },
    vehicle: { sourceType: "OWNED" },
    deposits: [],
    hasExternalFinancier: true,
    canSettleDirectToSupplier: false,
    directRouteRefusal: null,
  });
  queryResults.set("financingEconomics:getEconomics", {
    deliveredApprovalCorrection,
    application: {
      _id: APP,
      salespersonId,
      status: overrides.status ?? "APPROVED",
      economicsCurrency: "JOD",
      submittedQuotationMinor: 15_000_000,
    },
    appraisals: [{
      _id: "appraisal_one",
      appraisalAmountMinor: 14_000_000,
      providerType: "FINANCE_COMPANY",
      status: "APPROVED",
      appraisedAt: 1,
    }],
  });
  queryResults.set("financingEconomics:suggestQuotationForApplication", { available: false, reason: "No calculation in this fixture." });
  return render(<DealCockpit orgId={ORG} applicationId={APP} stageDeepLink={stageDeepLink} />);
}

afterEach(() => {
  cleanup();
  queryResults.clear();
  permissions.clear();
  stubs.replace.mockClear();
  stubs.approvePurchase.mockClear();
  stubs.reopenApproval.mockClear();
  stubs.recordQuotation.mockClear();
});

/** A correction of a passed step, as the Options menu offers it: the menu is opened first. */
const correction = (name: string) => {
  openOptions();
  return screen.queryByRole("menuitem", { name });
};
const choose = (name: string) => fireEvent.click(correction(name)!);

describe("SCRUM-966 completed finance steps on an open deal", () => {
  test.each([
    ["APPROVED_PURCHASE", "approve:finance_application", "CorrectApprovedPurchaseAction", "ReopenApprovedPurchaseTitle", "ReopenApprovalWhatHappensNext"],
    ["APPRAISAL", "review:finance_application", "ReplaceAppraisalAction", "ReplaceAppraisalTitle", "ReappraisalReopensApproval"],
  ])("%s opens the existing correction with its impact visible before submission", (_stage, permission, action, title, impact) => {
    permissions.add("view:finance_applications");
    permissions.add(permission);
    renderDeal({});
    choose(action);
    expect(screen.getByRole("dialog", { name: title }).textContent).toContain(impact);
  });

  test.each([
    ["an unqualified viewer", {}, false, "user_sales"],
    ["the deal's own approver", {}, true, "user_manager"],
    ["an approver after handover", { vehicleHandoverAt: 1 }, true, "user_sales"],
  ] as const)("keeps the completed approval read-only for %s", (_scenario, overrides, canApprove, salespersonId) => {
    permissions.add("view:finance_applications");
    if (canApprove) permissions.add("approve:finance_application");
    renderDeal(overrides, { salespersonId });
    expect(correction("CorrectApprovedPurchaseAction")).toBeNull();
    expect(correction("CorrectDeliveredApprovalAction")).toBeNull();
  });

  test("corrects a delivered deal's approval with the evidence reference and reviewed economics stamp", async () => {
    for (const permission of ["view:finance_applications", "view:finance", "approve:finance_application"]) {
      permissions.add(permission);
    }
    renderDeal({ vehicleHandoverAt: 1 }, {
      deliveredApprovalCorrection: {
        currentAmountMinor: 12_500_000,
        economicsStamp: "reviewed-delivered-figures",
      },
    });
    const action = "CorrectDeliveredApprovalAction";
    choose(action);
    const dialog = within(screen.getByRole("dialog", { name: action }));
    expect(dialog.getByText("CorrectDeliveredApprovalDesc")).toBeTruthy();
    fireEvent.change(dialog.getByLabelText("ApprovedAmountLabel"), { target: { value: "12600" } });
    fireEvent.change(dialog.getByLabelText("ApprovedFinancingAmountLabel"), { target: { value: "10710" } });
    fireEvent.change(dialog.getByLabelText("ReopenApprovalReasonLabel"), { target: { value: "Corrected approval letter" } });
    const submit = dialog.getByRole<HTMLButtonElement>("button", { name: action });
    expect(submit.disabled).toBe(true);
    fireEvent.change(dialog.getByLabelText("DeliveredApprovalReferenceLabel"), { target: { value: " FIN-CORR-19 " } });
    fireEvent.click(submit);
    await waitFor(() => expect(stubs.approvePurchase).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      orgId: ORG, applicationId: APP, basis: "MANUAL", approvedAmountMinor: 12_600_000, approvedFinancingAmountMinor: 10_710_000,
      notes: "Corrected approval letter",
      deliveredDealCorrection: { economicsStamp: "reviewed-delivered-figures", confirmationReference: "FIN-CORR-19" },
    })));
  });

  test.each([
    ["a settled approval", {}],
    ["an approval with an unresolved gap", { rawAppraisalGapMinor: 1_000, gapResolution: "PENDING_NEGOTIATION" }],
  ] as const)("withdraws %s with its existing reason before correcting the submitted quotation", async (_scenario, overrides) => {
    permissions.add("view:finance_applications");
    permissions.add("create:finance_application");
    permissions.add("approve:finance_application");
    renderDeal(overrides);
    choose("CorrectSubmittedQuotationAction");
    const withdrawal = within(screen.getByRole("dialog", { name: "ReopenApprovedPurchaseTitle" }));
    expect(withdrawal.getByText("ReopenForQuotationImpact")).toBeTruthy();
    fireEvent.change(withdrawal.getByLabelText("ReopenApprovalReasonLabel"), {
      target: { value: "Correct the quotation we actually sent" },
    });
    fireEvent.click(withdrawal.getByRole("button", { name: "ReopenForQuotationAction" }));

    const quotation = within(await screen.findByRole("dialog", { name: "RecordQuotationTitle" }));
    expect(stubs.reopenApproval).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ economicsStamp: "v2|7" }));
    expect(screen.queryByRole("dialog", { name: "RecordApprovedPurchaseTitle" })).toBeNull();
    fireEvent.change(quotation.getByLabelText("QuotationAmountLabel"), { target: { value: "12000" } });
    fireEvent.click(quotation.getByRole("button", { name: "RecordQuotationAction" }));
    await waitFor(() => expect(stubs.recordQuotation).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      submittedQuotationMinor: 12_000_000,
      expectedEconomicsStamp: "v2|8",
    })));
  });

  test("a quotation recorder can correct an unapproved quote and needs an approver once an approval exists", () => {
    permissions.add("view:finance_applications");
    permissions.add("create:finance_application");
    const approved = renderDeal({});
    expect(correction("CorrectSubmittedQuotationAction")).toBeNull();
    approved.unmount();

    renderDeal({ approvedDealerPurchaseAmountMinor: undefined });
    choose("CorrectSubmittedQuotationAction");
    expect(screen.getByRole("dialog", { name: "RecordQuotationTitle" })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "ReopenApprovedPurchaseTitle" })).toBeNull();
  });
});

const openedSections = () =>
  Array.from(document.querySelectorAll('button[id^="deal-section-"][aria-expanded="true"]')).map((button) => button.id);

describe("O3 -- the ?stage= deep link", () => {
  const link = (value: string | null) => {
    const onChange = vi.fn();
    return { value, onChange } satisfies StageDeepLink;
  };

  test("a valid link opens the section that holds that step", () => {
    renderDeal({}, { stageDeepLink: link("SETTLEMENT") });
    expect(openedSections()).toEqual(["deal-section-finance-button"]);
  });

  test.each(["NOPE", "", "handover", "__proto__", "HANDOVER"])("%j opens nothing", (value) => {
    renderDeal({}, { stageDeepLink: link(value) });
    expect(openedSections()).toEqual([]);
  });

  test("a link to the live step is cleared: the page already shows it", () => {
    const deepLink = link("HANDOVER");
    renderDeal({}, { stageDeepLink: deepLink });
    expect(deepLink.onChange).toHaveBeenLastCalledWith(null);
  });
});
describe("ROUND 2 -- the redirect to the sale keeps the viewed step", () => {
  const withCanonicalSale = (stageDeepLink: StageDeepLink | undefined) => {
    renderDeal({}, { stageDeepLink });
    cleanup();
    stubs.replace.mockClear();
    const cockpit = queryResults.get("dealWorkspace:financedDealCockpit") as Record<string, unknown>;
    queryResults.set("dealWorkspace:financedDealCockpit", { ...cockpit, canonicalSaleId: "sale_9" });
    return render(<DealCockpit orgId={ORG} applicationId={APP} stageDeepLink={stageDeepLink} />);
  };
  test("?stage=SETTLEMENT travels with the redirect", () => {
    withCanonicalSale({ value: "SETTLEMENT", onChange: vi.fn() });
    expect(stubs.replace).toHaveBeenCalledWith("/org1/sales/sale_9/deal?stage=SETTLEMENT");
  });
  test("control: no viewed step, a bare sale URL", () => {
    withCanonicalSale({ value: null, onChange: vi.fn() });
    expect(stubs.replace).toHaveBeenCalledWith("/org1/sales/sale_9/deal");
  });
});
