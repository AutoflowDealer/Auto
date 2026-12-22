/**
 * SCRUM-1199: the Expected total counts the company's listed fees only, and the screen has to say so
 * when an execution fee is expected beside it.
 */
import { afterEach, describe, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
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

  test("a company list beside an execution fee says the fee is not in the total", () => {
    expect(totals(locale, listed, fee)).toContain(said(locale, "CostsExpectedExcludesExecutionFee"));
  });

  test("a recorded execution fee is named as the part of the difference that has no expectation", () => {
    const text = totals(locale, listed, { ...fee, boundFeeId: "fee1", unrecorded: false });
    expect(text).toContain(said(locale, "CostsDifferenceExecutionFeeNote"));
    expect(text).not.toContain(words[locale].CostsDifferenceNote);
  });

  test("without an execution fee the difference reads as before", () => {
    const text = totals(locale, listed, null);
    expect(text).toContain(words[locale].CostsDifferenceNote);
    expect(text).not.toContain(words[locale].CostsExpectedExcludesExecutionFee);
  });
});
