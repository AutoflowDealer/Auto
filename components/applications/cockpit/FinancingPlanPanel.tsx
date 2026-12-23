"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Eye, EyeOff } from "lucide-react";
import { Amount, groupHeading, Row, rowList, sectionNote } from "./SectionRows";

/**
 * The CUSTOMER'S financing plan, as the quote recorded it.
 *
 * Every figure here is what the customer agreed to pay and over how long. None
 * of it is what the finance company remits to the dealership or what the
 * dealership earns — those are the deal's ECONOMICS and live in the money
 * panel — and the two are never derived from each other here: a plan figure is
 * shown when the quote carries it and is otherwise marked unavailable, never
 * computed from the others (SCRUM-215 P4 information parity, c19345/c19384).
 *
 * `currency` is the deal's own pinned denomination; when the row predates the
 * pin, the org currency it was built in. Majors, formatted as the quote stored
 * them.
 */
export type FinancingPlanFacts = {
  /** The financier's display name, or null on an internal plan with none. */
  financierName: string | null;
  currency: string;
  vehiclePrice: number | undefined;
  downPayment: number | undefined;
  termMonths: number | undefined;
  monthlyInstallment: number | undefined;
  totalFinancedAmount: number | undefined;
  /**
   * The customer's national identifier exactly as the same `applications.get`
   * query already serves it to this caller — no wider access is granted here.
   * `null` when the customer has none recorded.
   */
  nationalId: string | null;
};

/** "••••1234": everything but the last four masked, as an LTR run. */
function maskIdentifier(value: string): string {
  const visible = value.slice(-4);
  return `${"•".repeat(Math.max(0, value.length - visible.length))}${visible}`;
}

export function FinancingPlanPanel({
  plan,
  formatMajor,
  t,
}: Readonly<{
  plan: FinancingPlanFacts;
  /** Spells a major amount in the plan's currency. */
  formatMajor: (major: number, currency: string) => string;
  t: (key: string) => string;
}>) {
  const [identifierShown, setIdentifierShown] = useState(false);

  const money = (value: number | undefined) =>
    value === undefined ? (
      t("FactUnavailable")
    ) : (
      <Amount>{formatMajor(value, plan.currency)}</Amount>
    );

  return (
    <div data-testid="deal-financing-plan">
      <h4 className={groupHeading}>{t("FinancingPlanHeading")}</h4>
      <p className={sectionNote}>{t("FinancingPlanNote")}</p>
      <dl className={rowList}>
        {plan.financierName && (
          <Row label={t("FinancingProvider")}>
            <bdi>{plan.financierName}</bdi>
          </Row>
        )}
        <Row label={t("CustomerPrice")}>{money(plan.vehiclePrice)}</Row>
        <Row label={t("DownPaymentLabel")}>{money(plan.downPayment)}</Row>
        <Row label={t("FinancedAmountLabel")}>{money(plan.totalFinancedAmount)}</Row>
        <Row label={t("TermLabel")}>
          {plan.termMonths === undefined ? (
            t("FactUnavailable")
          ) : (
            <>
              <bdi className="tabular-nums" dir="ltr">
                {plan.termMonths}
              </bdi>{" "}
              {t("MonthsUnit")}
            </>
          )}
        </Row>
        <Row label={t("InstallmentLabel")}>{money(plan.monthlyInstallment)}</Row>
        {plan.nationalId && (
          <Row label={t("NationalIdLabel")}>
            <span className="flex items-center justify-end gap-1.5">
              <bdi className="tabular-nums" dir="ltr" data-testid="deal-financing-plan-national-id">
                {identifierShown ? plan.nationalId : maskIdentifier(plan.nationalId)}
              </bdi>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="-my-2 size-11 shrink-0"
                aria-pressed={identifierShown}
                aria-label={t(identifierShown ? "HideNationalId" : "ShowNationalId")}
                onClick={() => setIdentifierShown((shown) => !shown)}
              >
                {identifierShown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
            </span>
          </Row>
        )}
      </dl>
    </div>
  );
}
