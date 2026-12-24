"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { CommissionRule } from "@/components/settings/commission/CommissionRule";
import { SettingsFrame } from "@/components/settings/SettingsFrame";

export default function CommissionSettingsPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("SetComTitle")} failed={t("SetComFailed")}>
      {activeOrgId && <CommissionRule key={activeOrgId} orgId={activeOrgId} />}
    </SettingsFrame>
  );
}
