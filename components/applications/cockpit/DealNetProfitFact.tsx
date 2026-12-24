import type { FinancialSummaryData } from "./DealFinancialOverview";
import { Fact, type FactTone } from "./DealOverviewFact";

/** What the deal earns, from the server; a dash and a note where it cannot be worked out yet. */
export function DealNetProfitFact({
  profit,
  money,
  t,
}: Readonly<{ profit: FinancialSummaryData["profit"]; money: (minor: number) => string; t: (key: string) => string }>) {
  if (!profit.available) {
    return (
      <Fact testId="overview-net-profit" label={t("OverviewNetProfit")} value={null} note={t("ProfitNotCalculable")} emphasis />
    );
  }
  let label = "OverviewNetProfit";
  let tone: FactTone | undefined = profit.amountMinor > 0 ? "profit" : undefined;
  if (profit.amountMinor < 0) {
    const estimated = profit.basis === "MANAGEMENT_ESTIMATE" && profit.classification !== "ACTUAL_UNPOSTABLE";
    label = estimated ? "LossEstimated" : "LossActual";
    tone = "loss";
  }
  return <Fact testId="overview-net-profit" label={t(label)} value={money(profit.amountMinor)} tone={tone} emphasis />;
}
