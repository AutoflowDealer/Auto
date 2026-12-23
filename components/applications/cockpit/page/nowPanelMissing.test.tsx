/** SCRUM-1206: what else is missing before the sale closes, from the server's own checks, as rows on the panel. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { ClosingReadinessView } from "../DealClosingReadinessList";
import { renderNowPanel, step, wordsIn } from "./__fixtures__/renderNowPanel";
import {
  costsOf, financedDeal, handoverStopped, mayHandOver, readinessOf, stagesAt, type Costs,
} from "./__fixtures__/testDeals";
import { unrecordedCosts } from "./dealCostGaps";

afterEach(cleanup);

const ar = wordsIn("ar");
type Check = Pick<ClosingReadinessView["checks"][number], "key" | "status"> &
  Partial<Pick<ClosingReadinessView["checks"][number], "reason" | "reasonCode">>;
const blocked = (...checks: Check[]) => ({
  asked: true, failed: false, readiness: readinessOf("BLOCKED", checks as ClosingReadinessView["checks"]),
});
const atHandover = { decision: mayHandOver, action: step("RegisterHandoverAction") };
const row = (id: string) => screen.getByTestId(`deal-missing-closing-${id}`);
const gapsOf = (costs: Costs) => ({ costGaps: unrecordedCosts(costs, ar) });
const served = (panel: Costs) => {
  if (!panel.costs) throw new Error("This fixture has costs.");
  return panel.costs;
};

const INVOICE = { key: "LEGAL_INVOICE_RECORDED", status: "BLOCKED", reason: "No legal invoice" } as const;

describe("before the handover", () => {
  test("only what will stop the close is listed, with the button that puts it right", () => {
    const recordInvoice = vi.fn();
    const closing = blocked(
      INVOICE,
      { key: "RECOGNITION_PERIOD_OPEN", status: "BLOCKED", reason: "No handover", reasonCode: "RECOGNITION_HANDOVER_PENDING" },
      { key: "COSTS_CLOSABLE", status: "READY" },
    );
    renderNowPanel({ ...atHandover, closing, recordInvoice });
    expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("قبل ما نسكّر البيع");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.click(within(row("LEGAL_INVOICE_RECORDED")).getByRole("button", { name: "سجّل الفاتورة: الفاتورة القانونية" }));
    expect(recordInvoice).toHaveBeenCalledOnce();
  });

  test("a reason this page has no plain words for is said in the app's own words, never dropped", () => {
    renderNowPanel({ ...atHandover, closing: blocked({ ...INVOICE, reasonCode: "LEGAL_INVOICE_WRONG_ISSUER" }) });
    expect(row("LEGAL_INVOICE_RECORDED").textContent).toContain(ar("ClosingReason_LEGAL_INVOICE_WRONG_ISSUER"));
  });

  test.each([
    ["en", "We could not check what is missing."],
    ["ar", "ما قدرنا نفحص شو ناقص."],
  ] as const)("a closing check that failed is said, not left out (%s)", (language, words) => {
    renderNowPanel({ ...atHandover, closing: { asked: true, readiness: undefined, failed: true }, language });
    expect(row("check").textContent).toContain(words);
  });

  test("the excess that stops the handover is not said a second time as a closing row", () => {
    const readiness = readinessOf("UNAVAILABLE", [], { unavailableReasonCode: "EXCESS_SHAPE_UNSUPPORTED" });
    const opened = vi.fn();
    renderNowPanel({
      ...atHandover,
      decision: handoverStopped("ACCOUNTING", ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"]),
      closing: { asked: true, readiness, failed: false },
      ...gapsOf(costsOf("FEE_MISSING")),
      open: () => opened,
    });
    expect(screen.queryByTestId("deal-missing-closing-check")).toBeNull();
    fireEvent.click(within(row("COSTS")).getByRole("button"));
    expect(opened).toHaveBeenCalledOnce();
  });
});

describe("the costs", () => {
  test("the one cost nobody recorded is named, with what it should be", () => {
    renderNowPanel({ ...atHandover, ...gapsOf(costsOf("FEE_MISSING")) });
    expect(row("COSTS").textContent).toMatch(/رسوم التنفيذ.*المتوقع 500 د\.أ/);
  });

  test("a kind of cost this build does not know is an other cost, and its code is never shown", () => {
    const panel = costsOf("FEE_MISSING");
    const costs = served(panel);
    const lines = costs.lines.map((line) => ({ ...line, feeType: "SOMETHING_NEW", description: undefined }));
    renderNowPanel({ ...atHandover, ...gapsOf({ ...panel, costs: { ...costs, lines } }) });
    expect(row("COSTS").textContent).toContain(ar("FeeTypeOtherClosing"));
    expect(document.body.textContent).not.toContain("SOMETHING_NEW");
  });

  test("several are counted: a line, the execution fee and a fee the company expects", () => {
    const panel = costsOf("FEE_MISSING");
    renderNowPanel({
      ...atHandover,
      ...gapsOf({
        ...panel,
        costs: {
          ...served(panel),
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
      }),
    });
    expect(row("COSTS").textContent).toContain("ناقص 3 مصاريف");
  });

  test("a cost the closing check also reports keeps the check's other reasons", () => {
    renderNowPanel({
      ...atHandover,
      ...gapsOf(costsOf("FEE_MISSING")),
      closing: blocked(
        { key: "COSTS_CLOSABLE", status: "BLOCKED", reason: "x", reasonCode: "COSTS_AWAITING_ACTUAL" },
        { key: "HANDOVER_COSTS_PAID", status: "BLOCKED", reason: "y", reasonCode: "HANDOVER_COSTS_UNPAID" },
      ),
    });
    expect(row("COSTS").textContent).toContain("رسوم التنفيذ ناقصة");
    expect(row("COSTS").textContent).toContain("سجّل كيف اندفع كل مصروف.");
  });
});

describe("at the close", () => {
  const atClose = {
    deal: financedDeal({ stages: stagesAt("SETTLEMENT"), expectedPaymentRegistered: true }),
    action: step("FinalizeDealAction", { onStart: undefined, unavailableReasonKey: "FinalizeNeedsClosingReadiness" }),
  };

  test("what is done is listed too, and the first thing that can be done here is the main button", () => {
    const recordInvoice = vi.fn();
    renderNowPanel({ ...atClose, closing: blocked({ key: "COSTS_CLOSABLE", status: "READY" }, INVOICE), recordInvoice, language: "en" });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("The sale cannot close yet");
    expect(screen.getAllByRole("listitem").map((item) => item.dataset.done)).toEqual(["true", "true", "false"]);
    // The row gives its button to the panel, so there is one and not two.
    fireEvent.click(screen.getByRole("button", { name: "Record invoice" }));
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(recordInvoice).toHaveBeenCalledOnce();
  });

  test("a check that did not finish never says that the sale can close", () => {
    const action = step("FinalizeDealAction", { onStart: undefined, unavailableReasonKey: "FinalizeWaitsForReadiness" });
    renderNowPanel({ ...atClose, action, closing: { asked: true, readiness: undefined, failed: true } });
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("لا تسكّر البيع لسا، الفحص ما اكتمل");
    expect(screen.getByRole("button", { name: "افحص مرة ثانية" })).toBeTruthy();
  });
});
