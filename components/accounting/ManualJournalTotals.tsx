"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { Fact } from "./journal/bits";

interface ManualJournalTotalsProps {
  /** The currency the journal will be saved in, or null when none can be shown (displayedJournalCurrency). */
  currency: string | null;
  debits: string;
  credits: string;
  balanced: boolean;
  totalTooLarge: boolean;
  currencyError: string | null;
}

const problem = "font-bold text-(--show-accent-text)";

/** Journal currency, totals and balance state of the manual journal form (presentation only; the figures are computed by the dialog). */
export function ManualJournalTotals({ currency, debits, credits, balanced, totalTooLarge, currencyError }: ManualJournalTotalsProps) {
  const { t } = useLanguage();
  return (
    <div className="space-y-2">
      <dl className="flex flex-wrap gap-x-10 gap-y-2">
        <Fact name={t("TotalDebits")} testId="manual-journal-total-debits"><bdi dir="ltr">{debits}</bdi></Fact>
        <Fact name={t("TotalCredits")} testId="manual-journal-total-credits"><bdi dir="ltr">{credits}</bdi></Fact>
        <Fact name={t("ManualJournalCurrency")} testId="manual-journal-currency"><bdi dir="ltr">{currency ?? "—"}</bdi></Fact>
      </dl>
      <p className="font-bold">{t(balanced ? "ManWriteEven" : "ManWriteUneven")}</p>
      {totalTooLarge && (
        <p role="alert" data-testid="manual-journal-total-too-large" className={problem}>{t("ManualJournalAmountTooLarge")}</p>
      )}
      {currencyError && <p role="alert" data-testid="manual-journal-currency-error" className={problem}>{currencyError}</p>}
    </div>
  );
}
