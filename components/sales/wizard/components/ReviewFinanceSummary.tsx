"use client";

import { cn } from "@/lib/utils";
import { panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";

const DOC_TRANSLATIONS: Record<string, string> = {
  "هوية": "ID Card",
  "كشف ضمان": "Social Security Statement",
  "شهادة راتب": "Salary Certificate",
  "اي كفيلين": "Any Two Guarantors",
  "كفيل درجة اولى": "First-Degree Guarantor",
  "اثبات دخل كفيل درجة اولى": "First-Degree Guarantor Proof of Income",
  "اي كفيل": "Any Guarantor",
  "فاتورة كهرباء": "Electricity Bill",
  "دفتر عائلة": "Family Book",
  "عقد ايجار": "Lease Agreement",
  "كفيل انثى او كفيل عادي (يفضل انثى)": "Female Guarantor or Regular (Female Preferred)",
  "هوية/كفيل انثى": "ID / Female Guarantor",
};

/** A document rule's name in the page language; custom names without a translation stay as entered. */
export function documentDisplayName(name: string, isRtl: boolean): string {
  return isRtl ? name : DOC_TRANSLATIONS[name] || name;
}

interface ReviewFinanceSummaryProps {
  isCash: boolean;
  companyName: string;
  profitRateApplied?: number;
  monthlyInstallment: number;
  totalFinancedAmount: number;
  totalProfit: number;
  takafulAmount?: number;
  desiredProfit?: number;
  /** The terms the salesperson commits to (SCRUM-609 F-03): shown above what the financier derives. */
  salePrice?: number;
  downPayment?: number;
  termMonths?: number;
  className?: string;
}

export default function ReviewFinanceSummary({
  isCash,
  companyName,
  profitRateApplied,
  monthlyInstallment,
  totalFinancedAmount,
  totalProfit,
  desiredProfit = 0,
  salePrice,
  downPayment,
  termMonths,
  className,
}: ReviewFinanceSummaryProps) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  return (
    <section className={cn(panel, "space-y-4 p-4 @min-[640px]:p-6 [overflow-wrap:anywhere]", className)}>
      <h2 className="flex flex-wrap items-baseline justify-between gap-2 text-lg font-extrabold">
        <bdi>{companyName}</bdi>
        {!isCash && profitRateApplied !== undefined && (
          <span className="text-sm font-normal text-muted-foreground"><bdi>{profitRateApplied}%</bdi> {t("Rate")}</span>
        )}
      </h2>
      {isCash ? (
        <dl>
          <dt className="text-muted-foreground">{t("TotalToCollect")}</dt>
          <dd className="text-3xl font-extrabold tabular-nums text-(--show-accent-text)">{money.format(totalFinancedAmount)}</dd>
        </dl>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 @min-[640px]:grid-cols-[2fr_1fr]">
            <dl data-testid="review-deal-terms" className="grid grid-cols-2 gap-3">
              {salePrice !== undefined && (
                <div className="col-span-2">
                  <dt className="text-sm text-muted-foreground">{t("SalePrice")}</dt>
                  <dd className="text-2xl font-extrabold tabular-nums">{money.format(salePrice)}</dd>
                </div>
              )}
              {downPayment !== undefined && (
                <div>
                  <dt className="text-sm text-muted-foreground">{t("DownPayment")}</dt>
                  <dd className="font-bold tabular-nums">{money.format(downPayment)}</dd>
                </div>
              )}
              {termMonths !== undefined && (
                <div>
                  <dt className="text-sm text-muted-foreground">{t("TermMonths")}</dt>
                  <dd className="font-bold tabular-nums">{termMonths}</dd>
                </div>
              )}
            </dl>
            <dl className="self-end">
              <dt className="text-sm text-muted-foreground">{t("Monthly")}</dt>
              <dd className="text-3xl font-extrabold tabular-nums text-(--show-accent-text)">
                {money.format(monthlyInstallment)}
              </dd>
            </dl>
          </div>
          <dl className="flex flex-wrap gap-x-8 gap-y-3 border-t pt-4 text-sm">
            <div>
              <dt className="text-muted-foreground">{t("FinancedAmount")}</dt>
              <dd className="font-bold tabular-nums">{money.format(totalFinancedAmount)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("FinanceCompanyProfit")}</dt>
              <dd className="font-bold tabular-nums">{money.format(totalProfit)}</dd>
            </div>
            {!!desiredProfit && (
              <div>
                <dt className="text-muted-foreground">{t("YourProfit")}</dt>
                <dd className="font-bold tabular-nums">{money.format(desiredProfit)}</dd>
              </div>
            )}
          </dl>
        </>
      )}
    </section>
  );
}
