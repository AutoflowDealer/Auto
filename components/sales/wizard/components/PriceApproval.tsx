"use client";
import { WithdrawCashPrice } from "../../WithdrawCashPrice";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { GENERIC_ERROR_MESSAGE, getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { CarVerdict } from "../readiness";
import { DEFAULT_TERM_MONTHS, saleTotal, type SaleDraft } from "../saleDraft";

/** What needs attention, in the one warm amber panel. */
export const warnPanel =
  "rounded-[18px] border border-(--show-amber-text)/40 bg-(--show-panel) p-4 @min-[640px]:rounded-[22px] @min-[640px]:p-6";

/**
 * The price below the lowest allowed: what the server said about exactly this
 * car at this price. Cash requests also belong to one buyer and transaction.
 */
export function PriceApproval({ verdict, draft, note, cashLine }: Readonly<{
  verdict: CarVerdict | undefined;
  draft: SaleDraft;
  note?: string;
  cashLine?: number;
}>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const money = useMoneyDisplay();
  const requestApproval = useMutation(api.approvals.requestProfitApproval);
  const [requesting, setRequesting] = useState(false);
  if (!verdict || (verdict.livenessOnly && !cashLine) || (cashLine && !verdict.cashIntent)) return null;
  const label = cashLine ? interpolate(t("WizardCashPriceLine"), { line: String(cashLine), price: money.format(verdict.salePrice) }) : null;

  if (cashLine && ["UNREADABLE", "INVALID", "NOT_FOUND", "VEHICLE_DELETED"].includes(verdict.status)) {
    return <p role="alert" className={warnPanel}>{label} · {t("CashPriceUnavailable")}</p>;
  }
  const figures = {
    margin: verdict.margin === undefined ? "" : money.format(verdict.margin),
    minimum: verdict.minimumProfit === undefined ? "" : money.format(verdict.minimumProfit),
  };
  if (verdict.status === "APPROVED")
    return (
      <div role="status" className="rounded-[18px] bg-profit-positive/10 p-4">
        <p className="font-extrabold text-profit-positive">{t("WizardProfitApprovedTitle")}</p>
        <p className="text-[0.9375rem]">{label ?? interpolate(t("WizardProfitApprovedBody"), figures)}</p>
      </div>
    );
  if (verdict.status !== "REQUIRED" && verdict.status !== "PENDING" && verdict.status !== "REJECTED") return null;

  async function ask(asked: CarVerdict) {
    if (!activeOrgId || requesting) return;
    setRequesting(true);
    try {
      await requestApproval({
        orgId: activeOrgId as Id<"organizations">,
        vehicleId: asked.vehicleId as Id<"vehicles">,
        salePrice: asked.salePrice,
        ...(asked.cashIntent ? { cashIntent: asked.cashIntent } : { wizardSnapshot: {
          paymentType: "INSTALLMENT",
          vehiclePrice: saleTotal(draft),
          desiredProfit: 0,
          downPayment: draft.downPayment,
          termMonths: draft.termMonths || DEFAULT_TERM_MONTHS,
          selectedCompanyId: draft.selectedCompanyId,
          manualProfitRate: draft.manualProfitRate || 0,
          manualInsuranceRate: draft.manualInsuranceRate || 0,
          manualExecutionCommission: draft.manualExecutionCommission || 0,
          manualExecutionFees: draft.manualExecutionFees,
          manualIncludesCommissionInDebt: draft.manualIncludesCommissionInDebt ?? true,
        } }),
      });
    } catch (error) {
      console.error("requestProfitApproval failed", error);
      // SCRUM-682: a coded refusal is translated; anything else gets this request's own words.
      const message = getLocalizedErrorMessage(error, t);
      toast.error(message === GENERIC_ERROR_MESSAGE ? t("WizardProfitApprovalRequestFailed") : message);
    } finally {
      setRequesting(false);
    }
  }

  return (
    <section data-testid="price-approval" role="status" className={warnPanel}>
      <p className="text-xl font-extrabold text-(--show-amber-text)">{t("WizardProfitApprovalRequiredTitle")}</p>
      {label && <p className="mt-1 font-bold">{label}</p>}
      <p className="mt-1">{label ? t("WizardCashPriceReview") : interpolate(t("WizardProfitApprovalRequiredBody"), figures)}</p>
      {note && <p className="mt-1 text-muted-foreground">{note}</p>}
      {verdict.status === "PENDING" ? (
        <div className="mt-3 space-y-3">
          <p className="font-bold">{t("WizardProfitApprovalPending")}</p>
          {cashLine && verdict.requestId && <WithdrawCashPrice requestId={verdict.requestId} />}
        </div>
      ) : (
        <>
          {verdict.status === "REJECTED" && <p className="mt-3 font-bold">{t("WizardProfitApprovalRejected")}</p>}
          <button
            type="button"
            disabled={requesting}
            onClick={() => ask(verdict)}
            className={cn(outlineButton, "mt-4 w-full disabled:cursor-not-allowed disabled:opacity-50 @min-[640px]:w-auto")}
          >
            {t(requesting ? "WizardProfitApprovalRequesting" : "WizardProfitApprovalRequestAction")}
          </button>
        </>
      )}
    </section>
  );
}
