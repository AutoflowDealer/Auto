"use client";
import type { ReactNode } from "react";
import { useTermLabel } from "@/components/accounting/openingExpensePrepaid/expensePrepaidShared";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { RowActions, SettingsRow } from "@/components/settings/SettingsList";
import { inText } from "@/components/settings/settingsChange";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { kindsUnknown, readinessOf, type Company, type Kinds, type Readiness } from "./companyTerms";

export type CompanyQuestion = "terms" | "fee" | "stop" | "back";

const TONES = {
  stopped: "quiet", unknown: "quiet", noFee: "warning", noKind: "warning", noMatch: "warning", stopsLater: "warning", ready: "good",
} as const satisfies Record<Readiness, string>;

type Facts = Readonly<{ company: Company; kinds: Kinds; currency: string }>;

/** One company: what it takes, and whether a quote can use it. Opening it shows its terms and what can be done. */
export function CompanyRow({ company, kinds, currency, onAsk }: Facts & Readonly<{ onAsk: (what: CompanyQuestion) => void }>) {
  const { t } = useLanguage();
  const months = useTermLabel();
  const readiness = readinessOf(company, kinds);
  const button = (what: CompanyQuestion, word: string) => (
    <button type="button" onClick={() => onAsk(what)} className={outlineButton}>
      {word}
    </button>
  );
  return (
    <SettingsRow
      name={company.name}
      note={interpolate(t("FinCoLine"), { rate: company.profitRate, months: months(company.maxTermMonths) })}
      status={{ tone: TONES[readiness], text: t(`FinCoStatus_${readiness}`) }}
    >
      {readiness !== "ready" && (
        <p className="text-muted-foreground">{t(readiness === "unknown" && !kinds ? kindsUnknown(kinds) : `FinCoWhy_${readiness}`)}</p>
      )}
      <CompanyFacts company={company} kinds={kinds} currency={currency} />
      <RowActions>
        {readiness === "noFee" && button("fee", t("FinCoFillFee"))}
        {button("terms", t("FinCoTerms"))}
        {company.isActive ? button("stop", t("FinCoStop")) : button("back", t("FinCoBringBack"))}
      </RowActions>
    </SettingsRow>
  );
}

/** A company's terms as they are saved. */
export function CompanyFacts({ company, kinds, currency }: Facts) {
  const { t, locale } = useLanguage();
  const months = useTermLabel();
  /** Unset is said as unset: it is neither 0 nor 100. */
  const known = (value: number | undefined, words: (value: number) => string) => (value === undefined ? t("FinCoNotSet") : words(value));
  const money = (amount: number) => formatMoneyDisplay(amount, currency, locale);
  const percent = (value: number) => `${value}%`;

  function whoSaid() {
    if (!company.acceptedStatuses?.length) return t(company.isActive ? "FinCoWhoEveryone" : "FinCoWhoNobodySaid");
    if (!kinds) return t(kindsUnknown(kinds));
    const names = kinds.filter((kind) => company.acceptedStatuses?.includes(kind.id)).map((kind) => inText(kind.name));
    return names.length ? new Intl.ListFormat(locale, { type: "conjunction" }).format(names) : t("FinCoWhoNoneLeft");
  }
  const offsets = company.customerFirstPaymentOffsetsUnfinancedShare;
  const facts: [string, ReactNode][] = [
    [t("FinCoFactGrace"), months(company.gracePeriodMonths)],
    [t("FinCoFactFee"), known(company.adminFees, money)],
    [t("FinCoFactShare"), known(company.defaultLtvPercent, percent)],
    [t("FinCoFactMost"), known(company.maxFinancingLTV, percent)],
    [t("FinCoFactOffsets"), offsets === undefined ? t("FinCoNotAnswered") : t(offsets ? "FinCoYes" : "FinCoNo")],
    [t("FinCoFactInsurance"), known(company.insuranceRate, percent)],
    [t("FinCoFactCommission"), known(company.commission, money)],
    [t("FinCoFactWho"), whoSaid()],
  ];
  return (
    <dl className="grid gap-x-8 gap-y-2 @min-[560px]:grid-cols-2">
      {facts.map(([term, value]) => (
        <div key={term} className="flex min-w-0 flex-wrap justify-between gap-x-4 border-b border-dashed pb-2 [overflow-wrap:anywhere]">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="font-bold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
