"use client";
import { useState } from "react";
import Link from "next/link";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { parseMajorToMinor } from "@/lib/financeFeeTemplateForm";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Choices, ClashNote, Question, SaveRow } from "./ReplyFields";
import { USUAL_PERCENT, type SmartField } from "./socialFacts";
import { canWorkOut, type Company, type Example, type Terms } from "./useExamples";
import type { SmartGroup } from "./useReplies";

const TEXTS = ["ar.financingCalculated", "en.financingCalculated", "ar.financingGeneric", "en.financingGeneric"] as const satisfies readonly SmartField[];
/** What only a figure needs. */
const FIGURE_TERMS = ["percent", "companyId"] as const satisfies readonly SmartField[];

const isFigure = (draft: SmartGroup["draft"]) => draft.value("mode") === "calculated";

/** What this row shows, saves and calls "not saved": the terms of a figure only while a figure is chosen. */
export const instalmentFields = (draft: SmartGroup["draft"]): readonly SmartField[] =>
  isFigure(draft) ? ["mode", ...FIGURE_TERMS, ...TEXTS] : ["mode", ...TEXTS];

const PERCENT_PLACES = 3;
/**
 * The first payment as it would be saved, or null when what was typed is not a share the server takes.
 * One nobody touched is the stored number itself: it may have more places than can be typed here.
 */
export function firstPayment({ draft, stored }: Pick<SmartGroup, "draft" | "stored">): number | null {
  if (!draft.isChanged("percent")) return stored.percent ?? USUAL_PERCENT;
  const read = parseMajorToMinor(draft.value("percent"), PERCENT_PLACES);
  const percent = read.ok ? read.minor / 10 ** PERCENT_PLACES : 100;
  return percent < 100 ? percent : null;
}

export type Companies = Readonly<{ data: readonly Company[] | undefined; failed: boolean }>;

/** The company whose terms are used. The chosen one stays in view when it is not used any more, or gone. */
function CompanyChoice({ orgId, companies, draft, missing }: Readonly<{
  orgId: string;
  companies: Companies;
  draft: SmartGroup["draft"];
  missing: boolean;
}>) {
  const { t } = useLanguage();
  if (companies.failed) return <p role="alert" className="font-bold text-(--show-accent-text)">{t("SetSocMoneyCompanyFailed")}</p>;
  if (!companies.data) return <p role="status" className="text-muted-foreground">{t("SetSocMoneyCompanyLoading")}</p>;

  const all = companies.data;
  const nameOf = (id: string) => {
    const company = all.find((one) => one._id === id);
    if (!company) return t("SetSocMoneyCompanyGone");
    return company.isActive ? company.name : interpolate(t("SetSocMoneyCompanyOff"), { name: inText(company.name) });
  };
  const chosen = draft.value("companyId");
  const used = all.filter((one) => one.isActive);
  const isUsed = used.some((one) => one._id === chosen);
  return (
    <div className="min-w-0">
      {(used.length > 0 || chosen) && (
        <SelectField
          label={t("SetSocMoneyCompany")}
          value={chosen}
          onChange={(id) => draft.set("companyId", id)}
          options={[
            ...(chosen ? [] : [["", t("SetSocMoneyCompanyChoose")] as const]),
            ...(chosen && !isUsed ? [[chosen, nameOf(chosen)] as const] : []),
            ...used.map((one) => [one._id, one.name] as const),
          ]}
          error={missing && !isUsed ? t("SetSocMoneyCompanyNeed") : undefined}
        />
      )}
      {used.length === 0 && (
        <div className="space-y-2.5">
          <p>{t("SetSocMoneyCompanyNone")}</p>
          <Link href={`/${orgId}/settings/finance`} className={cn(outlineButton, "w-fit")}>
            {t("SetSocMoneyCompanies")}
          </Link>
        </div>
      )}
      <ClashNote draft={draft} field="companyId" says={draft.stored.companyId && nameOf(draft.stored.companyId)} />
    </div>
  );
}

/** The answer to "how much a month?": a general one, or a figure on the chosen terms. */
export function InstalmentRow({ orgId, smart, companies, example }: Readonly<{
  orgId: string;
  smart: SmartGroup;
  companies: Companies;
  example: Example;
}>) {
  const { t } = useLanguage();
  const { draft, stored } = smart;
  const [checked, setChecked] = useState(false);
  const figure = isFigure(draft);
  const mode = figure ? "calculated" : "generic";
  const percent = firstPayment(smart);
  const company = companies.data?.find((one) => one._id === draft.value("companyId") && one.isActive);
  const terms: Terms = { percent, company: company ?? null };
  const fields = instalmentFields(draft);
  const termsChanged = draft.changed(figure ? ["mode", ...FIGURE_TERMS] : ["mode"]).length > 0;
  const incomplete = figure && termsChanged && (percent === null || !company);
  /** Typed, then hidden by the general reply: neither sent nor forgotten by a save. */
  const kept = !figure && draft.changed(FIGURE_TERMS).length > 0;

  async function save() {
    setChecked(true);
    if (incomplete) return;
    if (!termsChanged) await smart.save(fields);
    else if (figure) await smart.save(fields, { mode, percent: percent ?? undefined, companyId: company?._id });
    // The stored terms stay for the day the figure is wanted again.
    else await smart.save(fields, { mode, percent: stored.percent, companyId: stored.companyId });
    setChecked(false);
  }

  return (
    <>
      <Choices locked={draft.locked}>
        <div>
          <ChoiceField
            label={t("SetSocMoneyMode")}
            value={mode}
            onChange={(next) => draft.set("mode", next)}
            options={[
              ["generic", t("SetSocMoney_generic")],
              ["calculated", t("SetSocMoney_calculated")],
            ]}
          />
          <ClashNote draft={draft} field="mode" says={t(`SetSocMoney_${draft.stored.mode}`)} />
        </div>
        {kept && (
          <div className="rounded-[14px] bg-(--show-panel) px-4 py-3">
            <p>{t("SetSocMoneyKept")}</p>
            <button type="button" onClick={() => draft.forget(FIGURE_TERMS)} className={cn(outlineButton, "mt-2")}>
              {t("SetSocMoneyKeptDrop")}
            </button>
          </div>
        )}
        {figure && (
          <div className="grid items-start gap-4 @min-[640px]:grid-cols-2">
            <div className="min-w-0">
              <TextField
                label={t("SetSocMoneyPercent")}
                value={draft.value("percent")}
                onChange={(next) => draft.set("percent", next)}
                error={checked && percent === null ? t("SetSocMoneyPercentBad") : undefined}
              />
              <ClashNote draft={draft} field="percent" says={draft.stored.percent} />
            </div>
            <CompanyChoice orgId={orgId} companies={companies} draft={draft} missing={checked} />
            {companies.data && draft.value("companyId") && percent !== null && !canWorkOut(terms) && (
              <p className="font-bold text-(--show-accent-text) @min-[640px]:col-span-full">{t("SetSocMoneyNoFigure")}</p>
            )}
            {/* As it is stored: saving this row does not save where replies show. */}
            {stored.visibility === "public" && (
              <p className="text-muted-foreground @min-[640px]:col-span-full">{t("SetSocMoneyPublic")}</p>
            )}
          </div>
        )}
      </Choices>
      <Question reply="financingCalculated" draft={draft} example={example} />
      <Question reply="financingGeneric" draft={draft} example={example} />
      <SaveRow name={t("SetSocRowMoney")} draft={draft} fields={fields} onSave={() => void save()} />
    </>
  );
}
