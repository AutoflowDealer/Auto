"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OrgAiSwitch } from "@/components/admin/ai/OrgAiSwitch";

/**
 * Per-dealership AI drafts switch for the admin organization page. Same
 * flip-save-revert pattern as the platform switch; the dealership gets drafts
 * only when the platform switch is on and a provider key is saved as well.
 */
export function OrgAiDraftsSwitch({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const settings = useQuery(api.aiAdmin.getOrgAiSettings, { orgId });
  const setOrgAiDraftsEnabled = useMutation(api.aiAdmin.setOrgAiDraftsEnabled);

  return (
    <OrgAiSwitch
      stored={settings?.draftsEnabled}
      save={(enabled) => setOrgAiDraftsEnabled({ orgId, enabled })}
      link="/admin/ai"
      text={{
        label: "AiAdminOrgSwitchLabel",
        hint: "AiAdminOrgSwitchHint",
        link: "AiAdminOrgSwitchManage",
        turnedOn: "AiAdminOrgSwitchTurnedOn",
        turnedOff: "AiAdminOrgSwitchTurnedOff",
      }}
    />
  );
}
