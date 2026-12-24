"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OrgAiSwitch } from "@/components/admin/ai/OrgAiSwitch";

/** The dealership's lead agent shadow switch: replies are recorded for rating and nothing is sent. */
export function OrgLeadAgentShadowSwitch({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const settings = useQuery(api.aiAdmin.getOrgAiSettings, { orgId });
  const setOrgLeadAgentShadow = useMutation(api.aiAdmin.setOrgLeadAgentShadow);

  return (
    <OrgAiSwitch
      stored={settings?.leadAgentShadowEnabled}
      save={(enabled) => setOrgLeadAgentShadow({ orgId, enabled })}
      link={`/admin/organizations/${orgId}/lead-agent`}
      text={{
        label: "AiAdminShadowSwitchLabel",
        hint: "AiAdminShadowSwitchHint",
        link: "AiAdminShadowSwitchReview",
        turnedOn: "AiAdminShadowSwitchTurnedOn",
        turnedOff: "AiAdminShadowSwitchTurnedOff",
      }}
    />
  );
}
