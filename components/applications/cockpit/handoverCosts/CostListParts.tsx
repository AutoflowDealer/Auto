import { Amount, rowWarning } from "../SectionRows";
import type { HandoverExpectedCosts } from "./types";

/**
 * The "expected" figure of the totals row. From the finance company's frozen
 * policy when the deal carries one — a deal that configures nothing says so
 * rather than showing a zero. Without a checklist (older payloads) the lines'
 * own estimates stand in, in the deal's denomination.
 *
 * Its own component only so the panel stays inside Sonar's cognitive-
 * complexity budget (S3776, 20 > 15 on the nested ternary this replaces);
 * what is shown, and when, did not move.
 */
export function ExpectedTotal({
  expected,
  estimatedTotalMinor,
  denominationCode,
  money,
  t,
}: Readonly<{
  expected: HandoverExpectedCosts | null;
  /** `summary.estimatedTotalMinor` — the lines' own estimates, summed server-side. */
  estimatedTotalMinor: number;
  denominationCode: string;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
}>) {
  if (!expected) {
    return <Amount>{money(estimatedTotalMinor, denominationCode)}</Amount>;
  }
  if (expected.expectedTotalMinor === null) {
    // "Not configured" and "configured but unreadable" are different facts;
    // only the second is a defect somebody has to fix.
    return expected.expectedTotalReason === "UNSAFE_AMOUNT" ? (
      <span
        className={rowWarning}
        data-testid="deal-handover-expected-total-unreadable"
      >
        {t("CostsExpectedTotalUnreadable")}
      </span>
    ) : (
      t("FactUnavailable")
    );
  }
  return <Amount>{money(expected.expectedTotalMinor, expected.currency)}</Amount>;
}
