import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { FinanceComparisonResult } from "../hooks/useFinanceComparison";
import { FinancePanel } from "./FinancePanel";

const comparison = vi.hoisted(() => ({
  comparisons: [] as FinanceComparisonResult[],
  loading: false,
  hasVehicle: true,
}));
vi.mock("../hooks/useFinanceComparison", () => ({ useFinanceComparison: () => comparison }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false }),
}));
vi.mock("@/hooks/useMoneyDisplay", () => ({
  useMoneyDisplay: () => ({ format: (value: number) => value + " JOD" }),
}));

function offer(name: string, amount: number, extra: Partial<FinanceComparisonResult> = {}): FinanceComparisonResult {
  return {
    companyId: name + "-id", companyName: name, profitRate: 5, feesConfigured: true,
    monthlyInstallment: amount, exceedsValuation: false, maxFinancingAllowed: 15000,
    companyDocs: [], totalProfit: 1000, ...extra,
  };
}

afterEach(cleanup);

test("the lowest selectable payment comes first, while selection and blocked reasons stay with the company", () => {
  const choose = vi.fn();
  const offers = [
    offer("OverLimit", 10, { exceedsValuation: true, totalFinancedAmount: 17000, minimumDownPayment: 3000 }),
    offer("Current", 200),
    offer("Unpriced", 0, { feesConfigured: false, monthlyInstallment: undefined }),
    offer("Lowest", 120),
  ];
  comparison.comparisons = offers;
  render(
    <FinancePanel
      vehiclePrice={18000} downPayment={2000} termMonths={60} vehicleId="v"
      selectedCompanyId="Current-id" onSelectCompany={choose} customerStatuses={["employed"]}
      manualProfitRate={0} manualInsuranceRate={0} onChangeManualProfitRate={vi.fn()}
      onChangeManualInsuranceRate={vi.fn()} manualExecutionCommission={0}
      onChangeManualExecutionCommission={vi.fn()} manualExecutionFees={undefined}
      onChangeManualExecutionFees={vi.fn()} manualIncludesCommissionInDebt={false}
      onChangeManualIncludesCommissionInDebt={vi.fn()}
    />
  );
  const rows = screen.getAllByRole("button", { name: /Lowest|Current|OverLimit|Unpriced/ });
  expect(rows.map((row) => row.querySelector("bdi")?.textContent)).toEqual(["Lowest", "Current", "OverLimit", "Unpriced"]);
  expect(offers[0].companyName).toBe("OverLimit");
  expect(rows[1].getAttribute("aria-pressed")).toBe("true");
  expect(rows[2].textContent).toContain("3000 JOD");
  expect(rows[3].textContent).toContain("FeesNotConfigured");
  fireEvent.click(rows[2]);
  fireEvent.click(rows[3]);
  expect(rows[1].getAttribute("aria-label")).toBe("Current");
  const summary = screen.getAllByText("WizOfferDetails")[0].closest("summary");
  expect(summary?.textContent).toContain("Lowest");
  fireEvent.click(screen.getAllByText("WizOfferDetails")[0]);
  expect(choose).not.toHaveBeenCalled();
  fireEvent.click(rows[0]);
  expect(choose.mock.calls).toEqual([["Lowest-id"]]);
});
