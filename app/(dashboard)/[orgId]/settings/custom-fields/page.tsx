"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { Fields } from "@/components/settings/fields/Fields";

export default function CustomFieldsPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("SetFieldsTitle")} failed={t("SetFieldsFailed")}>
      {activeOrgId && <Fields orgId={activeOrgId} />}
    </SettingsFrame>
  );
}
