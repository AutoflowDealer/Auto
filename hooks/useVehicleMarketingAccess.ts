"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { useOrg } from "@/components/providers/OrgProvider";
import { usePermissions } from "@/hooks/use-permissions";

export type VehicleDetailsGroup = "overview" | "sales_activity" | "operations" | "financials" | "marketing";

// Who is offered each vehicle details tab, in tab order. Mirrors the dialog's tab bar.
const TAB_PERMISSIONS: Array<[VehicleDetailsGroup, string[]]> = [
  ["overview", [PERMISSIONS.VIEW_VEHICLE_INFO]],
  ["sales_activity", [PERMISSIONS.VIEW_VEHICLE_LEADS, PERMISSIONS.VIEW_VEHICLE_TEST_DRIVES]],
  ["operations", [PERMISSIONS.VIEW_VEHICLE_TASKS, PERMISSIONS.VIEW_VEHICLE_WORK_ORDERS]],
  ["financials", [PERMISSIONS.VIEW_VEHICLE_EXPENSES, PERMISSIONS.VIEW_VEHICLE_VALUATIONS]],
];

/**
 * The tab to show. Someone on Marketing who loses it (permission or plan) would otherwise
 * see no section and no current tab, so they are shown the first tab they still have.
 */
export function useShownDetailsGroup(chosen: VehicleDetailsGroup, canUseMarketing: boolean): VehicleDetailsGroup {
  const { hasPermission } = usePermissions();
  if (chosen !== "marketing" || canUseMarketing) return chosen;
  const first = TAB_PERMISSIONS.find(([, held]) => held.some((permission) => hasPermission(permission)));
  return first?.[0] ?? "overview";
}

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
