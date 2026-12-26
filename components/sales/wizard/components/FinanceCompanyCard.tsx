"use client";

import { useId } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import type { FinanceComparisonResult } from "../hooks/useFinanceComparison";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { documentDisplayName } from "./ReviewFinanceSummary";

const DESC_TRANSLATIONS: Record<string, string> = {
  "في حال كان العمل على تطبيقات التوصيل يطلب كفيل درجة اولى بالاضافة الى كفيل عادي": "If working on delivery apps, a 1st-degree guarantor and a regular guarantor are required.",
  "في حالة السجل التجاري يجب ان يكون السجل لسنة او اكثر ويرفق معه كشف حساب و رخصة مهن. (ملاحظة: تمويل فقط BYD Toyota KIA)": "For commercial register, it must be 1+ year old with bank statement and vocational license. (Note: Only finances BYD, Toyota, KIA)",
  "في حال كان العمل على تطبيقات التوصيل يطلب كفيل درجة اولى وكفيل عادي": "If working on delivery apps, a 1st-degree guarantor and a regular guarantor are required.",
  "في حالة السجل التجاري يجب ان يكون السجل لسنة او اكثر ويرفق معه كشف حساب و رخصة مهن": "For commercial register, it must be 1+ year old with bank statement and vocational license.",
  "المستعمل عمر 7 سنوات او اقل": "Used vehicles must be 7 years old or less."
};

interface FinanceCompanyCardProps {
  result: FinanceComparisonResult;
  selected: boolean;
  onSelect: (companyId: string) => void;
}

export function FinanceCompanyCard({
  result,
  selected,
  onSelect,
}: FinanceCompanyCardProps) {
  const { isRtl, t } = useLanguage();
  const money = useMoneyDisplay();

  const info = useId();
  const blocked = !result.feesConfigured || result.exceedsValuation;
  const docs = result.companyDocs ?? [];

  return (
    <div className="border-t py-1 [overflow-wrap:anywhere]">
      <button
        type="button"
        disabled={blocked}
        aria-label={result.companyName}
        aria-describedby={info + "-terms" + (result.feesConfigured && result.monthlyInstallment !== undefined ? " " + info + "-monthly" : "") + (blocked ? " " + info + "-reason" : "")}
        aria-pressed={selected && !blocked}
        onClick={() => onSelect(result.companyId)}
        className={cn(
          "flex min-h-20 w-full flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl px-3 py-3 text-start enabled:hover:bg-(--show-panel) disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-(--show-accent-text)",
          selected && !blocked && "bg-(--show-panel)"
        )}
      >
        <span className="min-w-0 grow basis-48">
          <span className="flex flex-wrap items-center gap-2 text-lg font-extrabold">
            <bdi>{result.companyName}</bdi>
            {selected && !blocked && (
              <span className="inline-flex items-center gap-1 text-sm text-[#2c664c] dark:text-[#93d3b2]">
                {t("CompanySelected")}
              </span>
            )}
          </span>
          <span id={info + "-terms"} className="block text-sm text-muted-foreground">
            {t("ProfitRate")} <bdi>{result.profitRate}%</bdi>
            {result.feesConfigured && result.totalFinancedAmount !== undefined && (
              <> · {t("FinancedAmount")} <bdi>{money.format(result.totalFinancedAmount)}</bdi></>
            )}
          </span>
        </span>
        {result.feesConfigured && result.monthlyInstallment !== undefined && (
          <span id={info + "-monthly"} className="min-w-0">
            <span className="block text-sm text-muted-foreground">{t("MonthlyInstallment")}</span>
            <bdi className="text-xl font-extrabold tabular-nums">{money.format(result.monthlyInstallment)}</bdi>
          </span>
        )}
        {blocked && (
          <span id={info + "-reason"} className="basis-full font-bold text-(--show-amber-text)">
            {result.feesConfigured ? t("ExceedsLimit") : t("FeesNotConfigured")}
            {!result.feesConfigured && <span className="block text-sm font-normal">{t("ConfigureFeesInSettings")}</span>}
            {result.exceedsValuation && result.totalFinancedAmount !== undefined && result.minimumDownPayment !== undefined && (
              <span className="block text-sm font-normal">
                {t("ExceedingBy")} <bdi>{money.format(result.totalFinancedAmount - result.maxFinancingAllowed)}</bdi>
                {" · "}{t("MinDownPayment")} <bdi>{money.format(result.minimumDownPayment)}</bdi>
              </span>
            )}
          </span>
        )}
      </button>
      {(result.totalProfit !== undefined || docs.length > 0 || !!result.takafulAmount) && (
        <details className="group px-3 text-sm">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 font-bold text-(--show-accent-text)">
            <span>{t("WizOfferDetails")}</span><bdi className="sr-only">{result.companyName}</bdi><ChevronDown className="size-4 group-open:rotate-180" aria-hidden />
          </summary>
          <div className="space-y-1 pb-4">
            {result.totalProfit !== undefined && <p>{t("TotalProfit")} <bdi>{money.format(result.totalProfit)}</bdi></p>}
            {result.takafulAmount !== undefined && result.takafulAmount > 0 && (
              <p>{t("Takaful")} <bdi>{money.format(result.takafulAmount)}</bdi></p>
            )}
            {docs.length > 0 && (
              <>
                <p className="font-bold">{t("RequiredDocuments")}</p>
                <ul className="list-disc space-y-1 ps-5">
                  {docs.map((doc) => (
                    <li key={doc._id}>
                      <bdi>{documentDisplayName(doc.documentName, isRtl)}</bdi>
                      {doc.isRequired && <span className="ms-1 text-(--show-amber-text)">*</span>}
                      {doc.description && (
                        <bdi className="block text-muted-foreground">
                          {isRtl ? doc.description : DESC_TRANSLATIONS[doc.description] || doc.description}
                        </bdi>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
