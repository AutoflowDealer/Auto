import { Amount, Row, rowList, rowWarning } from "../SectionRows";
import type { HandoverCostLine } from "./types";

/**
 * What the check is of: expected, actual and the gap between them. Shown on the
 * execution-fee row and kept on screen inside its reconcile form, so the person
 * writing the evidence note is looking at the figures they are vouching for.
 */
export function FeeFigures({
  expectedMinor,
  actual,
  currency,
  money,
  t,
  actualTestId,
  varianceTestId,
}: Readonly<{
  expectedMinor: number | null;
  /** The recorded actual and the currency it was recorded in; absent until one is. */
  actual: { minor: number; currency: string } | undefined;
  /** The deal's denomination — the expectation is always in it. */
  currency: string;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
  actualTestId?: string;
  varianceTestId: string;
}>) {
  return (
    <>
      <dl className={rowList}>
        <Row label={t("CostExpected")}>
          {expectedMinor === null ? (
            <span className={rowWarning}>{t("CostExpectedUnreadable")}</span>
          ) : (
            <Amount>{money(expectedMinor, currency)}</Amount>
          )}
        </Row>
        <Row label={t("CostActual")}>
          <span data-testid={actualTestId}>
            {actual === undefined ? (
              t("CostNotRecorded")
            ) : (
              <Amount>{money(actual.minor, actual.currency)}</Amount>
            )}
          </span>
        </Row>
      </dl>
      <FeeVariance
        expectedMinor={expectedMinor}
        actual={actual}
        currency={currency}
        money={money}
        t={t}
        testId={varianceTestId}
      />
    </>
  );
}

/**
 * The gap between an expectation and what was recorded, in words with its
 * amount ("Actual is higher than expected by 250 JOD"). Nothing is drawn when
 * either side is missing or the two are in different currencies: a gap between
 * two denominations is not a number.
 */
export function FeeVariance({
  expectedMinor,
  actual,
  currency,
  money,
  t,
  testId,
}: Readonly<{
  expectedMinor: number | null;
  actual: { minor: number; currency: string } | undefined;
  currency: string;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
  testId: string;
}>) {
  const variance =
    expectedMinor === null ||
    actual === undefined ||
    actual.currency !== currency
      ? null
      : actual.minor - expectedMinor;
  if (variance === null) return null;
  return (
    <p
      className={variance === 0 ? "text-muted-foreground" : rowWarning}
      data-testid={testId}
    >
      {variance === 0 ? (
        t("ReconcileVarianceNone")
      ) : (
        <>
          {t(variance > 0 ? "ReconcileVarianceOver" : "ReconcileVarianceUnder")}{" "}
          <Amount>{money(Math.abs(variance), currency)}</Amount>
        </>
      )}
    </p>
  );
}

/**
 * What a generic cost line's check is of: its estimate (when it has one), its
 * actual and the stated gap. Kept on screen inside the line's reconcile form so
 * the person writing the note is looking at the figures they are vouching for.
 */
export function LineFigures({
  line,
  money,
  t,
  varianceTestId,
}: Readonly<{
  line: HandoverCostLine;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
  varianceTestId: string;
}>) {
  const actual =
    line.actualAmountMinor === undefined
      ? undefined
      : { minor: line.actualAmountMinor, currency: line.currency };
  return (
    <>
      <dl className={rowList}>
        <Row label={t("CostEstimated")}>
          {line.estimatedAmountMinor === undefined ? (
            t("FactUnavailable")
          ) : (
            <Amount>{money(line.estimatedAmountMinor, line.currency)}</Amount>
          )}
        </Row>
        <Row label={t("CostActual")}>
          {actual === undefined ? (
            t("CostNotRecorded")
          ) : (
            <Amount>{money(actual.minor, actual.currency)}</Amount>
          )}
        </Row>
      </dl>
      <FeeVariance
        expectedMinor={line.estimatedAmountMinor ?? null}
        actual={actual}
        currency={line.currency}
        money={money}
        t={t}
        testId={varianceTestId}
      />
    </>
  );
}
