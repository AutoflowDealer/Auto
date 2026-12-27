"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { NetworkBones, NetworkView } from "@/components/settings/network/NetworkView";
import { SettingsFrame } from "@/components/settings/SettingsFrame";

export function MarketplaceSettingsClient() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("DoorMarketplace")} failed={t("NetworkFailed")}>
      {activeOrgId ? <NetworkView key={activeOrgId} orgId={activeOrgId} /> : <NetworkBones />}
    </SettingsFrame>
  );
}
