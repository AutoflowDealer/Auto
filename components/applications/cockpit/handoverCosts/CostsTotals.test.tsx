/**
 * SCRUM-1199: the Expected total counts the company's listed fees only, and the screen has to say so
 * when an execution fee is expected beside it.
 */
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { deriveExpectedFees } from "@/convex/utils/handoverFeeProjection";
import { executionFeePosition } from "@/convex/utils/executionFeePosition";
import { CostsTotals } from "./CostsTotals";
import type { HandoverCostsData, HandoverExpectedCosts } from "./types";

afterEach(cleanup);

const words = dictionaries as unknown as Record<"en" | "ar", Record<string, string>>;
const fee = { expectedMinor: 700_000, boundFeeId: null, unrecorded: true, withheld: false, eligibleFeeIds: [] };
const noList: HandoverExpectedCosts = {
  source: "NO_TEMPLATES", currency: "JOD", rows: [], expectedTotalMinor: null, expectedTotalReason: null,
  actualTotalMinor: 0, differenceMinor: null, unplannedLineIds: [],
};
const listed: HandoverExpectedCosts = {
  ...noList, source: "COMPANY_RULE_SNAPSHOT", expectedTotalMinor: 100_000, actualTotalMinor: 700_000, differenceMinor: -600_000,
};

function totals(locale: "en" | "ar", expected: HandoverExpectedCosts, executionFee: HandoverCostsData["executionFee"]) {
  const costs: HandoverCostsData = {
    lines: [], summary: { estimatedTotalMinor: 0, actualTotalMinor: 0, linesAwaitingActual: 0 } as never,
    summaryUnavailable: null, expected, executionFee,
  };
  render(<CostsTotals costs={costs} expected={expected} denomination={{ code: "JOD" }}
    money={(minor) => String(minor)} t={(key) => words[locale][key] ?? key} />);
  return screen.getByTestId("deal-handover-costs-totals").textContent ?? "";
}

const said = (locale: "en" | "ar", key: string) => {
  expect(words[locale][key]).toBeTruthy();
  return words[locale][key];
};

describe.each(["en", "ar"] as const)("handover cost totals (%s)", (locale) => {
  test("with no company fee list, an expected execution fee is not reported as 'not recorded'", () => {
    const text = totals(locale, noList, fee);
    expect(text).toContain(said(locale, "CostsExpectedNoCompanyList"));
    expect(text).not.toContain(words[locale].FactUnavailable);
  });

  test("with no company fee list and no execution fee, nothing changes", () => {
    expect(totals(locale, noList, null)).toContain(words[locale].FactUnavailable);
  });

  test("a company list beside an execution fee says the total is the company's list", () => {
    expect(totals(locale, listed, fee)).toContain(said(locale, "CostsExpectedCompanyListOnly"));
  });

  test("a recorded execution fee qualifies what the two totals include", () => {
    const text = totals(locale, listed, { ...fee, boundFeeId: "fee1", unrecorded: false });
    expect(text).toContain(said(locale, "CostsDifferenceExecutionFeeNote"));
    expect(text).not.toContain(words[locale].CostsDifferenceNote);
  });

  test("without an execution fee the difference reads as before", () => {
    const text = totals(locale, listed, null);
    expect(text).toContain(words[locale].CostsDifferenceNote);
    expect(text).not.toContain(words[locale].CostsExpectedCompanyListOnly);
  });
});

// The projections the server runs, over a snapshot whose own fee list carries the execution fee:
// the list expects JOD 700, the bound line actually came to JOD 650.
describe("a company fee list that contains the execution fee", () => {
  const line = {
    _id: "fee1", source: "COMPANY_TEMPLATE", templateIndex: 0, feeType: "FINANCE_COMPANY_FEE", paidBy: "DEALER",
    paidTo: "FINANCE_COMPANY", currency: "JOD", accountingTreatment: "FINANCE_COMPANY_COMMISSION",
    actualAmountMinor: 650_000, executionFeeBinding: {},
  } as never;
  const snapshot = {
    adminFees: 700,
    feeTemplates: [{ feeType: "FINANCE_COMPANY_FEE", estimatedAmountMinor: 700_000 }],
  } as never;
  const position = executionFeePosition({ companyRuleSnapshot: snapshot } as never, [line], "JOD");
  const projected = deriveExpectedFees({ snapshot, fees: [line], currency: "JOD", actualTotalMinor: 650_000 });

  test("the server's own figures count the fee on both sides", () => {
    expect(position.applies && position.bound?.actualMinor).toBe(650_000);
    expect(projected.expectedTotalMinor).toBe(700_000);
    expect(projected.differenceMinor).toBe(50_000);
  });

  test.each([
    ["en", "only if the company's fee list does", /does not|shown separately/],
    ["ar", "فقط إذا", /لا يشملها|على حدة/],
  ] as const)("says nothing false about what the expected total includes (%s)", (locale, condition, falseClaim) => {
    const text = totals(locale, projected as HandoverExpectedCosts, {
      expectedMinor: 700_000, boundFeeId: "fee1", unrecorded: false, withheld: false, eligibleFeeIds: [],
    });
    expect(text).not.toMatch(falseClaim);
    expect(text).toContain(condition);
  });
});
