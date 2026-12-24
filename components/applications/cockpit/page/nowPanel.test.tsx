/** SCRUM-1206: the deal page's one panel, drawn from the server's own answer: whose turn, what to do, and why. */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { renderNowPanel, step, wordsIn, type Language } from "./__fixtures__/renderNowPanel";
import {
  cannotTell, decision, financedDeal, handoverStopped, mayHandOver, papersUnknown, papersWaitOn, papersYours, postedProfit, profitOf,
  readinessOf, stagesAt, overviewOf, paper,
} from "./__fixtures__/testDeals";
import type { StopCode } from "./dealHandoverAnswer";
import type { DealDecision, DealDecisionRead } from "./useDealPageDecision";

/** Every reason the server can give. A new one does not compile until it is listed. */
const STOP_CODES = Object.keys({
  NOT_APPROVED: true, ALREADY_HANDED_OVER: true, DEALER_ECONOMICS_NOT_READY: true, UNSUPPORTED_CURRENCY: true,
  APPROVED_AMOUNT_CURRENCY_UNKNOWN: true, DEPOSIT_REQUEST_WAITING: true, FIRST_PAYMENT_CAPACITY: true,
  FIRST_PAYMENT_PROOF_MISSING: true, FIRST_PAYMENT_PROOF_UNAVAILABLE: true, CASH_HANDOVER_BALANCE_UNAPPROVED: true,
  HANDOVER_APPROVAL_FIGURES_UNPOSTABLE: true, CLOSED_BY_FINALIZING_ONLY: true, TRANSITION_NOT_ALLOWED: true,
  LEFT_THE_PIPELINE: true, CASH_DEAL_CANNOT_BE_REJECTED: true, OWN_APPLICATION: true, VEHICLE_MISSING_OR_DELETED: true,
  REQUIRED_DOCUMENTS_INCOMPLETE: true, VEHICLE_COMMITMENT_AMBIGUOUS: true,
} satisfies Record<StopCode, true>) as StopCode[];

afterEach(cleanup);

const panel = () => screen.getByTestId("deal-next-step");
const title = () => screen.getByRole("heading", { level: 2 }).textContent;
const buttons = () => screen.queryAllByRole("button").map((button) => button.textContent);
const register = () => step("RegisterHandoverAction");
const READY: Record<Language, string> = { en: "The car is ready to hand over", ar: "السيارة جاهزة للتسليم" };

describe("the car may leave", () => {
  test.each([
    ["en", "Your turn", "Record handover"],
    ["ar", "المطلوب هلأ منك", "سجّل التسليم"],
  ] as const)("the server's own answer opens the handover (%s)", (language, turn, label) => {
    const action = register();
    renderNowPanel({ decision: mayHandOver, action, language });
    expect(title()).toBe(READY[language]);
    expect(panel().textContent).toContain(turn);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(action.onStart).toHaveBeenCalledOnce();
  });

  const loading: DealDecisionRead = { state: "LOADING" };
  const failed: DealDecisionRead = { state: "FAILED" };
  const contradiction = decision({ kind: "DO", action: "HAND_OVER" }, ["FIRST_PAYMENT_PROOF_MISSING"]);
  const later = decision({ kind: "DO", action: "CLOSE" } as unknown as DealDecision["now"]);
  test.each([
    ["loading", loading, "عم نتأكد إذا السيارة بتقدر تطلع"],
    ["failed", failed, "قبل ما تطلع السيارة، تأكد من الدفعة الأولى"],
    ["not certain", cannotTell, "لا تسلّم السيارة لسا، الفحص ما اكتمل"],
    ["contradictory", contradiction, "لا تسلّم السيارة لسا، الفحص ما اكتمل"],
    ["null", { state: "ANSWERED", decision: null } satisfies DealDecisionRead, "سلّم السيارة للعميل"],
    ["never asked", undefined, "سلّم السيارة للعميل"],
    ["of another mode", decision({ kind: "DO", action: "HAND_OVER" }, [], "STOPPED"), "سلّم السيارة للعميل"],
    ["about a step this build does not know", later, "سلّم السيارة للعميل"],
  ])("an answer that is %s never says that the car is ready", (_name, read, words) => {
    renderNowPanel({ decision: read, action: register() });
    expect(title()).toBe(words);
    expect(panel().textContent).not.toContain("جاهزة");
  });

  test.each([
    ["en", "We could not check", "Check again"],
    ["ar", "ما قدرنا نتأكد", "افحص مرة ثانية"],
  ] as const)("a check that did not finish offers only to check again (%s)", (language, turn, label) => {
    const checkAgain = vi.fn();
    renderNowPanel({ decision: cannotTell, action: register(), checkAgain, language });
    expect(panel().textContent).toContain(turn);
    expect(buttons()).toEqual([label]);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(checkAgain).toHaveBeenCalledOnce();
  });

  test("while the check loads there is no button to press", () => {
    renderNowPanel({ decision: loading, action: register(), language: "en" });
    expect(panel().textContent).toContain("Checking whether the car can leave");
    expect(buttons()).toEqual([]);
  });
});

describe("the car may not leave", () => {
  const figures = { deal: financedDeal({ money: { forward: { dueMinor: 0, depositMinor: 0, approvalExcessMinor: 250_000, contributionMinor: 0, onBooksMinor: 0 } } }) };

  test("the first reason is the sentence, the rest are rows, and nothing hands the car over", () => {
    const recordCustomerPayment = vi.fn();
    renderNowPanel({
      decision: handoverStopped("ACCOUNTING", ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE", "FIRST_PAYMENT_PROOF_MISSING"]),
      action: register(),
      recordCustomerPayment,
    });
    expect(title()).toBe("لا تسلّم السيارة لسا");
    expect(panel().textContent).toContain("المطلوب هلأ من المحاسب");
    expect(panel().textContent).toContain("أرقام الموافقة مش مطابقة");
    // Opening the financing does not do the step, so it is not the main button.
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
    expect(screen.getByTestId("deal-missing-stop-FIRST_PAYMENT_PROOF_MISSING").textContent).toContain("الدفعة الأولى لسا ناقصة");
    expect(buttons()).toEqual(["سجّل دفعة العميل: الدفعة الأولى لسا ناقصة."]);
  });

  test("a missing first payment is recorded from the main button", () => {
    const recordCustomerPayment = vi.fn();
    renderNowPanel({
      decision: handoverStopped("CUSTOMER", ["FIRST_PAYMENT_PROOF_MISSING"]), action: register(), recordCustomerPayment, language: "en",
    });
    expect(panel().textContent).toContain("Customer’s turn");
    fireEvent.click(screen.getByRole("button", { name: "Record customer payment" }));
    expect(recordCustomerPayment).toHaveBeenCalledOnce();
  });

  describe("an approval above the approved value", () => {
    const read = handoverStopped("ACCOUNTING", ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"]);
    const held = (totalMinor: number, route: "DIRECT_TO_SUPPLIER" | "THROUGH_DEALERSHIP" = "DIRECT_TO_SUPPLIER") => overviewOf({
      approvedPurchaseAmountMinor: 9_000_000, customerFirstPaymentMinor: 1_150_000,
      customerPaidToDealer: { heldDepositMinor: totalMinor, totalMinor },
      supplier: { consigned: true, direction: "NOT_INVOLVED", amountMinor: null, route },
    }).financialSummary ?? undefined;
    const because = (unavailableReasonCode: string) =>
      ({ asked: true, failed: false, readiness: readinessOf("UNAVAILABLE", [], { unavailableReasonCode } as never) });
    const unproven = because("EXCESS_FIRST_PAYMENT_UNPROVEN");

    test("waits for the rest of the first payment, and the extra is ours without a review", () => {
      const recordCustomerPayment = vi.fn();
      renderNowPanel({ decision: read, action: register(), summary: held(100_000), closing: unproven, recordCustomerPayment, ...figures });
      expect(panel().textContent).toContain("معنا 100 د.أ وهي 1,150 د.أ");
      expect(panel().textContent).toMatch(/250 د\.أ الزيادة.*إلنا وما بدها مراجعة/);
      expect(panel().textContent).not.toContain("المحاسب");
      fireEvent.click(screen.getByRole("button", { name: "سجّل دفعة العميل" }));
      expect(recordCustomerPayment).toHaveBeenCalledOnce();
    });

    test.each([
      ["the whole first payment is with us", { summary: held(1_150_000), closing: unproven }],
      ["the financing comes through us, so part of it may be with the finance company", { summary: held(100_000, "THROUGH_DEALERSHIP"), closing: unproven }],
      ["the figures were not served", { closing: unproven }],
      ["the reason is another one", { summary: held(100_000), closing: because("EXCESS_EXCEEDS_HELD_DEPOSIT") }],
      ["the reason was not served", { summary: held(100_000) }],
    ])("is the accountant's, with no payment asked for, when %s", (_name, changes) => {
      renderNowPanel({ decision: read, action: register(), recordCustomerPayment: vi.fn(), ...changes, ...figures });
      expect(panel().textContent).toContain("المطلوب هلأ من المحاسب");
      expect(screen.getByTestId("deal-next-step-note").textContent).not.toMatch(/\d/);
      expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
    });
  });

  test.each(["en", "ar"] as const)("every reason the server can give is said in words (%s)", (language) => {
    renderNowPanel({ decision: handoverStopped("ACCOUNTING", STOP_CODES), action: register(), language });
    expect(panel().textContent).not.toMatch(/DealPage|[A-Z]+_[A-Z]+/);
    // The first one is the panel's sentence.
    expect(screen.getAllByRole("listitem")).toHaveLength(STOP_CODES.length - 1);
  });

  test("someone who does not record handovers is told who does", () => {
    renderNowPanel({ decision: handoverStopped("HANDOVER_STAFF", []), action: undefined, language: "en" });
    expect(panel().textContent).toContain("Sales’ turn");
    expect(title()).toBe("The car has not been handed over yet");
    expect(buttons()).toEqual([]);
  });
});

describe("the customer's documents", () => {
  const atPapers = (state: "MISSING" | "UPLOADED" = "MISSING") => ({
    deal: financedDeal({ stages: stagesAt("DELIVERY_ACTIONS"), documents: [paper("id", "صورة الهوية", state)] }),
  });

  test.each([
    ["en", "Your turn", "Complete the customer’s documents", "Complete documents"],
    ["ar", "المطلوب هلأ منك", "كمّل أوراق العميل", "كمّل الأوراق"],
  ] as const)("COMPLETE_PAPERS for this person asks for the documents and opens them (%s)", (language, turn, words, label) => {
    const opened = vi.fn();
    const open = vi.fn(() => opened);
    renderNowPanel({ ...atPapers(), decision: papersYours, open, language });
    expect(panel().textContent).toContain(turn);
    expect(title()).toBe(words);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(open).toHaveBeenCalledWith("papers");
    expect(opened).toHaveBeenCalledOnce();
  });

  test("COMPLETE_PAPERS keeps the page's own way to the documents when the step has one", () => {
    const action = step("CompleteDocumentsAction");
    renderNowPanel({ ...atPapers(), decision: papersYours, action, language: "en" });
    fireEvent.click(screen.getByRole("button", { name: "Complete documents" }));
    expect(action.onStart).toHaveBeenCalledOnce();
  });

  test("COMPLETE_PAPERS for someone who cannot read the documents names the missing access and offers no button", () => {
    // The server's DO rests on upload or verify authority alone; the list shows no control without the read.
    const action = step("CompleteDocumentsAction", { onStart: undefined, unavailableReasonKey: "DocumentsNeedReadAccess" });
    renderNowPanel({ ...atPapers(), decision: papersYours, action, language: "en" });
    expect(panel().textContent).toContain(wordsIn("en")("DocumentsNeedReadAccess"));
    expect(screen.queryByRole("button", { name: "Complete documents" })).toBeNull();
  });

  test.each([
    ["en", "CUSTOMER", "Customer’s turn", "The customer’s documents are not complete"],
    ["ar", "CUSTOMER", "المطلوب هلأ من العميل", "أوراق العميل لسا ناقصة"],
    ["en", "DOCUMENT_VERIFIER", "Papers waiting to be checked", "The documents are here and need checking"],
    ["ar", "DOCUMENT_VERIFIER", "ناطرين تدقيق الأوراق", "الأوراق وصلت وبدها تدقيق"],
  ] as const)("COMPLETE_PAPERS that waits says whom it waits for and asks nothing (%s, %s)", (language, waitingOn, turn, words) => {
    // The page's own model of the step still says that it is this person's. The server's answer wins.
    const action = step("CompleteDocumentsAction");
    renderNowPanel({ ...atPapers("UPLOADED"), decision: papersWaitOn(waitingOn), action, language });
    expect(panel().textContent).toContain(turn);
    expect(title()).toBe(words);
    expect(buttons()).toEqual([]);
  });

  test.each([
    ["en", "We could not check", "We could not check the customer’s documents", "Check again"],
    ["ar", "ما قدرنا نتأكد", "ما قدرنا نفحص أوراق العميل", "افحص مرة ثانية"],
  ] as const)("COMPLETE_PAPERS that the server could not decide offers to check again (%s)", (language, turn, words, label) => {
    const checkAgain = vi.fn();
    renderNowPanel({ ...atPapers(), decision: papersUnknown, action: step("CompleteDocumentsAction"), checkAgain, language });
    expect(panel().textContent).toContain(turn);
    expect(title()).toBe(words);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(checkAgain).toHaveBeenCalledOnce();
  });

  test("COMPLETE_PAPERS on a deal whose rail is at the handover still asks for the documents, not for the car", () => {
    renderNowPanel({ decision: papersYours, action: register(), language: "en" });
    expect(title()).toBe("Complete the customer’s documents");
    expect(screen.queryByRole("button", { name: "Record handover" })).toBeNull();
  });

  test.each([
    ["en", "Checking", "The customer’s documents are not complete"],
    ["ar", "عم نتأكد", "أوراق العميل لسا ناقصة"],
  ] as const)("while the server's answer is on its way there is nothing to press (%s)", (language, turn, words) => {
    const action = step("CompleteDocumentsAction", { secondary: { actionKey: "RecordCreditDecisionAction", onStart: vi.fn() } });
    renderNowPanel({ ...atPapers(), decision: { state: "LOADING" }, action, language });
    expect(panel().textContent).toContain(turn);
    expect(title()).toBe(words);
    expect(buttons()).toEqual([]);
  });

  test.each([
    ["en", "We could not check", "We could not check the customer’s documents", "Check again"],
    ["ar", "ما قدرنا نتأكد", "ما قدرنا نفحص أوراق العميل", "افحص مرة ثانية"],
  ] as const)("a read that failed offers to check again, not the step (%s)", (language, turn, words, label) => {
    const checkAgain = vi.fn();
    renderNowPanel({ ...atPapers(), decision: { state: "FAILED" }, action: step("CompleteDocumentsAction"), checkAgain, language });
    expect(panel().textContent).toContain(turn);
    expect(title()).toBe(words);
    expect(buttons()).toEqual([label]);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(checkAgain).toHaveBeenCalledOnce();
  });

  test("on a deal the server does not answer for, the page's own step is shown", () => {
    renderNowPanel({
      ...atPapers(), decision: { state: "ANSWERED", decision: null }, language: "en",
      action: step("CompleteDocumentsAction", { onStart: undefined, unavailableReasonKey: "DocumentsNeedUploader" }),
    });
    expect(panel().textContent).toContain("Sales’ turn");
    expect(panel().textContent).toContain("Someone in sales or a manager adds the documents.");
    expect(buttons()).toEqual([]);
  });

  // The car has left and the expected payment is registered, so the server's step is the close (convex/dealPageClose).
  const closeHeld = (also: ("COMPLETE_PAPERS")[]): DealDecisionRead => ({
    state: "ANSWERED",
    decision: { mode: "ACTIVE", journey: [], blockers: [], also, now: { kind: "WAIT", action: "CLOSE", waitingOn: "CUSTOMER", since: null } },
  });

  test.each([
    ["en", "Customer’s turn", "The sale cannot close yet", "The required documents are not complete.", "Complete documents"],
    ["ar", "المطلوب هلأ من العميل", "البيع لسا ما بيتسكّر", "الأوراق المطلوبة لسا ناقصة.", "كمّل الأوراق"],
  ] as const)("a close held by a late paper is not shown as the delivery step (%s)", (language, turn, words, why, label) => {
    const opened = vi.fn();
    const open = vi.fn(() => opened);
    renderNowPanel({ ...atPapers(), decision: closeHeld(["COMPLETE_PAPERS"]), open, language });
    expect(panel().textContent).toContain(turn);
    expect(title()).toBe(words);
    expect(panel().textContent).toContain(why);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(open).toHaveBeenCalledWith("papers");
    expect(opened).toHaveBeenCalledOnce();
  });

  test("a held close offers the papers only to someone the server says may complete them", () => {
    renderNowPanel({ ...atPapers(), decision: closeHeld([]), action: step("CompleteDocumentsAction"), language: "en" });
    expect(title()).toBe("The sale cannot close yet");
    expect(buttons()).toEqual([]);
  });

  test("a close the server could not decide offers to check again", () => {
    const unknown = decision({ kind: "UNKNOWN", action: "CLOSE" } as unknown as DealDecision["now"]);
    renderNowPanel({ ...atPapers(), decision: unknown, action: step("CompleteDocumentsAction"), language: "en" });
    expect(title()).toBe("Do not close yet: the check did not finish");
    expect(buttons()).toEqual(["Check again"]);
  });

  test("each required document is a row that says whether it is here", () => {
    const documents = [paper("id", "صورة الهوية", "VERIFIED"), paper("salary", "شهادة الراتب", "MISSING"), paper("bank", "كشف حساب البنك", "VERIFIED")];
    renderNowPanel({ deal: financedDeal({ stages: stagesAt("DELIVERY_ACTIONS"), documents }) });
    expect(screen.getByRole("heading", { level: 3, name: "الأوراق المطلوبة" })).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows.map((row) => row.getAttribute("data-done"))).toEqual(["true", "false", "true"]);
    expect(rows[1]?.textContent).toContain("ناقصة");
  });
});

describe("the other steps", () => {
  test.each([
    ["en", "Waiting for the finance company for 3 days", "Record their answer"],
    ["ar", "ناطرين شركة التمويل من 3 أيام", "سجّل ردهم"],
  ] as const)("the finance company has it, and its answer is recorded here (%s)", (language, turn, label) => {
    const action = step("RecordCreditDecisionAction");
    renderNowPanel({ deal: financedDeal({ status: "UNDER_REVIEW", stages: stagesAt("CREDIT_DECISION") }), action, language });
    expect(panel().textContent).toContain(turn);
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(action.onStart).toHaveBeenCalledOnce();
  });

  test("a closed deal waits for the finance company's money", () => {
    renderNowPanel({ deal: financedDeal({ status: "CLOSED", stages: stagesAt("DISBURSEMENT") }), action: step("ConfirmDisbursement") });
    expect(panel().textContent).toContain("ناطرين شركة التمويل");
    expect(buttons()).toEqual(["وصلت الفلوس"]);
  });

  test("the close is ready only when the server's own check says so", () => {
    const close = {
      deal: financedDeal({ stages: stagesAt("SETTLEMENT") }),
      action: step("FinalizeDealAction", { onStart: undefined, unavailableReasonKey: "FinalizeNeedsPermission" }),
    };
    renderNowPanel({ ...close, closing: { asked: true, readiness: readinessOf("READY", []), failed: false } });
    expect(panel().textContent).toContain("المطلوب هلأ من المحاسب");
    expect(title()).toBe("كل شي جاهز، المحاسب بيسكّر البيع");
    expect(screen.queryByTestId("deal-next-step-action")).toBeNull();
    cleanup();
    renderNowPanel({ ...close, closing: { asked: true, readiness: undefined, failed: false } });
    expect(title()).toBe("المحاسب بيسكّر البيع");
    expect(panel().textContent).not.toContain("جاهز");
  });
});

describe("a deal that is over", () => {
  const STOPPED = financedDeal({ status: "REJECTED", stages: stagesAt("CREDIT_DECISION", "STOPPED") });
  const stopped = { deal: STOPPED, live: undefined };

  test("a rejected deal says so, and names the deposit still held", () => {
    renderNowPanel({ ...stopped, deposits: { waiting: true, mayDecide: false, heldLabel: "500 د.أ" } });
    expect(title()).toBe("شركة التمويل رفضت الطلب");
    expect(screen.getByTestId("deal-stopped").textContent).toMatch(/المطلوب هلأ من المدير.*لسا معنا عربون 500/);
    expect(buttons()).toEqual([]);
  });

  test("someone who may decide about the deposit gets the button", () => {
    const decide = vi.fn();
    renderNowPanel({ ...stopped, deposits: { waiting: true, mayDecide: true, decide }, language: "en" });
    expect(screen.getByTestId("deal-stopped").textContent).toContain("We still hold the customer’s deposit.");
    fireEvent.click(screen.getByRole("button", { name: "Decide about the deposit" }));
    expect(decide).toHaveBeenCalledOnce();
  });

  test("an unwinding comes before everything else", () => {
    const resume = vi.fn();
    renderNowPanel({ decision: mayHandOver, action: register(), unwind: { resume } });
    expect(title()).toBe("عم نرجّع الصفقة");
    fireEvent.click(screen.getByRole("button", { name: "كمّل إرجاع الصفقة" }));
    expect(resume).toHaveBeenCalledOnce();
  });

  const done = { deal: financedDeal({ status: "CLOSED", stages: stagesAt(null) }), live: undefined, allComplete: true };
  test.each([
    ["en", 1_350_000, "All the money is in. Profit: 1,350 د.أ"],
    ["ar", 1_350_000, "كل الفلوس وصلت، والربح 1,350 د.أ"],
    ["en", -200_000, "All the money is in. Loss: 200 د.أ"],
    ["ar", -200_000, "كل الفلوس وصلت، والخسارة 200 د.أ"],
  ] as const)("a finished deal gives the profit the books hold (%s, %d)", (language, amountMinor, words) => {
    renderNowPanel({ ...done, profit: postedProfit(amountMinor), language });
    expect(panel().getAttribute("data-tone")).toBe("DONE");
    expect(title()).toBe(words);
  });

  test.each([
    ["en", 1_350_000, "All done, and all the money is in", "Profit: 1,350 د.أ (Actual — not posted to the books)"],
    ["ar", 1_350_000, "كل شي خلص، والفلوس وصلت", "الربح: 1,350 د.أ (فعلي — غير مُرحَّل للقيود)"],
    ["en", -200_000, "All done, and all the money is in", "Loss: 200 د.أ (Actual — not posted to the books)"],
    ["ar", -200_000, "كل شي خلص، والفلوس وصلت", "الخسارة: 200 د.أ (فعلي — غير مُرحَّل للقيود)"],
  ] as const)("a finished deal's unpostable profit is never given as final (%s, %d)", (language, amountMinor, words, line) => {
    renderNowPanel({ ...done, profit: profitOf({ amountMinor, classification: "ACTUAL_UNPOSTABLE" }), language });
    expect(title()).toBe(words);
    expect(screen.getByText(line)).toBeTruthy();
  });

  test("a finished deal's estimate is called an estimate", () => {
    renderNowPanel({ ...done, profit: profitOf(), language: "en" });
    expect(title()).toBe("All done, and all the money is in");
    expect(screen.getByText("Profit: 1,350 د.أ (Estimate until collected)")).toBeTruthy();
  });

  test.each([
    ["withheld", "WITHHELD" as const],
    ["loading", "LOADING" as const],
    ["not worked out", { available: false, reason: "CommissionsPending" } as const],
  ])("a finished deal whose profit is %s does not speak of one", (_name, profit) => {
    renderNowPanel({ ...done, profit });
    expect(title()).toBe("كل شي خلص، والفلوس وصلت");
    expect(panel().textContent).not.toMatch(/ربح|خسارة|\d/);
  });
});

test.each(["en", "ar"] as const)("no text on the panel is a key nobody translated (%s)", (language) => {
  renderNowPanel({ deal: financedDeal({ stages: stagesAt("APPRAISAL") }), language });
  expect(title()).toBe(wordsIn(language)("DealPageAt_APPRAISAL"));
  expect(panel().textContent).not.toMatch(/DealPage/);
});
