/** The new deal page (SCRUM-1206), rendered with the real texts: what a dealer reads, not which component drew it. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { dictionaries } from "@/lib/i18n/dictionaries";

const language = vi.hoisted(() => ({ locale: "ar" as "ar" | "en" }));
const reads = vi.hoisted(() => ({ receiptsFail: false }));

vi.mock("convex/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("convex/react")>()),
  useQuery: (reference: FunctionReference<"query">) => {
    if (reads.receiptsFail && getFunctionName(reference) === "paymentVouchers:listQuoteReceipts") {
      throw new Error("receipts unavailable");
    }
    return undefined;
  },
  useQueries: () => ({}),
  useMutation: () => vi.fn(),
}));
// The deposit dialog's part must render here: a part that fails takes its button off the panel.
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries[language.locale] as Record<string, string>)[key] ?? key,
    isRtl: language.locale === "ar",
    locale: language.locale,
  }),
}));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({ code: "JOD", symbol: "د.أ", displayLabel: "JOD", format: (n: number) => `${n} JOD`, formatCompact: String }),
}));

import { DealCockpitView } from "../DealCockpitView";
import type { WorkflowAction } from "../DealWorkflowAction";
import type { StopCode } from "./dealHandoverAnswer";
import {
  basePageProps, cannotTell, costsOf, financedDeal, handoverStopped, mayHandOver, NOW, overviewOf, readinessOf, stagesAt,
  type PageProps,
} from "./__fixtures__/testDeals";

const page = (props: Partial<PageProps>) => render(<DealCockpitView {...basePageProps} deal={financedDeal()} {...props} />);
const panel = () => screen.getByTestId("deal-next-step");
const step = (stageKey: string, actionKey: string, rest: Partial<WorkflowAction> = {}): WorkflowAction => ({
  stageKey, actionKey, onStart: vi.fn(), ...rest,
});
const handOver = step("HANDOVER", "RegisterHandoverAction");
const loaded = (data: ReturnType<typeof overviewOf>) => ({ data, loading: false });
const READY = "السيارة جاهزة للتسليم";
const DO_NOT = "لا تسلّم السيارة لسا";

beforeEach(() => {
  language.locale = "ar";
  reads.receiptsFail = false;
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("whose turn it is", () => {
  test("an application the company has: how long we have waited, and the answer's button", () => {
    const answer = step("CREDIT_DECISION", "RecordCreditDecisionAction");
    page({ deal: financedDeal({ status: "UNDER_REVIEW", stages: stagesAt("CREDIT_DECISION") }), workflowAction: answer });
    expect(panel().textContent).toContain("ناطرين شركة التمويل من 3 أيام");
    fireEvent.click(within(panel()).getByRole("button", { name: "سجّل ردهم" }));
    expect(answer.onStart).toHaveBeenCalledOnce();
  });

  test("a step somebody else has names them, says why, and offers no button", () => {
    page({
      deal: financedDeal({ stages: stagesAt("SETTLEMENT") }),
      workflowAction: step("SETTLEMENT", "FinalizeDealAction", { unavailableReasonKey: "FinalizeNeedsPermission" }),
      closingChecklist: { readiness: readinessOf("READY", []) },
    });
    expect(panel().textContent).toContain("المطلوب هلأ من المحاسب");
    expect(panel().textContent).toContain("كل شي جاهز، المحاسب بيسكّر البيع");
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
  });

  test("after the close we wait for the company's money, and record it when it comes", () => {
    page({
      deal: financedDeal({ status: "CLOSED", stages: stagesAt("DISBURSEMENT") }),
      workflowAction: step("DISBURSEMENT", "ConfirmDisbursement"),
    });
    expect(panel().textContent).toContain("ناطرين شركة التمويل");
    expect(within(panel()).getByRole("button", { name: "وصلت الفلوس" })).toBeTruthy();
  });

  test("a closing check that has not answered is not called ready", () => {
    page({
      deal: financedDeal({ stages: stagesAt("SETTLEMENT") }),
      workflowAction: step("SETTLEMENT", "FinalizeDealAction", { unavailableReasonKey: "FinalizeNeedsPermission" }),
      closingChecklist: { readiness: undefined },
    });
    expect(panel().textContent).not.toContain("جاهز");
  });
});

describe("the handover: the server's answer wins", () => {
  test("it says yes: ready, with the handover's button", () => {
    page({ workflowAction: handOver, handoverDecision: mayHandOver });
    expect(within(panel()).getByRole("heading", { level: 2 }).textContent).toBe(READY);
    expect(within(panel()).getByRole("button", { name: "سجّل التسليم" })).toBeTruthy();
  });

  test("it says no while the page's own model offers the step: every reason is shown and the step is not", () => {
    page({
      workflowAction: handOver,
      handoverDecision: handoverStopped("ACCOUNTING", ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE", "FIRST_PAYMENT_PROOF_MISSING"]),
    });
    expect(panel().textContent).toContain(DO_NOT);
    expect(panel().textContent).toContain("المطلوب هلأ من المحاسب");
    expect(panel().textContent).toContain("أرقام الموافقة مش مطابقة");
    expect(screen.getByTestId("deal-missing-stop-FIRST_PAYMENT_PROOF_MISSING").textContent).toContain("الدفعة الأولى لسا ناقصة");
    expect(within(panel()).queryByRole("button", { name: "سجّل التسليم" })).toBeNull();
  });

  // Opening a section is not the step: nobody can put the approved figures right from there.
  test("a stop nobody can put right on this page has no main button; one they can, has", () => {
    const quoteDepositReceipts = {
      orgId: "org_1", quoteId: "q1", receiptQuoteId: "q1", canRecord: true, hasPendingRequest: false,
    } as unknown as PageProps["quoteDepositReceipts"];
    const financingPlan: PageProps["financingPlan"] = {
      facts: {
        financierName: "بنك الاختبار", currency: "JOD", vehiclePrice: 9_000, downPayment: 900, termMonths: 48,
        monthlyInstallment: 190, totalFinancedAmount: 8_100, nationalId: null,
      },
      formatMajor: (major, currency) => `${major} ${currency}`,
    };
    const stopped = (code: StopCode) => page({
      workflowAction: handOver, quoteDepositReceipts, financingPlan,
      handoverDecision: handoverStopped("ACCOUNTING", [code]),
    });
    stopped("HANDOVER_APPROVAL_FIGURES_UNPOSTABLE");
    expect(panel().textContent).toContain(DO_NOT);
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
    cleanup();
    stopped("FIRST_PAYMENT_PROOF_MISSING");
    expect(screen.getByTestId("deal-next-step-action").textContent).toBe("سجّل دفعة العميل");
  });

  test("an approval above the approved value asks for the missing first payment, not for a review", () => {
    page({
      deal: financedDeal({ money: { forward: { dueMinor: 0, depositMinor: 0, approvalExcessMinor: 250_000, contributionMinor: 0, onBooksMinor: 0 } } }),
      financialOverview: loaded(overviewOf({ approvedPurchaseAmountMinor: 9_000_000, customerFirstPaymentMinor: 1_150_000, customerPaidToDealer: { heldDepositMinor: 100_000, totalMinor: 100_000 }, supplier: { consigned: true, direction: "NOT_INVOLVED", amountMinor: null, route: "DIRECT_TO_SUPPLIER" } })),
      workflowAction: handOver,
      handoverDecision: handoverStopped("ACCOUNTING", ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"]),
      closingChecklist: { readiness: readinessOf("UNAVAILABLE", [], { unavailableReasonCode: "EXCESS_FIRST_PAYMENT_UNPROVEN" } as never) },
    });
    expect(panel().textContent).toMatch(/معنا 100 .*وهي 1,150 .*250 .*إلنا/);
    expect(panel().textContent).not.toContain("المحاسب");
  });

  test.each([
    ["failed", { state: "FAILED" }],
    ["still loading", { state: "LOADING" }],
    ["could not tell", cannotTell],
    ["does not cover the deal", { state: "ANSWERED", decision: null }],
    ["was never asked", undefined],
  ] as const)("a read that %s never says the car is ready", (_, handoverDecision) => {
    page({ workflowAction: handOver, handoverDecision });
    expect(panel().textContent).not.toContain("جاهزة");
  });

  test("a read that failed offers to check again and not the handover", () => {
    page({ workflowAction: handOver, handoverDecision: { state: "FAILED" } });
    expect(within(panel()).queryByRole("button", { name: "سجّل التسليم" })).toBeNull();
    expect(within(panel()).getByRole("button").textContent).toBe("افحص مرة ثانية");
  });

  // The deposit dialog lives in "Deposit receipts": when that part cannot be read, nothing can open it.
  test("when the deposit receipts cannot be read, the panel says so and opens Papers instead of a dead button", () => {
    reads.receiptsFail = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    page({
      workflowAction: handOver,
      quoteDepositReceipts: {
        orgId: "org_1", quoteId: "q1", receiptQuoteId: "q1", canRecord: true, hasPendingRequest: false,
      } as unknown as PageProps["quoteDepositReceipts"],
      handoverDecision: handoverStopped("CUSTOMER", ["FIRST_PAYMENT_PROOF_MISSING"]),
    });
    expect(within(panel()).queryByRole("button", { name: "سجّل دفعة العميل" })).toBeNull();
    expect(panel().textContent).toContain("ما قدرنا نجيب هالجزء");
    const papers = within(panel()).getByRole("button", { name: "السندات والأوراق" });
    fireEvent.click(papers);
    expect(screen.getByRole("button", { name: /السندات والأوراق/, expanded: true })).toBeTruthy();
  });

  test("an answer the server could not reach offers no handover", () => {
    page({ workflowAction: handOver, handoverDecision: cannotTell });
    expect(within(panel()).getByRole("button").textContent).toBe("افحص مرة ثانية");
  });

  test("every reason the server can give is a sentence in both languages", () => {
    const codes: StopCode[] = [
      "NOT_APPROVED", "ALREADY_HANDED_OVER", "DEALER_ECONOMICS_NOT_READY", "UNSUPPORTED_CURRENCY",
      "APPROVED_AMOUNT_CURRENCY_UNKNOWN", "DEPOSIT_REQUEST_WAITING", "FIRST_PAYMENT_CAPACITY", "FIRST_PAYMENT_PROOF_MISSING",
      "FIRST_PAYMENT_PROOF_UNAVAILABLE", "CASH_HANDOVER_BALANCE_UNAPPROVED", "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE",
      "TRANSITION_NOT_ALLOWED", "LEFT_THE_PIPELINE", "VEHICLE_MISSING_OR_DELETED", "REQUIRED_DOCUMENTS_INCOMPLETE",
      "VEHICLE_COMMITMENT_AMBIGUOUS",
    ];
    for (const locale of ["ar", "en"] as const) {
      language.locale = locale;
      page({ workflowAction: handOver, handoverDecision: handoverStopped("ACCOUNTING", codes as never) });
      expect(within(panel()).getAllByRole("listitem")).toHaveLength(codes.length - 1);
      expect(panel().textContent).not.toMatch(/DealPage|[A-Z]+_[A-Z]+/);
      cleanup();
    }
  });
});

describe("what else is missing", () => {
  const invoiceMissing = readinessOf("BLOCKED", [
    { key: "LEGAL_INVOICE_RECORDED", status: "BLOCKED", reason: "No legal invoice" },
    { key: "RECOGNITION_PERIOD_OPEN", status: "BLOCKED", reason: "No handover", reasonCode: "RECOGNITION_HANDOVER_PENDING" },
    { key: "COSTS_CLOSABLE", status: "READY" },
  ] as never);

  test("what will stop the close is on the panel before the handover, and only that", () => {
    const onRecord = vi.fn();
    page({
      workflowAction: handOver, handoverDecision: mayHandOver, handoverCosts: costsOf("NONE"),
      closingChecklist: { readiness: invoiceMissing, legalInvoice: { onRecord } },
    });
    expect(within(panel()).getAllByRole("listitem")).toHaveLength(1);
    const row = screen.getByTestId("deal-missing-closing-LEGAL_INVOICE_RECORDED");
    fireEvent.click(within(row).getByRole("button"));
    expect(onRecord).toHaveBeenCalledOnce();
  });

  test("a reason this page has no plain words for is said in the app's own words, never dropped", () => {
    page({
      workflowAction: handOver, handoverDecision: mayHandOver,
      closingChecklist: {
        readiness: readinessOf("BLOCKED", [
          { key: "LEGAL_INVOICE_RECORDED", status: "BLOCKED", reason: "Wrong issuer", reasonCode: "LEGAL_INVOICE_WRONG_ISSUER" },
        ] as never),
      },
    });
    const row = screen.getByTestId("deal-missing-closing-LEGAL_INVOICE_RECORDED");
    expect(row.textContent).toContain(dictionaries.ar.ClosingReason_LEGAL_INVOICE_WRONG_ISSUER);
  });

  test("a closing check that failed is said on the panel, not left out", () => {
    page({ workflowAction: handOver, handoverDecision: mayHandOver, closingChecklist: { readiness: undefined, serviceUnavailable: true } });
    expect(screen.getByTestId("deal-missing-closing-check").textContent).toContain("ما قدرنا نفحص شو ناقص");
  });

  test("a cost nobody recorded is still named when the check gives no verdict, and opens the costs", () => {
    page({
      workflowAction: handOver,
      handoverDecision: handoverStopped("ACCOUNTING", ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"]),
      handoverCosts: costsOf("FEE_MISSING"),
      closingChecklist: { readiness: readinessOf("UNAVAILABLE", [], { unavailableReasonCode: "EXCESS_SHAPE_UNSUPPORTED" } as never) },
    });
    // The excess is the panel's sentence already, so it is not a row as well.
    expect(screen.queryByTestId("deal-missing-closing-check")).toBeNull();
    fireEvent.click(within(screen.getByTestId("deal-missing-closing-COSTS")).getByRole("button"));
    expect(screen.getByRole("button", { name: /^المصاريف/, expanded: true })).toBeTruthy();
  });

  test("the one cost nobody recorded is named, on the row and beside the costs, with what it should be", () => {
    page({ workflowAction: handOver, handoverDecision: mayHandOver, handoverCosts: costsOf("FEE_MISSING") });
    const row = screen.getByTestId("deal-missing-closing-COSTS");
    expect(row.textContent).toContain("رسوم التنفيذ");
    expect(row.textContent).toContain("المتوقع 500 د.أ");
    expect(screen.getByRole("button", { name: /^المصاريف/ }).textContent).toContain("رسوم التنفيذ ناقصة");
  });

  test("a cost without a name of its own is said by its kind, never by the system's code", () => {
    const costs = costsOf("FEE_MISSING");
    const [line] = costs.costs!.lines;
    page({
      workflowAction: handOver, handoverDecision: mayHandOver,
      handoverCosts: { ...costs, costs: { ...costs.costs!, lines: [{ ...line!, feeType: "SOMETHING_NEW", description: undefined }] } },
    });
    const row = screen.getByTestId("deal-missing-closing-COSTS");
    expect(row.textContent).toContain(dictionaries.ar.FeeTypeOtherClosing);
    expect(document.body.textContent).not.toContain("SOMETHING_NEW");
  });

  test("several unrecorded costs are counted: a line, the execution fee and a fee the company expects", () => {
    const costs = costsOf("FEE_MISSING");
    page({
      workflowAction: handOver, handoverDecision: mayHandOver,
      handoverCosts: {
        ...costs,
        costs: {
          ...costs.costs!,
          executionFee: { expectedMinor: 200_000, boundFeeId: null, unrecorded: true, withheld: false, eligibleFeeIds: [] },
          expected: {
            source: "COMPANY_RULE_SNAPSHOT", currency: "JOD", expectedTotalMinor: 50_000, expectedTotalReason: null,
            actualTotalMinor: 0, differenceMinor: 50_000, unplannedLineIds: [],
            rows: [{
              templateIndex: 0, feeType: "STAMPS", description: undefined, expectedAmountMinor: 50_000,
              expectedAmountReason: null, duplicateIdentity: false, actual: null,
            }],
          },
        },
      },
    });
    expect(screen.getByTestId("deal-missing-closing-COSTS").textContent).toContain("ناقص 3 مصاريف");
    expect(screen.getByRole("button", { name: /^المصاريف/ }).textContent).toContain("ناقص 3 مصاريف");
  });

  test("a cost the closing check also reports keeps the check's other reasons", () => {
    page({
      workflowAction: handOver, handoverDecision: mayHandOver, handoverCosts: costsOf("FEE_MISSING"),
      closingChecklist: {
        readiness: readinessOf("BLOCKED", [
          { key: "COSTS_CLOSABLE", status: "BLOCKED", reason: "x", reasonCode: "COSTS_AWAITING_ACTUAL" },
          { key: "HANDOVER_COSTS_PAID", status: "BLOCKED", reason: "y", reasonCode: "HANDOVER_COSTS_UNPAID" },
        ] as never),
      },
    });
    const row = screen.getByTestId("deal-missing-closing-COSTS");
    expect(row.textContent).toContain("رسوم التنفيذ");
    expect(row.textContent).toContain(dictionaries.ar.DealPageWhy_HANDOVER_COSTS_UNPAID);
  });

  test("missing papers are listed beside the ready ones", () => {
    const deal = financedDeal({ status: "PENDING_DOCS", stages: stagesAt("DELIVERY_ACTIONS", "BLOCKED") });
    page({ deal: { ...deal, documents: deal.documents.map((doc, at) => (at === 1 ? { ...doc, status: "MISSING" as const } : doc)) } });
    const rows = within(panel()).getAllByRole("listitem");
    expect(rows.map((row) => row.dataset.done)).toEqual(["true", "false", "true"]);
    expect(rows[1]?.textContent).toContain("ناقصة");
  });
});

describe("where the money is", () => {
  test("someone who may not see the costs or the profit reads no figure of either, and is told they are withheld", () => {
    page({
      deal: financedDeal({ stages: stagesAt("SETTLEMENT") }),
      financialOverview: loaded(overviewOf({ profit: { available: false, reason: "CostAccessRequired" } })),
      handoverCosts: { ...costsOf("NONE"), costs: undefined },
      closingChecklist: { readiness: readinessOf("READY", []) },
    });
    expect(screen.getByTestId("deal-money-customer-held").textContent).toContain("1,500");
    expect(screen.queryByTestId("deal-money-profit")).toBeNull();
    const profitNotice = within(screen.getByTestId("deal-section-money")).getByText(dictionaries.ar.ProfitCostAccessRequired);
    expect(profitNotice.textContent).not.toMatch(/\d/);
    const costs = screen.getByTestId("deal-section-costs");
    const costsNotice = within(costs).getByTestId("deal-handover-costs");
    expect(costsNotice.textContent).toBe(dictionaries.ar.HandoverCostsUnavailable);
    expect(within(costs).queryByTestId("deal-handover-costs-totals")).toBeNull();
    // The section's own heading button is the only one: nothing offers to add a cost.
    expect(within(costs).getAllByRole("button")).toHaveLength(1);
    expect(costs.textContent).not.toMatch(/\d/);
  });

  test("someone who may not see the deal's money reads no figures at all, and one line saying so", () => {
    page({
      deal: financedDeal({ money: null, customerInvoiceState: "OPEN" }),
      financialOverview: loaded({ financialSummary: null } as never),
    });
    expect(screen.queryByText("وين الفلوس؟")).toBeNull();
    expect(screen.queryByTestId("deal-section-money")).toBeNull();
    expect(screen.getAllByText(dictionaries.ar.MoneyPanelHidden, { exact: false })).toHaveLength(1);
    expect(screen.getByTestId("deal-customer-invoice-state").textContent).toContain(dictionaries.ar.CustomerInvoiceStateOpen);
  });

  test("amounts recorded in a currency nobody can vouch for: said to everyone, with no figure", () => {
    page({ deal: financedDeal({ denomination: null, economicsRecorded: true, money: null }) });
    expect(screen.getByRole("alert").textContent).toContain(dictionaries.ar.EconomicsCurrencyUnusable);
  });

  // Its costs are already inside the price of the car: a card reading zero invites taking them off twice.
  test("a cash deal with no cost of its own lists none", () => {
    const { applicationId: _application, ...sale } = financedDeal();
    page({ deal: { ...sale, dealKind: "CASH", applicationId: null } as never });
    expect(screen.queryByTestId("deal-section-costs")).toBeNull();
  });

  test("a figure the server could not read is unknown, never zero", () => {
    page({ financialOverview: loaded(overviewOf({ customerPaidToDealer: null, approvedPurchaseAmountMinor: null })) });
    const cell = screen.getByTestId("deal-money-customer-held");
    expect(cell.textContent).toContain("مش معروف");
    expect(cell.textContent).not.toMatch(/(^|\D)0(\D|$)/);
  });

  test("before the close, the finance company's figure is the whole approved value, never only the financed part", () => {
    page({
      financialOverview: loaded(overviewOf({
        approvedPurchaseAmountMinor: 9_000_000,
        financier: {
          receivedMinor: null, fundedPortionMinor: 8_100_000,
          outstanding: { state: "NOT_YET_RECEIVABLE", amountMinor: null, basis: null },
        },
      })),
    });
    const financier = screen.getByTestId("deal-money-financier").textContent;
    expect(financier).toMatch(/9,000.*القيمة اللي وافقت عليها/);
    expect(financier).not.toContain("8,100");
  });

  test("figures that failed to load say so, and the rest of the page works", () => {
    page({
      financialOverview: { data: undefined, loading: false }, failedReads: { overview: true },
      workflowAction: handOver, handoverDecision: mayHandOver,
    });
    expect(screen.getByRole("alert").textContent).toBe("ما قدرنا نجيب الأرقام.");
    expect(panel().textContent).toContain(READY);
  });
});

describe("the closed sections", () => {
  test("all start closed; closing one again keeps what is inside it", () => {
    page({ handoverCosts: costsOf("PAID") });
    const costs = screen.getByRole("button", { name: /^المصاريف/ });
    expect(screen.queryAllByRole("button", { expanded: true })).toHaveLength(0);
    const inside = screen.getByTestId("deal-handover-costs");
    fireEvent.click(costs);
    fireEvent.click(costs);
    expect(costs.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("deal-handover-costs")).toBe(inside);
  });

  test("a link to an earlier step opens the section that holds it", () => {
    page({
      stageDeepLink: { value: "DELIVERY_ACTIONS", onChange: vi.fn() },
      documents: { items: [], canUpload: false, canVerify: false, uploadingRuleIds: new Set(), onUpload: vi.fn(), onVerify: vi.fn() },
    });
    expect(screen.getByRole("button", { expanded: true }).textContent).toContain("السندات والأوراق");
  });

  test("a deal that never had employee cash shows no custody", () => {
    page({ handoverCosts: costsOf("NONE"), custody: { records: [], loading: false, truncated: false, expectedTotalMinor: null, currency: "JOD", renderMovements: () => null } });
    expect(screen.queryByTestId("deal-custody")).toBeNull();
  });
});

describe("a deal that is not going forward", () => {
  test("stopped with a deposit: whose it is to decide, and the steps after it will not happen", () => {
    page({
      deal: financedDeal({ status: "REJECTED", stages: stagesAt("CREDIT_DECISION", "STOPPED") }),
      financialOverview: loaded(overviewOf({
        customerPaidToDealer: { heldDepositMinor: 500_000, totalMinor: 500_000 },
        profit: { available: false, reason: "DealCancelled" } as never,
      })),
      depositAwaitingResolution: true,
    });
    // No profit is promised on it any more.
    expect(screen.queryByTestId("deal-money-profit")).toBeNull();
    const stopped = screen.getByTestId("deal-stopped");
    expect(stopped.textContent).toContain("شركة التمويل رفضت الطلب");
    expect(stopped.textContent).toMatch(/لسا معنا عربون 500/);
    expect(within(stopped).queryByRole("button")).toBeNull();
    expect([...document.querySelectorAll("[data-step]")].map((step) => step.getAttribute("data-state"))).toEqual(["STOPPED", "NEVER", "NEVER", "NEVER"]);
  });

  test("a deal being unwound says that before anything else", () => {
    const onOpenChange = vi.fn();
    page({
      workflowAction: handOver, handoverDecision: mayHandOver,
      unwind: {
        status: { status: "ACTIVE" } as never, offered: true, open: false, submitting: false, error: null, formatMinor: String,
        onOpenChange, onStart: vi.fn(), onForwardReturn: vi.fn(), onFinish: vi.fn(), onAbandon: vi.fn(),
      },
      orgId: undefined,
    });
    expect(panel().textContent).not.toContain(READY);
    fireEvent.click(within(panel()).getByRole("button", { name: "كمّل إرجاع الصفقة" }));
    expect(onOpenChange).toHaveBeenCalledWith(true);
  });

  test("a finished deal: the profit for who may see it, and only that it is done for who may not", () => {
    const deal = financedDeal({ status: "CLOSED", stages: stagesAt(null) });
    const profit = deal.money?.profit;
    page({ deal, financialOverview: loaded(overviewOf({ profit: profit as never })) });
    // The books do not hold this figure yet, so it is a line that says so and never the headline.
    expect(panel().textContent).toContain("الربح: 1,350 د.أ (تقديري لحد القبض)");
    expect(panel().textContent).not.toContain("والربح 1,350");
    cleanup();
    page({ deal, financialOverview: loaded(overviewOf({ profit: { ...profit, basis: "ACCOUNTING_RESULT" } as never })) });
    expect(panel().textContent).toContain("كل الفلوس وصلت، والربح 1,350");
    cleanup();
    page({ deal, financialOverview: loaded(overviewOf({ profit: { available: false, reason: "CostAccessRequired" } })) });
    expect(panel().textContent).toContain("كل شي خلص، والفلوس وصلت");
    expect(panel().textContent).not.toContain("ربح");
    expect(screen.getByText(dictionaries.ar.ProfitCostAccessRequired)).toBeTruthy();
  });
});
