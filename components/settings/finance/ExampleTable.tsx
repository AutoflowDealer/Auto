"use client";
import { useId } from "react";
import { useTermLabel } from "@/components/accounting/openingExpensePrepaid/expensePrepaidShared";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { useCurrency } from "@/hooks/useCurrency";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { EXAMPLE, exampleFor, type Company, type ExampleRow } from "./companyTerms";

const cell = "border-b py-3 pe-3 text-start align-top last:pe-0";
// Only a long name may break inside a word: an amount cut in two reads as two amounts.
const figure = `${cell} whitespace-nowrap`;

/** The same car at every company in use, worked out as a quote works it out. */
export function ExampleTable({ companies }: Readonly<{ companies: readonly Company[] }>) {
  const { t, locale } = useLanguage();
  const { code } = useCurrency();
  const months = useTermLabel();
  const id = useId();
  const active = companies.filter((company) => company.isActive);
  if (!active.length) return null;

  const money = (amount: number) => formatMoneyDisplay(amount, code, locale);
  function whyNot(row: Extract<ExampleRow, { missing: string }>, company: Company) {
    if (row.missing === "fee") return t("FinCoFeeMissing");
    return row.missing === "term"
      ? interpolate(t("FinCoLongestTerm"), { months: months(company.maxTermMonths) })
      : t("FinCoGraceTooLong");
  }
  return (
    <section aria-labelledby={id}>
      <SectionHead
        id={id}
        title={t("FinCoExample")}
        note={interpolate(t("FinCoExampleNote"), {
          price: money(EXAMPLE.vehiclePrice),
          first: money(EXAMPLE.downPayment),
          months: months(EXAMPLE.termMonths),
        })}
      />
      <table className="w-full border-t">
        <thead>
          <tr className="text-[0.9375rem] text-muted-foreground">
            {["FinCoColCompany", "FinCoColFinances", "FinCoColInstalment"].map((key) => (
              <th key={key} scope="col" className={`${cell} font-medium`}>
                {t(key)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {active.map((company) => {
            const row = exampleFor(company);
            return (
              <tr key={company._id}>
                <th scope="row" className={`${cell} font-bold [overflow-wrap:anywhere]`}>
                  <bdi>{company.name}</bdi>
                </th>
                {"missing" in row ? (
                  <td colSpan={2} className={`${cell} text-(--show-amber-text)`}>
                    {whyNot(row, company)}
                  </td>
                ) : (
                  <>
                    <td className={figure}>{money(row.financed)}</td>
                    <td className={`${figure} font-bold`}>{money(row.instalment)}</td>
                  </>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
