"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { useOrg } from "@/components/providers/OrgProvider";
import { usePermissions } from "@/hooks/use-permissions";

/**
 * Whether the vehicle Marketing section may be offered and mounted. Its reads are refused
 * without `view:settings` (the connection status), `view:vehicle_info` (the post history)
 * or the plan's Social Inbox, and a refused Convex query throws while React renders.
 * False until both the permissions and the plan are known.
 */
export function useVehicleMarketingAccess(dialogOpen: boolean): boolean {
  const { activeOrgId } = useOrg();
  const { hasPermission, isLoading } = usePermissions();
  const permitted =
    !isLoading &&
    hasPermission(PERMISSIONS.VIEW_SETTINGS) &&
    hasPermission(PERMISSIONS.VIEW_VEHICLE_INFO);
  const subscription = useQuery(
    api.subscriptions.getMySubscription,
    dialogOpen && permitted && activeOrgId ? { orgId: activeOrgId } : "skip",
  );
  return permitted && subscription?.planDetails?.gates?.socialInbox === true;
}
