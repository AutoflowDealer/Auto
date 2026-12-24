"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { DealershipDetails } from "@/components/settings/details/DealershipDetails";
import { SettingsFrame } from "@/components/settings/SettingsFrame";

export default function GeneralSettingsPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("SetDetTitle")} failed={t("SetDetFailed")}>
      {activeOrgId && <DealershipDetails key={activeOrgId} orgId={activeOrgId} />}
    </SettingsFrame>
  );
}
