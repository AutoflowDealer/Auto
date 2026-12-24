"use client";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SelectField, TextField } from "@/components/tasks/TaskFields";
import type { Id } from "@/convex/_generated/dataModel";
import { useCurrency } from "@/hooks/useCurrency";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";
import type { Answer, Company, NumberTerm, TermsField, TermsForm } from "./companyTerms";
import { WhoField, type Kind } from "./WhoField";

/** Everything a finance company's terms ask. What may stay unanswered says so in its label. */
export function TermsFields({ orgId, form, opened, kinds, problemWith, onChange }: Readonly<{
  orgId: Id<"organizations">;
  form: TermsForm;
  /** The company as the form opened with it; left out for a new one. */
  opened?: Company;
  kinds: readonly Kind[] | undefined;
  problemWith: (field: TermsField) => string | undefined;
  onChange: (form: TermsForm) => void;
}>) {
  const { t, locale } = useLanguage();
  const { code } = useCurrency();
  const set = (part: Partial<TermsForm>) => onChange({ ...form, ...part });
  /** What each number field needs besides its value. */
  const number = (term: NumberTerm) => ({
    value: form[term],
    onChange: (text: string) => set({ [term]: text }),
    inputMode: "decimal" as const,
    error: problemWith(term),
  });
  const inMoney = (label: string) => interpolate(label, { currency: moneyDisplayLabel(code, locale) });
  /** A stored answer cannot be taken back, so "not answered yet" is offered only while it is true. */
  const yesNo = (stored: boolean | undefined): (readonly [Answer, string])[] => [
    ...(stored === undefined ? [["", t("FinCoNotAnswered")] as const] : []),
    ["yes", t("FinCoYes")],
    ["no", t("FinCoNo")],
  ];
  return (
    <>
      <TextField wide label={t("FinCoName")} value={form.name} onChange={(name) => set({ name })} error={problemWith("name")} />
      <TextField {...number("profitRate")} label={t("FinCoRate")} />
      <TextField {...number("maxTermMonths")} inputMode="numeric" label={t("FinCoTerm")} />
      <TextField {...number("gracePeriodMonths")} inputMode="numeric" label={t("FinCoGrace")} hint={t("FinCoGraceHint")} />
      <TextField {...number("adminFees")} optional label={inMoney(t("FinCoFee"))} hint={t("FinCoFeeHint")} />
      <TextField {...number("defaultLtvPercent")} optional label={t("FinCoShare")} hint={t("FinCoShareHint")} />
      <TextField {...number("maxFinancingLTV")} optional label={t("FinCoMost")} hint={t("FinCoMostHint")} />
      <SelectField
        wide
        optional
        label={t("FinCoOffsets")}
        value={form.offsets}
        onChange={(offsets) => set({ offsets: offsets as Answer })}
        options={yesNo(opened?.customerFirstPaymentOffsetsUnfinancedShare)}
        hint={t("FinCoOffsetsHint")}
      />
      <TextField {...number("insuranceRate")} optional label={t("FinCoInsurance")} />
      <TextField {...number("commission")} optional label={inMoney(t("FinCoCommission"))} />
      {!["", "0"].includes(form.commission.trim()) && (
        <SelectField
          wide
          optional
          label={t("FinCoOnCommission")}
          value={form.profitOnCommission}
          onChange={(answer) => set({ profitOnCommission: answer as Answer })}
          options={yesNo(opened?.includesCommissionInDebt)}
          hint={form.profitOnCommission === "" ? t("FinCoOnCommissionHint") : undefined}
        />
      )}
      <WhoField orgId={orgId} value={form} kinds={kinds} error={problemWith("who")} onChange={set} />
    </>
  );
}
