/**
 * SCRUM-1255 (D4 to D6): one function decides the resume step, Next and
 * Generate. A fact that is loading, or that answers for another price or car,
 * is never "ready".
 */
import { describe, expect, test } from "vitest";
import { hasContent, openStored, readiness, storedSale, type LiveFacts, type SaleState } from "./readiness";
import { saleDraftReducer, toDraft } from "./saleDraft";
import type { PaymentType, WizardData } from "./types";

const data: WizardData = { vehicleId: "car_1", vehiclePrice: 15_000, desiredProfit: 0, downPayment: 0, termMonths: 60 };
const TWO_CARS = [{ vehicleId: "car_1", unitPrice: 15_000 }, { vehicleId: "car_2", unitPrice: 9_000 }];
const cash = (over: Partial<WizardData> = {}): SaleState => ({
  draft: toDraft({ ...data, ...over }),
  payment: "CASH",
  customerId: "customer_1",
});
const financed = (over: Partial<WizardData> = {}): SaleState => ({
  ...cash({ downPayment: 3_000, selectedCompanyId: "company_1", customerStatuses: ["status_1"], ...over }),
  payment: "INSTALLMENT",
});
const company = {
  _id: "company_1", isActive: true, profitRate: 5, insuranceRate: 0, commission: 0, adminFees: 100,
  maxFinancingLTV: 90, maxTermMonths: 84, gracePeriodMonths: 0, acceptedStatuses: ["status_1"],
  includesCommissionInDebt: true,
};
const TYPES: PaymentType[] = ["CASH", "INSTALLMENT"];
const limitFor = (vehicleId: string, valuationAmount: number) =>
  ({ valuations: { vehicleId, rows: [{ companyId: "company_1", valuationAmount }] } });

function facts(over: Record<string, unknown> = {}): LiveFacts {
  return {
    types: TYPES,
    verdicts: [{ vehicleId: "car_1", salePrice: 15_000, livenessOnly: false, status: "NOT_REQUIRED" }],
    companies: [company],
    ...limitFor("car_1", 20_000),
    customer: "ready",
    ...over,
  } as unknown as LiveFacts;
}
const verdict = (over: Record<string, unknown>) =>
  facts({ verdicts: [{ vehicleId: "car_1", salePrice: 15_000, livenessOnly: false, status: "NOT_REQUIRED", ...over }] });

describe("a complete sale", () => {
  test.each([["cash", cash()], ["finance", financed()]])("%s is ready for the review and for Generate", (_name, sale) => {
    expect(readiness(sale, facts())).toMatchObject({ resumeStep: 4, canGenerate: true, settled: true });
  });
});

describe("a fact that is still loading is never ready", () => {
  test.each([
    ["the car's verdict", { verdicts: [] }, 1],
    ["the allowed payment types", { types: undefined }, 2],
    ["the finance companies", { companies: undefined }, 2],
    ["the car's valuations", { valuations: undefined }, 2],
    ["the customer's record", { customer: "pending" }, 3],
  ] as const)("%s", (_name, over, step) => {
    const answer = readiness(financed(), facts(over));
    expect(answer.canGenerate).toBe(false);
    expect(answer.blockers[step]).toEqual({ kind: "pending" });
    expect(answer.settled).toBe(false);
  });

  test("a fact that could not be read stops the sale and says so", () => {
    const answer = readiness(cash(), verdict({ status: "UNREADABLE" }));
    expect(answer).toMatchObject({ canGenerate: false, resumeStep: 1, settled: true });
    expect(answer.blockers[1]).toEqual({ kind: "blocked", reason: "CHECK_FAILED", line: 0 });
  });
});

describe("a result that belongs to something else never opens Next or Generate", () => {
  test.each([
    ["the old price", { salePrice: 14_000, status: "APPROVED" }],
    ["another car", { vehicleId: "car_2", status: "APPROVED" }],
  ])("a verdict for %s", (_name, over) => {
    const answer = readiness(financed(), verdict(over));
    expect(answer.blockers[1]).toEqual({ kind: "pending" });
    expect(answer.canGenerate).toBe(false);
  });

  test("a check that only asked whether the car exists does not approve a financed price", () => {
    const answer = readiness(financed(), verdict({ livenessOnly: true }));
    expect(answer.blockers[2]).toEqual({ kind: "pending" });
    expect(answer.canGenerate).toBe(false);
  });

  test("valuations read for another car", () => {
    expect(readiness(financed(), facts(limitFor("car_2", 20_000))).blockers[2]).toEqual({ kind: "pending" });
  });
});

describe("a price below the lowest allowed", () => {
  test.each(["REQUIRED", "PENDING", "REJECTED"])("%s warns only at the car, and stops finance", (status) => {
    const answer = readiness(financed(), verdict({ status }));
    expect(answer.blockers[1]).toBeNull();
    expect(answer.blockers[2]).toEqual({ kind: "blocked", reason: "APPROVAL_NEEDED" });
    expect(answer).toMatchObject({ canGenerate: false, resumeStep: 2 });
  });

  test("an approval opens it", () => {
    expect(readiness(financed(), verdict({ status: "APPROVED" })).canGenerate).toBe(true);
  });

  test("cash has no minimum price rule", () => {
    expect(readiness(cash(), verdict({ status: "REQUIRED" })).canGenerate).toBe(true);
  });
});

describe("the car and its price", () => {
  test.each([
    ["no car", { vehicleId: "" }, "CAR_MISSING"],
    ["no price", { vehiclePrice: 0 }, "PRICE_MISSING"],
    ["a price that is not a number", { vehiclePrice: Number.NaN }, "PRICE_MISSING"],
  ])("%s", (_name, over, reason) => {
    expect(readiness(cash(over), facts()).blockers[1]).toEqual({ kind: "missing", reason, line: 0 });
  });

  test.each([
    ["VEHICLE_DELETED", "CAR_DELETED"],
    ["NOT_FOUND", "CAR_DELETED"],
    ["INVALID", "PRICE_INVALID"],
  ])("%s stops the sale, cash too", (status, reason) => {
    const answer = readiness(cash(), verdict({ status, livenessOnly: true }));
    expect(answer.blockers[1]).toEqual({ kind: "blocked", reason, line: 0 });
    expect(answer.canGenerate).toBe(false);
  });

  test("several cars: each one is checked, and the message names the row", () => {
    const both = [
      { vehicleId: "car_1", salePrice: 15_000, livenessOnly: true, status: "NOT_REQUIRED" },
      { vehicleId: "car_2", salePrice: 9_000, livenessOnly: true, status: "VEHICLE_DELETED" },
    ];
    const sale = cash({ vehicleItems: TWO_CARS });
    expect(readiness(sale, facts({ verdicts: both })).blockers[1]).toEqual({ kind: "blocked", reason: "CAR_DELETED", line: 1 });
    expect(readiness(sale, facts({ verdicts: [both[0]] })).blockers[1]).toEqual({ kind: "pending" });
  });
});

describe("how they pay", () => {
  test("not chosen yet", () => {
    const answer = readiness({ ...cash(), payment: null }, facts());
    expect(answer.blockers[2]).toEqual({ kind: "missing", reason: "PAYMENT_MISSING" });
  });

  test("only one way is allowed: it is not a question", () => {
    expect(readiness({ ...cash(), payment: null }, facts({ types: ["CASH"] })).canGenerate).toBe(true);
  });

  test("several cars are never financed", () => {
    const answer = readiness(financed({ vehicleItems: TWO_CARS }), facts());
    expect(answer.blockers[2]).toEqual({ kind: "blocked", reason: "SEVERAL_CARS" });
  });

  test.each([
    ["the first payment covers the price", { downPayment: 15_000 }, {}, "DOWN_PAYMENT_TOO_HIGH"],
    ["the first payment is below zero", { downPayment: -1 }, {}, "DOWN_PAYMENT_NEGATIVE"],
    ["no company", { selectedCompanyId: undefined }, {}, "COMPANY_MISSING"],
    ["the company was switched off", {}, { companies: [{ ...company, isActive: false }] }, "COMPANY_UNAVAILABLE"],
    ["the company is gone", {}, { companies: [] }, "COMPANY_UNAVAILABLE"],
    ["no customer status", { customerStatuses: [] }, {}, "STATUS_MISSING"],
    ["a status the company refuses", { customerStatuses: ["status_2"] }, {}, "STATUS_REFUSED"],
    ["fees not set", {}, { companies: [{ ...company, adminFees: undefined }] }, "FEES_MISSING"],
    ["a term above the longest", { termMonths: 96 }, {}, "TERM_TOO_LONG"],
    ["an amount above the company's limit", {}, limitFor("car_1", 10_000), "LIMIT_EXCEEDED"],
    ["other terms without fees", { selectedCompanyId: "OTHER" }, {}, "MANUAL_FEES_MISSING"],
    ["other terms without a term", { selectedCompanyId: "OTHER", termMonths: 0, manualExecutionFees: 0 }, {}, "TERM_INVALID"],
  ])("%s", (_name, over, live, reason) => {
    const answer = readiness(financed(over), facts(live));
    expect(answer.blockers[2]).toMatchObject({ reason });
    expect(answer.canGenerate).toBe(false);
  });

  test("other terms with their fees need no status", () => {
    const sale = financed({ selectedCompanyId: "OTHER", manualExecutionFees: 0, customerStatuses: [] });
    expect(readiness(sale, facts()).canGenerate).toBe(true);
  });
});

test("the customer: none, or one that could not be read", () => {
  expect(readiness({ ...cash(), customerId: null }, facts({ customer: "none" })).blockers[3]).toEqual({ kind: "missing", reason: "CUSTOMER_MISSING" });
  expect(readiness(cash(), facts({ customer: "unavailable" })).blockers[3]).toEqual({ kind: "missing", reason: "CUSTOMER_MISSING" });
});

describe("what is stored, and what is read back", () => {
  test.each([
    ["before the choice", { ...cash(), payment: null }, "INSTALLMENT", 2],
    ["cash", cash(), "CASH", 2],
    ["finance", financed(), "INSTALLMENT", 2],
    ["no price yet", cash({ vehiclePrice: 0 }), "CASH", 1],
    ["no car yet", cash({ vehicleId: "" }), "CASH", 1],
    ["several cars", { ...cash({ vehicleItems: TWO_CARS }), payment: null }, "CASH", 1],
  ] as [string, SaleState, string, number][])("%s", (_name, sale, paymentType, currentStep) => {
    expect(storedSale(sale, TYPES)).toMatchObject({ paymentType, currentStep });
  });

  test("one allowed type is stored as that type", () => {
    expect(storedSale({ ...cash(), payment: null }, ["CASH"]).paymentType).toBe("CASH");
  });

  test("a cash sale stores no finance figure", () => {
    const left = { ...financed({ manualExecutionFees: 5 }), payment: "CASH" as const };
    expect(storedSale(left, TYPES).wizardData).toMatchObject({
      downPayment: 0, termMonths: 0, selectedCompanyId: undefined, customerStatuses: undefined, manualExecutionFees: undefined,
    });
  });

  test("a financed draft with no company opens at the question", () => {
    const opened = openStored({ paymentType: "INSTALLMENT", selectedCustomerId: "customer_1", wizardData: { ...data, downPayment: 500 } });
    expect(opened.payment).toBeNull();
    expect(readiness(opened, facts()).resumeStep).toBe(2);
  });

  test("a phone draft saved at its review, with the company, opens at our review", () => {
    const opened = openStored({
      paymentType: "INSTALLMENT", selectedCustomerId: "customer_1",
      wizardData: { ...data, vehiclePrice: 14_500, desiredProfit: 500, downPayment: 3_000, selectedCompanyId: "company_1", customerStatuses: ["status_1"] },
    });
    expect(opened.payment).toBe("INSTALLMENT");
    expect(readiness(opened, facts()).resumeStep).toBe(4);
  });

  test("an old cash draft saved at the customer step opens there", () => {
    const opened = openStored({ paymentType: "CASH", selectedCustomerId: null, wizardData: { ...data, termMonths: 84 } });
    expect(readiness(opened, facts({ customer: "none" })).resumeStep).toBe(3);
    expect(opened.draft.termMonths).toBe(0);
  });

  test("several cars are asked again: what was stored is not a choice", () => {
    const opened = openStored({ paymentType: "CASH", selectedCustomerId: null, wizardData: { ...data, vehicleItems: TWO_CARS } });
    expect(opened.payment).toBeNull();
  });

  test("an untouched sale has no content; a car, a price, a customer or a lead is content", () => {
    const empty = { paymentType: "INSTALLMENT", selectedCustomerId: null, wizardData: { ...data, vehicleId: "", vehiclePrice: 0 } };
    expect(hasContent(empty)).toBe(false);
    expect(hasContent({ ...empty, selectedCustomerId: "customer_1" })).toBe(true);
    const filled: Partial<WizardData>[] = [
      { vehicleId: "car_1" }, { vehiclePrice: 5 }, { leadId: "lead_1" }, { recipientName: "Nour" },
      { customerStatuses: ["status_1"] }, { downPayment: 100 },
    ];
    for (const over of filled) expect(hasContent({ ...empty, wizardData: { ...empty.wizardData, ...over } })).toBe(true);
  });
});

test("finance, then cash, then finance: no finance figure comes back", () => {
  const chosen = financed({ manualProfitRate: 9, manualExecutionFees: 5 }).draft;
  const back = saleDraftReducer(saleDraftReducer(chosen, { type: "clearFinance" }), { type: "startFinance" });
  expect(back).toMatchObject({ downPayment: 0, termMonths: 84 });
  for (const key of ["selectedCompanyId", "customerStatuses", "manualProfitRate", "manualExecutionFees"] as const) {
    expect(back[key]).toBeUndefined();
  }
  expect(back.lines).toEqual([{ vehicleId: "car_1", unitPrice: 15_000 }]);
});
