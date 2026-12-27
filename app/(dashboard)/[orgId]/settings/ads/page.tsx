"use client";

import { useOrg } from "@/components/providers/OrgProvider";
import { AdsSettings } from "@/components/settings/ads/AdsSettings";

export default function AdsSettingsPage() {
  const { activeOrgId } = useOrg();
  // Keyed: another dealership starts from the beginning, and never with a token typed for the one before.
  return activeOrgId && <AdsSettings key={activeOrgId} orgId={activeOrgId} />;
}
