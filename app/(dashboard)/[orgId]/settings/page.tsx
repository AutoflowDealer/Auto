"use client";

import { useQuery } from "convex/react";
import { useOrg } from "@/components/providers/OrgProvider";
import { SettingsDoors } from "@/components/settings/SettingsDoors";
import { api } from "@/convex/_generated/api";
import { visibleSettingsDoors } from "@/lib/navigation";

export default function SettingsPage() {
  const { activeOrgId } = useOrg();
  // The same subscription the side bar and the layout's guard already hold.
  const membership = useQuery(api.memberships.getMyMembership, activeOrgId ? { orgId: activeOrgId } : "skip");
  if (!activeOrgId || !membership) return null;
  return (
    <SettingsDoors
      orgId={activeOrgId}
      doors={visibleSettingsDoors(membership.permissions ?? [], membership.isSystemOwnerRole === true)}
    />
  );
}
