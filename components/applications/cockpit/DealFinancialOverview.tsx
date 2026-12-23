"use client";

import type { api } from "@/convex/_generated/api";
import { DealNetProfitFact } from "./DealNetProfitFact";
import { Fact } from "./DealOverviewFact";
import { cn } from "@/lib/utils";
import { Amount, groupHeading, Row, rowLine, rowList, rowWarning, sectionNote } from "./SectionRows";

/** The overview payload exactly as `dealOverview.financedDealOverview` serves it. */
export type FinancedDealOverviewData = NonNullable<
  (typeof api.dealOverview.financedDealOverview)["_returnType"]
>;
export type FinancialSummaryData = NonNullable<FinancedDealOverviewData["financialSummary"]>;
export type VehicleCostBasisData = NonNullable<FinancedDealOverviewData["vehicleCostBasis"]>;
export type DealerPreparationData = NonNullable<FinancedDealOverviewData["dealerPreparation"]>;

type Formatter = (minor: number, currency: string) => string;
type T = (key: string) => string;

const BASIS_KEY: Record<NonNullable<FinancialSummaryData["customerSalePrice"]>["basis"], string> = {
  LEGAL_INVOICE: "OverviewBasisLegalInvoice",
  TARGET_SELLING_AMOUNT: "OverviewBasisTargetSelling",
  SUBMITTED_QUOTATION: "OverviewBasisSubmittedQuotation",
  SALE_PRICE: "OverviewBasisSalePrice",
};

/**
 * The eight facts an operator asks of a financed deal, from the server's
 * overview — each read, none computed here. Rendered as a definition list
 * with hairline dividers rather than a grid of identical tiles, inside the
 * money card the screen already has, so the summary reads as one column of
 * figures with the profit headline above it.
 */
export function DealFinancialOverview({
  summary,
  money,
  setOffMinor = null,
  showProfit = true,
  t,
}: Readonly<{
  summary: FinancialSummaryData;
  money: Formatter;
  setOffMinor?: number | null;
  /** False for someone who may not see the profit or the car's cost: those rows are left out, not emptied. */
  showProfit?: boolean;
  t: T;
}>) {
  const cur = summary.currency;
  // SCRUM-1068 D11: part of the purchase amount was settled by set-off (no cash); the received note says so,
  // its amount isolated left to right like every figure on the screen.
  const setOffNote =
    setOffMinor !== null && setOffMinor > 0 ? (
      <>
        {` · ${t("OverviewFinancierSetOffNote")}: `}
        <bdi dir="ltr" data-testid="overview-financier-set-off">{money(setOffMinor, cur)}</bdi>
      </>
    ) : null;
  const m = (minor: number | null): string | null => (minor === null ? null : money(minor, cur));
  // A figure the server WITHHELD because the stored value could not be read
  // is a different fact from one never recorded, and says so. Older payloads
  // carry no list; nothing is then unreadable by this reading.
  const unreadable = new Set((summary.unreadable ?? []).map((entry) => entry.field));
  // SCRUM-690: a backend that predates the received figure omits the key;
  // absent is "no confirmed remittance", never a row.
  const received = summary.financier.receivedMinor ?? null;
  const absentNote = (field: (typeof summary.unreadable)[number]["field"]): string =>
    unreadable.has(field) ? t("OverviewAmountUnreadable") : t("NotRecorded");

  /**
   * The financier's remaining balance or expected remittance as its own fact,
   * on its own authority: the receivable's outstanding once one exists, the
   * frozen economics' expected remittance before that, or the reason there is none.
   */
  const isPreReceivableEstimate = summary.financier.outstanding.state === "ESTIMATED_PRE_RECEIVABLE";
  const financierLabel = isPreReceivableEstimate
    ? t("OverviewFinancierExpectedRemittance")
    : t("OverviewFinancierBalance");

  const balance = ((): { value: string | null; note: string } => {
    const o = summary.financier.outstanding;
    switch (o.state) {
      case "OUTSTANDING":
        return { value: money(o.amountMinor, cur), note: t("OverviewFinancierOutstanding") };
      case "COLLECTED":
        return { value: money(o.amountMinor, cur), note: t("OverviewFinancierCollected") };
      case "ESTIMATED_PRE_RECEIVABLE": {
        const mode = summary.financier.dealerContributionSettlement;
        const modeNote =
          mode === "NETTED_FROM_REMITTANCE"
            ? t("OverviewFinancierNettedNote")
            : mode === "PAID_SEPARATELY"
              ? t("OverviewFinancierPaidSeparatelyNote")
              : t("OverviewFinancierEstimatedBasis");
        return {
          value: money(o.amountMinor, cur),
          note: `${t("OverviewFinancierEstimated")} · ${modeNote}`,
        };
      }
      case "NONE_DIRECT_ROUTE":
        return { value: null, note: t("OverviewFinancierDirectRoute") };
      case "NOT_YET_RECEIVABLE":
        return { value: null, note: t("OverviewFinancierNotYetReceivable") };
      case "ESTIMATE_WITHHELD":
        // The frozen estimate exists but its evidence does not: says which.
        return {
          value: null,
          note: t(o.reason === "UNSAFE_AMOUNT" ? "OverviewFinancierEstimateWithheldUnreadable" : "OverviewFinancierEstimateWithheldMixed"),
        };
      case "UNKNOWN":
        return {
          value: null,
          note: unreadable.has("financierOutstanding") ? t("OverviewAmountUnreadable") : t("OverviewFinancierUnknown"),
        };
    }
  })();

  const supplier = summary.supplier;
  const supplierValue =
    supplier.consigned === false ? money(0, cur) : supplier.amountMinor === null ? null : money(supplier.amountMinor, cur);
  const supplierNote = ((): string => {
    if (supplier.consigned === false) return t("OverviewSupplierOwned");
    if (supplier.amountMinor === null && !summary.profit.available && summary.profit.reason === "CostAccessRequired") {
      return t("CostAmountWithheld");
    }
    const route =
      supplier.route === "DIRECT_TO_SUPPLIER"
        ? t("OverviewRouteDirect")
        : supplier.route === "THROUGH_DEALERSHIP"
          ? t("OverviewRouteThroughDealership")
          : null;
    const direction = {
      DEALERSHIP_OWES: t("OverviewSupplierOwedByDealership"),
      OWED_TO_DEALERSHIP: t("OverviewSupplierOwedToDealership"),
      SETTLED: t("OverviewSupplierSettled"),
      NOT_INVOLVED: t("OverviewSupplierSettled"),
      UNKNOWN: t("OverviewSupplierUnknown"),
    }[supplier.direction];
    if (supplier.amountMinor === null && unreadable.has("supplierAmount")) return t("OverviewAmountUnreadable");
    return route && supplier.direction !== "UNKNOWN" ? `${direction} · ${route}` : direction;
  })();

  const outlay = summary.dealerOutlay;
  // A foreign-denominated dealer-borne line, or one whose amount cannot be
  // read, withholds the figure with its reason; otherwise the note counts
  // lines still without an actual.
  const recordedUnknownNote =
    outlay.recordedCostsReason === "UNSAFE_AMOUNT"
      ? t("OverviewCostsUnreadable")
      : t("OverviewCostsMixedDenomination");
  const recordedNote =
    outlay.recordedCostsMinor === null
      ? recordedUnknownNote
      : outlay.awaitingActuals > 0
        ? `${outlay.awaitingActuals} ${t("OverviewCostsAwaiting")}`
        : undefined;
  // Both operands known and still no sum: the addition left the safe range.
  const aggregateNote = outlay.aggregateReason === "UNSAFE_AMOUNT" ? t("OverviewAggregateUnreadable") : null;
  // Why the expected side is unknown, when it is: no policy is the common
  // case, but a foreign-currency actual or an unsafe figure withholds it too,
  // and each is a different sentence.
  const expectedUnknownNote = {
    NO_POLICY: t("OverviewNoPolicy"),
    MIXED_DENOMINATION: t("OverviewExpectedMixedDenomination"),
    UNSAFE_AMOUNT: t("OverviewExpectedUnreadable"),
    EXECUTION_FEE_UNCLASSIFIED: t("OverviewExpectedFeeUnclassified"),
  }[outlay.expectedCostsReason ?? "NO_POLICY"];

  return (
    <section aria-labelledby="deal-overview-heading" data-testid="deal-financial-overview">
      <h4 id="deal-overview-heading" className={groupHeading}>
        {t("OverviewHeading")}
      </h4>
      {unreadable.size > 0 && (
        <p role="alert" className={rowWarning} data-testid="overview-unreadable-alert">
          {t("OverviewUnreadableAlert")}
        </p>
      )}
      <dl className={rowList}>
        <Fact
          testId="overview-sale-price"
          label={t("OverviewCustomerSalePrice")}
          value={m(summary.customerSalePrice?.amountMinor ?? null)}
          note={summary.customerSalePrice ? t(BASIS_KEY[summary.customerSalePrice.basis]) : absentNote("customerSalePrice")}
        />
        <Fact
          testId="overview-approved-purchase"
          label={t("OverviewApprovedPurchase")}
          value={m(summary.approvedPurchaseAmountMinor)}
          note={summary.approvedPurchaseAmountMinor === null ? absentNote("approvedPurchaseAmount") : undefined}
        />
        <Fact
          testId="overview-customer-paid"
          label={t("OverviewCustomerPaid")}
          value={m(summary.customerPaidToDealer?.totalMinor ?? null)}
          tone="in"
          note={
            summary.customerPaidToDealer
              ? t("OverviewCustomerPaidNote")
              : unreadable.has("customerPaidToDealer")
                ? t("OverviewAmountUnreadable")
                : t("OverviewCustomerPaidUnknown")
          }
        />
        {summary.customerGapPlanned ? (
          <Fact
            testId="overview-gap-cash-planned"
            label={t("OverviewGapTotalPlanned")}
            value={m(summary.customerGapPlanned.totalMinor)}
            note={
              summary.customerGapPlanned.installmentMinor > 0
                ? `${t("OverviewGapCashBreakdown")}: ${money(summary.customerGapPlanned.cashMinor, cur)} · ${t("OverviewGapInstallmentBreakdown")}: ${money(summary.customerGapPlanned.installmentMinor, cur)}`
                : t("OverviewGapTotalPlannedNote")
            }
          />
        ) : unreadable.has("customerGapPlanned") ? (
          <Fact
            testId="overview-gap-cash-planned"
            label={t("OverviewGapTotalPlanned")}
            value={null}
            note={t("OverviewAmountUnreadable")}
          />
        ) : (summary.customerGapCashPlannedMinor !== null || unreadable.has("customerGapCashPlanned")) && (
          <Fact
            testId="overview-gap-cash-planned"
            label={t("OverviewGapCashPlanned")}
            value={m(summary.customerGapCashPlannedMinor)}
            note={summary.customerGapCashPlannedMinor === null ? t("OverviewAmountUnreadable") : t("OverviewGapCashPlannedNote")}
          />
        )}
        {((summary.customerGapToFinanceCompanyPlannedMinor ?? 0) > 0 ||
          unreadable.has("customerGapToFinanceCompanyPlanned")) && (
          <Fact
            testId="overview-gap-finance-company-planned"
            label={t("OverviewGapToFinanceCompanyPlanned")}
            value={m(summary.customerGapToFinanceCompanyPlannedMinor)}
            note={
              summary.customerGapToFinanceCompanyPlannedMinor === null
                ? t("OverviewAmountUnreadable")
                : t("OverviewGapToFinanceCompanyPlannedNote")
            }
          />
        )}
        {(summary.customerGapToFinanceCompanyUnconfirmedMinor ?? 0) > 0 && (
          <Fact
            testId="overview-gap-finance-company-unconfirmed"
            label={t("OverviewGapToFinanceCompanyUnconfirmed")}
            value={m(summary.customerGapToFinanceCompanyUnconfirmedMinor)}
            note={t("OverviewGapToFinanceCompanyUnconfirmedNote")}
          />
        )}
        <Fact
          testId="overview-first-payment"
          label={t("OverviewCustomerFirstPayment")}
          value={m(summary.customerFirstPaymentMinor)}
          note={summary.customerFirstPaymentMinor === null ? absentNote("customerFirstPayment") : undefined}
        />
        {/* SCRUM-690: the confirmed remittance is the receipt; the funded
            portion below is only the financed slice of the approved amount. */}
        {(received !== null || unreadable.has("financierReceived")) && (
          <Fact
            testId="overview-financier-received"
            label={t("OverviewFinancierReceived")}
            value={m(received)}
            tone="in"
            note={received === null ? t("OverviewAmountUnreadable") : <>{t("OverviewFinancierReceivedNote")}{setOffNote}</>}
          />
        )}
        <Fact
          testId="overview-financier"
          label={t("OverviewFinancierFunds")}
          value={m(summary.financier.fundedPortionMinor)}
          note={
            summary.financier.fundedPortionMinor === null
              ? absentNote("financierFundedPortion")
              : t("OverviewFinancierFundedNote")
          }
        />
        <Fact
          testId="overview-financier-balance"
          label={financierLabel}
          value={balance.value}
          note={balance.note}
        />
        <Fact
          testId="overview-dealer-contribution"
          label={t("OverviewDealerContribution")}
          value={m(outlay.plannedContributionMinor)}
          tone="dealer"
          note={outlay.plannedContributionMinor === null ? absentNote("plannedContribution") : t("OverviewDealerContributionNote")}
        />
        <Fact
          testId="overview-costs"
          label={t("OverviewCostsToDate")}
          value={m(outlay.recordedCostsMinor)}
          tone="out"
          note={recordedNote}
        />
        <Fact
          testId="overview-known-committed"
          label={t("OverviewKnownCommitted")}
          value={m(outlay.knownCommittedMinor)}
          tone="out"
          note={
            outlay.knownCommittedMinor !== null
              ? t("OverviewKnownCommittedNote")
              : outlay.recordedCostsMinor === null
                ? recordedUnknownNote
                : (aggregateNote ?? t("OverviewDealerPaidUnknown"))
          }
        />
        <Fact
          testId="overview-expected-remaining"
          label={t("OverviewCostsExpectedRemaining")}
          value={m(outlay.expectedCostsRemainingMinor)}
          tone="out"
          note={outlay.expectedCostsRemainingMinor === null ? expectedUnknownNote : undefined}
        />
        <Fact
          testId="overview-dealer-paid"
          label={t("OverviewDealerPaidTotal")}
          value={m(outlay.totalExpectedMinor)}
          tone="out"
          note={
            outlay.totalExpectedMinor !== null
              ? t("OverviewDealerPaidNote")
              : outlay.recordedCostsMinor === null
                ? recordedUnknownNote
                : outlay.knownCommittedMinor === null
                  ? (aggregateNote ?? t("OverviewDealerPaidUnknown"))
                  : outlay.expectedCostsRemainingMinor === null
                    ? expectedUnknownNote
                    : (aggregateNote ?? expectedUnknownNote)
          }
          emphasis
        />
        {(showProfit || supplierValue !== null) && (
          <Fact testId="overview-supplier" label={t("OverviewSupplierDue")} value={supplierValue} note={supplierNote} />
        )}
        {showProfit && (
          <DealNetProfitFact profit={summary.profit} money={(minor) => money(minor, cur)} t={t} />
        )}
      </dl>
    </section>
  );
}

/** One expense behind a total: plain, so it does not read as another total. */
function SpendRow({ title, date, amount }: Readonly<{ title: string; date: string; amount: string }>) {
  return (
    <div className={cn("flex items-baseline justify-between gap-5 ps-4 text-muted-foreground", rowLine)}>
      <dt className="min-w-0 break-words">
        <bdi>{title}</bdi> · <bdi dir="ltr">{date}</bdi>
      </dt>
      <dd>
        <Amount>{amount}</Amount>
      </dd>
    </div>
  );
}

/**
 * What the vehicle cost the dealership BEFORE this deal — itemized, with the
 * rule that decides what counts stated beside it, and what was seen but not
 * counted said out loud rather than silently dropped.
 */
export function VehicleCostBasisSection({
  basis,
  money,
  formatDate,
  t,
}: Readonly<{ basis: VehicleCostBasisData; money: Formatter; formatDate: (ms: number) => string; t: T }>) {
  if (!basis.available) {
    const reasonKey = {
      NO_COST_RECORDED: "CostBasisNoCost",
      MIXED_DENOMINATION: "CostBasisMixedDenomination",
      UNREADABLE_AMOUNT: "CostBasisUnreadable",
      TOO_MANY_ROWS: "CostBasisTooManyRows",
      AMBIGUOUS_OWNERSHIP_HISTORY: "CostBasisPreparationAmbiguous",
    }[basis.reason];
    return (
      <section aria-labelledby="deal-cost-basis-heading" data-testid="deal-cost-basis">
        <h4 id="deal-cost-basis-heading" className={groupHeading}>
          {t("CostBasisHeading")}
        </h4>
        <p className={sectionNote}>{t(reasonKey)}</p>
      </section>
    );
  }
  const cur = basis.currency;
  const excluded = [
    [basis.excluded.pendingCount, "CostBasisExcludedPending"],
    [basis.excluded.reversedCount, "CostBasisExcludedReversed"],
    [basis.excluded.periodExpenseCount, "CostBasisExcludedPeriod"],
    [basis.excluded.afterCutoffCount, "CostBasisExcludedAfter"],
  ] as const;
  const excludedText = excluded
    .filter(([count]) => count > 0)
    .map(([count, key]) => `${count} ${t(key)}`)
    .join(" · ");

  return (
    <section aria-labelledby="deal-cost-basis-heading" data-testid="deal-cost-basis" className="space-y-1">
      <h4 id="deal-cost-basis-heading" className={groupHeading}>
        {t("CostBasisHeading")}
      </h4>
      <dl className={rowList}>
        <Row label={basis.consigned ? t("CostBasisBaseConsigned") : t("CostBasisBase")}>
          <Amount>{money(basis.baseMinor, cur)}</Amount>
        </Row>
        {basis.landedCostMinor !== null && basis.landedCostMinor > 0 && (
          <Row label={t("CostBasisLanded")}>
            <Amount>{money(basis.landedCostMinor, cur)}</Amount>
          </Row>
        )}
        <Row
          label={t("CostBasisExpenses")}
          note={
            basis.lineDetail === "WITHHELD" ? (
              <span data-testid="deal-cost-basis-lines-withheld">{t("CostBasisLinesWithheld")}</span>
            ) : basis.expenses.length === 0 ? (
              t("CostBasisNoExpenses")
            ) : undefined
          }
        >
          <Amount>{money(basis.eligibleExpensesMinor, cur)}</Amount>
        </Row>
        {basis.lineDetail !== "WITHHELD" &&
          basis.expenses.map((row) => (
            <SpendRow key={row.id} title={row.title} date={formatDate(row.date)} amount={money(row.capitalizedMinor, cur)} />
          ))}
        <Row strong label={t("CostBasisTotal")} testId="deal-cost-basis-total">
          <Amount>{money(basis.totalBeforeDealMinor, cur)}</Amount>
        </Row>
      </dl>
      <p className={sectionNote}>{t("CostBasisRule")}</p>
      {excludedText && (
        <p className={sectionNote} data-testid="deal-cost-basis-excluded">
          {t("CostBasisExcluded")}: {excludedText}
        </p>
      )}
    </section>
  );
}

/**
 * SOURCED only: what the dealership spent preparing the SUPPLIER's car before
 * the deal — beside the supplier's cost, never added to it, subtracted once
 * from the headline. Withheld with its reason when the evidence cannot be
 * stated; never a zero standing in for "unknown".
 */
export function DealerPreparationSection({
  preparation,
  money,
  formatDate,
  t,
}: Readonly<{ preparation: DealerPreparationData; money: Formatter; formatDate: (ms: number) => string; t: T }>) {
  if (!preparation.available) {
    const reasonKey = {
      MIXED_DENOMINATION: "CostBasisMixedDenomination",
      UNREADABLE_AMOUNT: "CostBasisUnreadable",
      TOO_MANY_ROWS: "CostBasisTooManyRows",
      AMBIGUOUS_OWNERSHIP_HISTORY: "CostBasisPreparationAmbiguous",
    }[preparation.reason];
    return (
      <section aria-labelledby="deal-preparation-heading" data-testid="deal-preparation">
        <h4 id="deal-preparation-heading" className={groupHeading}>
          {t("CostBasisPreparation")}
        </h4>
        <p className={sectionNote}>{t(reasonKey)}</p>
      </section>
    );
  }
  const cur = preparation.currency;
  return (
    <section aria-labelledby="deal-preparation-heading" data-testid="deal-preparation" className="space-y-1">
      <div className={cn(rowList, "flex items-baseline justify-between gap-5")}>
        <h4 id="deal-preparation-heading" className={groupHeading}>
          {t("CostBasisPreparation")}
        </h4>
        <bdi dir="ltr" className="shrink-0 whitespace-nowrap font-bold tabular-nums" data-testid="deal-preparation-total">
          {money(preparation.totalMinor, cur)}
        </bdi>
      </div>
      {preparation.lineDetail === "WITHHELD" ? (
        <p className={sectionNote} data-testid="deal-preparation-lines-withheld">
          {t("CostBasisLinesWithheld")}
        </p>
      ) : preparation.expenses.length === 0 ? (
        <p className={sectionNote}>{t("CostBasisPreparationNone")}</p>
      ) : (
        <dl className={rowList}>
          {preparation.expenses.map((row) => (
            <SpendRow key={row.id} title={row.title} date={formatDate(row.date)} amount={money(row.netMinor, cur)} />
          ))}
        </dl>
      )}
      <p className={sectionNote}>{t("CostBasisPreparationNote")}</p>
    </section>
  );
}
