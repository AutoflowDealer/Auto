"use client";
import { useQuery } from "convex/react";
import { useId } from "react";
import { Toggle } from "@/components/notifications/Toggle";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { EditText, Hint } from "@/components/settings/EditParts";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField, SelectField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { WEBSITE_TEMPLATE_OPTIONS } from "@/lib/website/websiteTemplates";
import { PartFrame } from "./PartFrame";
import { designKey, FIRST_COLOURS, isBloom, isKinetic, showsBadge, type Part } from "./siteFacts";
import type { SiteEdits } from "./useSite";

export function LookPart({ orgId, site, onGo }: Readonly<{
  orgId: Id<"organizations">;
  site: SiteEdits;
  onGo: (part: Part | null) => void;
}>) {
  const { t } = useLanguage();
  const { values, changed, change } = site.look;
  const { settings } = site.site;
  const { defaultLanguage, supportedLanguages } = values.languages;
  const both = supportedLanguages.length > 1;
  const designs = WEBSITE_TEMPLATE_OPTIONS.filter(({ id }) => !isBloom(id) || site.site.canUseBloom === true);
  const available = designs.some(({ id }) => id === values.templateId);
  const options = designs.map(({ id }) => [id, t(designKey(id))] as const);
  return (
    <PartFrame site={site} part="look" note={t("SiteWaits")} onGo={onGo}>
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField
          wide
          label={t("SiteDesign")}
          value={available ? values.templateId : ""}
          onChange={(templateId) => change("templateId", templateId)}
          options={available ? options : [["", t("SiteChooseAnother")], ...options]}
        />
        <div className="space-y-2 sm:col-span-full">
          <ChoiceField
            label={t("SiteFirstLanguage")}
            value={defaultLanguage}
            onChange={(first) => change("languages", { defaultLanguage: first, supportedLanguages: both ? supportedLanguages : [first] })}
            options={[["ar", t("SiteArabic")], ["en", t("SiteEnglish")]]}
          />
          <Toggle
            label={t("SiteBothLanguages")}
            on={both}
            onChange={(on) => change("languages", { defaultLanguage, supportedLanguages: on ? ["en", "ar"] : [defaultLanguage] })}
          />
        </div>
        <ColourField
          label={t("SiteColour")}
          value={values.primaryColor ?? FIRST_COLOURS.primaryColor}
          onChange={(colour) => change("primaryColor", colour)}
        />
        <ColourField
          label={t("SiteSecondColour")}
          value={values.secondaryColor ?? FIRST_COLOURS.secondaryColor}
          onChange={(colour) => change("secondaryColor", colour)}
        />
        {(isKinetic(values.templateId) || isBloom(values.templateId)) && <Hint className="-mt-2 sm:col-span-full">{t("SiteColoursUnused")}</Hint>}
        <EditText
          label={t("SiteHeadline")}
          value={values.heroTitle}
          unset={settings.heroTitle === undefined}
          onChange={(text) => change("heroTitle", text)}
          error={site.empty.heroTitle ? t("SiteHeadlineEmpty") : undefined}
        />
        <EditText
          optional
          label={t("SiteUnderline")}
          value={values.heroSubtitle}
          unset={settings.heroSubtitle === undefined}
          onChange={(text) => change("heroSubtitle", text)}
        />
        {(showsBadge(values.templateId) || changed.heroBadgeText !== undefined) && (
          <EditText
            label={t("SiteBadge")}
            optional={settings.heroBadgeText === undefined}
            value={values.heroBadgeText}
            unset={settings.heroBadgeText === undefined}
            onChange={(text) => change("heroBadgeText", text)}
            error={site.empty.heroBadgeText ? t("SiteBadgeEmpty") : undefined}
          />
        )}
        <div className="sm:col-span-full">
          <LoadBoundary failed={t("SiteFinanceFailed")}>
            <FinanceField orgId={orgId} site={site} />
          </LoadBoundary>
        </div>
      </div>
    </PartFrame>
  );
}

function ColourField({ label, value, onChange }: Readonly<{ label: string; value: string; onChange: (value: string) => void }>) {
  const id = useId();
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 rounded-xl border border-input px-3.5 py-1.5">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      <input
        id={id}
        type="color"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-11 w-16 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      />
    </div>
  );
}

/** The company whose terms the instalment figures use. One that is switched off is refused by the server. */
function FinanceField({ orgId, site }: Readonly<{ orgId: Id<"organizations">; site: SiteEdits }>) {
  const { t } = useLanguage();
  const companies = useQuery(api.finance.listCompanies, { orgId });
  if (companies === undefined) return <div aria-hidden className={cn(skeletonBar, "h-11 w-full")} />;
  const { values, changed, change } = site.look;
  const stored = site.site.settings.activeFinanceCompanyId;
  const choices = companies
    .filter(({ _id, isActive }) => isActive || _id === stored)
    .map(({ _id, name, isActive }) => [_id, isActive ? name : interpolate(t("SiteFinanceStopped"), { name: inText(name) })] as const);
  const gone = stored !== undefined && !companies.some(({ _id }) => _id === stored);
  const options: (readonly [string, string])[] = [
    ["", t("SiteFinanceNone")],
    ...choices,
    ...(gone ? [[stored, t("SiteFinanceGone")] as const] : []),
  ];
  return (
    <>
      <SelectField
        label={t("SiteFinance")}
        value={values.activeFinanceCompanyId ?? ""}
        onChange={(id) => change("activeFinanceCompanyId", companies.find((company) => company._id === id)?._id ?? (gone && id === stored ? stored : null))}
        options={options}
      />
      <Hint className="mt-1">{t("SiteFinanceNote")}</Hint>
      {site.standing.live && stored !== undefined && changed.activeFinanceCompanyId !== undefined && (
        <p className="mt-2 font-bold text-(--show-amber-text)">{t("SiteFinanceLive")}</p>
      )}
    </>
  );
}
