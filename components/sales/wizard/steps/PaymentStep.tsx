"use client";
import { useState, type Dispatch } from "react";
import { useQuery } from "convex/react";
import { ChevronRight } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { interpolate } from "@/lib/i18n/interpolate";
import { CustomerStatusChecklist } from "../components/CustomerStatusChecklist";
import { FinancePanel } from "../components/FinancePanel";
import { FieldError, NumberField } from "../components/NumberField";
import { PriceApproval } from "../components/PriceApproval";
import { StepFooter } from "../components/WizardFrame";
import { blockerWords } from "../reasonWords";
import { isSeveralCars, verdictFor, type Blocker, type LiveFacts, type Reason } from "../readiness";
import { saleTotal, type SaleDraft, type SaleDraftAction } from "../saleDraft";
import type { PaymentType } from "../types";

/** One way to pay, as a large row. */
function Choice({ title, note, chosen, disabled, onChoose }: Readonly<{
  title: string;
  note: string;
  chosen: boolean;
  disabled?: boolean;
  onChoose: () => void;
}>) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      onClick={onChoose}
      disabled={disabled}
      aria-pressed={chosen}
      className="flex min-h-[92px] w-full items-center gap-4 border-t py-4 text-start last:border-b enabled:hover:bg-(--show-panel) disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--show-accent-text)"
    >
      <span className="min-w-0 grow">
        <span className="flex flex-wrap items-baseline gap-x-3 text-xl font-extrabold">
          {title}
          {chosen && <span className="text-base font-bold text-[#2c664c] dark:text-[#93d3b2]">{t("WizChosen")}</span>}
        </span>
        <span className="block text-muted-foreground">{note}</span>
      </span>
      {!disabled && <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground rtl:-scale-x-100" />}
    </button>
  );
}

/** Step 2, the question: only the ways the dealership allows, and finance for one car only. */
export function PaymentChoice({ draft, payment, types, blocker, onChoose, onNext, onBack }: Readonly<{
  draft: SaleDraft;
  payment: PaymentType | null;
  types: LiveFacts["types"];
  blocker: Blocker | null;
  onChoose: (payment: PaymentType) => void;
  onNext: () => void;
  onBack: () => void;
}>) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const several = isSeveralCars(draft);
  const footer = { onBack, back: t("Back") };

  if (!types)
    return (
      <>
        <p role="status" className="text-muted-foreground">
          {t("Loading")}
        </p>
        <StepFooter {...footer} />
      </>
    );
  return (
    <>
      {types.length === 0 && <p role="alert">{t("WizNoPayment")}</p>}
      <div data-testid="payment-choice">
        {types.includes("CASH") && (
          <Choice
            title={t("WizCash")}
            note={interpolate(t("WizCashNote"), { price: money.format(saleTotal(draft)) })}
            chosen={payment === "CASH"}
            onChoose={() => onChoose("CASH")}
          />
        )}
        {types.includes("INSTALLMENT") && (
          <Choice
            title={t("WizFinance")}
            note={t(several ? "WizFinanceOneCar" : "WizFinanceNote")}
            chosen={payment === "INSTALLMENT" && !several}
            disabled={several}
            onChoose={() => onChoose("INSTALLMENT")}
          />
        )}
      </div>
      <StepFooter {...footer} {...(payment === "CASH" && !blocker ? { onNext, next: t("WizContinue") } : {})} />
    </>
  );
}

const TERM_REASONS: readonly Reason[] = ["TERM_INVALID", "TERM_TOO_LONG"];

/** Step 2 after "finance": the first payment, the years, how the customer works, and the companies. */
export function FinanceStep({ draft, dispatch, verdicts, blocker, onNext, onBack }: Readonly<{
  draft: SaleDraft;
  dispatch: Dispatch<SaleDraftAction>;
  verdicts: LiveFacts["verdicts"];
  blocker: Blocker | null;
  onNext: () => void;
  onBack: () => void;
}>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const money = useMoneyDisplay();
  const [attempted, setAttempted] = useState(false);
  const statuses = useQuery(api.orgCustomerStatuses.listForQuotes, activeOrgId ? { orgId: activeOrgId } : "skip");
  const price = saleTotal(draft);
  const line = draft.lines[0];
  const coversPrice = draft.downPayment >= price;
  const setManual = (terms: Extract<SaleDraftAction, { type: "setManual" }>["terms"]) =>
    dispatch({ type: "setManual", terms });

  const reason = blocker && blocker.kind !== "pending" ? blocker.reason : null;
  const words = blocker && blocker.kind !== "pending" ? blockerWords(blocker, t) : null;
  const termError = attempted && reason && TERM_REASONS.includes(reason) ? words : null;
  // The first payment says so at once, as before: the companies are gone until it is fixed.
  // Below zero is said there too, once they try to go on.
  const negativeError = attempted && reason === "DOWN_PAYMENT_NEGATIVE" ? words : null;
  const paymentError = coversPrice ? t("DownPaymentMustBeBelowPrice") : negativeError;
  const otherError = attempted && !termError && !paymentError && blocker?.kind === "missing" ? words : null;

  return (
    <>
      <div className="space-y-7">
        <div className="grid gap-5 @min-[640px]:grid-cols-2">
          <NumberField
            label={`${t("DownPayment")} (${money.label})`}
            name="downPayment"
            value={draft.downPayment}
            onChange={(downPayment) => dispatch({ type: "setDownPayment", downPayment })}
            error={paymentError}
          />
          <NumberField
            label={t("TermMonths")}
            name="termMonths"
            step="1"
            value={draft.termMonths}
            onChange={(termMonths) => dispatch({ type: "setTermMonths", termMonths })}
            error={termError}
          />
        </div>
        <CustomerStatusChecklist
          options={statuses}
          selected={draft.customerStatuses ?? []}
          onToggle={(statusId) => dispatch({ type: "toggleStatus", statusId })}
        />
        {coversPrice ? (
          <p data-testid="finance-panel-blocked" className="border-y py-5 text-muted-foreground">
            {t("FinanceOptionsAwaitValidDownPayment")}
          </p>
        ) : (
          <>
            {draft.companyCleared && !draft.selectedCompanyId && (
              <p role="status" data-testid="finance-company-reset-notice" className="font-bold text-(--show-amber-text)">
                {t("FinanceCompanyResetByEdit")}
              </p>
            )}
            <FinancePanel
              vehicleId={line?.vehicleId ?? ""}
              vehiclePrice={price}
              downPayment={draft.downPayment}
              termMonths={draft.termMonths}
              selectedCompanyId={draft.selectedCompanyId}
              onSelectCompany={(companyId) => dispatch({ type: "selectCompany", companyId })}
              customerStatuses={draft.customerStatuses ?? []}
              manualProfitRate={draft.manualProfitRate || 0}
              manualInsuranceRate={draft.manualInsuranceRate || 0}
              onChangeManualProfitRate={(manualProfitRate) => setManual({ manualProfitRate })}
              onChangeManualInsuranceRate={(manualInsuranceRate) => setManual({ manualInsuranceRate })}
              manualExecutionCommission={draft.manualExecutionCommission || 0}
              onChangeManualExecutionCommission={(manualExecutionCommission) => setManual({ manualExecutionCommission })}
              manualExecutionFees={draft.manualExecutionFees}
              onChangeManualExecutionFees={(manualExecutionFees) => setManual({ manualExecutionFees })}
              manualIncludesCommissionInDebt={draft.manualIncludesCommissionInDebt ?? true}
              onChangeManualIncludesCommissionInDebt={(manualIncludesCommissionInDebt) =>
                setManual({ manualIncludesCommissionInDebt })
              }
            />
          </>
        )}
        {line && <PriceApproval verdict={verdictFor(verdicts, line)} draft={draft} />}
        {otherError && <FieldError>{otherError}</FieldError>}
      </div>
      <StepFooter
        onBack={onBack}
        back={t("Back")}
        onNext={() => (blocker ? setAttempted(true) : onNext())}
        next={t("WizContinue")}
        disabled={blocker?.kind === "pending" || blocker?.kind === "blocked" || coversPrice}
        note={blocker?.kind === "pending" ? t("WizChecking") : null}
      />
    </>
  );
}
