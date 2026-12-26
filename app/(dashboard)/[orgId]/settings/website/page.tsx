"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { SiteBones, SiteView } from "@/components/settings/website/SiteView";

export default function WebsiteSettingsPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("DoorWebsite")} failed={t("SiteFailed")}>
      {activeOrgId ? <SiteView key={activeOrgId} orgId={activeOrgId} /> : <SiteBones />}
    </SettingsFrame>
  );
}
