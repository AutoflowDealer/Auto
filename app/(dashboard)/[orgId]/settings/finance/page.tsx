"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { FinanceCompanies } from "@/components/settings/finance/FinanceCompanies";
import { SettingsFrame } from "@/components/settings/SettingsFrame";

export default function FinanceCompaniesPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame wide title={t("FinCoTitle")} failed={t("FinCoFailed")}>
      {activeOrgId && <FinanceCompanies orgId={activeOrgId} />}
    </SettingsFrame>
  );
}
