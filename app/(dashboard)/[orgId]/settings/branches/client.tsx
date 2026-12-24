"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { Branches } from "@/components/settings/branches/Branches";

export function BranchesClient() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("SetBranchesTitle")} failed={t("SetBranchesFailed")}>
      {activeOrgId && <Branches orgId={activeOrgId} />}
    </SettingsFrame>
  );
}
