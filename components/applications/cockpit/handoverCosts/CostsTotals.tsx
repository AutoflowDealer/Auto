import type {
  HandoverExpectedCosts,
  HandoverCostsData,
  HandoverCostsDenomination,
} from "./types";
import { Amount, Row, rowList, rowWarning } from "../SectionRows";
import { ExpectedTotal } from "./CostListParts";

export function CostsTotals({
  costs,
  expected,
  denomination,
  money,
  t,
}: Readonly<{
  costs: HandoverCostsData;
  expected: HandoverExpectedCosts | null;
  denomination: HandoverCostsDenomination;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
}>) {
  // SCRUM-1199: the expected total and the difference cover the company's fee list only, which may
  // or may not contain the execution fee. Its recorded actual is in the actual total either way.
  const fee = costs.executionFee ?? null;
  const noCompanyList =
    fee !== null && fee.expectedMinor !== null &&
    expected?.expectedTotalMinor === null && expected.expectedTotalReason === null;
  const listOnly = fee !== null && typeof expected?.expectedTotalMinor === "number";
  return costs.summary === null ? (
    <p
      className={rowWarning}
      data-testid="deal-handover-costs-mixed"
    >
      {t(
        costs.summaryUnavailable?.reason === "UNSAFE_AMOUNT"
          ? "HandoverCostsUnreadableAmount"
          : "HandoverCostsMixedCurrency",
      )}
      {costs.summaryUnavailable &&
        costs.summaryUnavailable.reason === "MIXED_DENOMINATION" && (
          <>
            {" "}
            (
            <bdi dir="ltr">
              {costs.summaryUnavailable.lineCurrencies.join(", ")}
            </bdi>
            {" / "}
            <bdi dir="ltr">{costs.summaryUnavailable.dealCurrency}</bdi>)
          </>
        )}
    </p>
  ) : (
    <dl className={rowList} data-testid="deal-handover-costs-totals">
      <Row label={t("CostsExpectedTotal")} note={listOnly && t("CostsExpectedCompanyListOnly")}>
        {noCompanyList ? (
          t("CostsExpectedNoCompanyList")
        ) : (
          <ExpectedTotal
            expected={expected}
            estimatedTotalMinor={costs.summary.estimatedTotalMinor}
            denominationCode={denomination.code}
            money={money}
            t={t}
          />
        )}
      </Row>
      {expected?.differenceMinor !== null &&
        expected?.differenceMinor !== undefined && (
          <Row
            testId="deal-handover-costs-difference"
            label={t("CostsDifference")}
            note={t(fee?.boundFeeId ? "CostsDifferenceExecutionFeeNote" : "CostsDifferenceNote")}
          >
            <Amount>{money(expected.differenceMinor, expected.currency)}</Amount>
          </Row>
        )}
      {costs.summary.linesAwaitingActual > 0 && (
        <Row label={t("CostsAwaitingActual")}>
          <bdi>{costs.summary.linesAwaitingActual}</bdi>
        </Row>
      )}
      <Row strong label={t("CostsActualTotal")}>
        <Amount>{money(costs.summary.actualTotalMinor, denomination.code)}</Amount>
      </Row>
    </dl>
  );
}
