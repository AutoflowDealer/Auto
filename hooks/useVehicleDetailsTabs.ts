"use client";

import { PERMISSIONS } from "@/convex/utils/permissions";
import { usePermissions } from "@/hooks/use-permissions";
import type { VehicleMarketingAccess } from "@/hooks/useVehicleMarketingAccess";

export type VehicleDetailsGroup = "overview" | "sales_activity" | "operations" | "financials" | "marketing";

type PermissionTab = Exclude<VehicleDetailsGroup, "marketing">;

// A role is offered a tab when it holds any of these.
const TAB_PERMISSIONS: Record<PermissionTab, string[]> = {
  overview: [PERMISSIONS.VIEW_VEHICLE_INFO],
  sales_activity: [PERMISSIONS.VIEW_VEHICLE_LEADS, PERMISSIONS.VIEW_VEHICLE_TEST_DRIVES, PERMISSIONS.VIEW_VEHICLE_INFO],
  operations: [PERMISSIONS.VIEW_VEHICLE_TASKS, PERMISSIONS.VIEW_VEHICLE_WORK_ORDERS],
  financials: [PERMISSIONS.VIEW_VEHICLE_EXPENSES, PERMISSIONS.VIEW_VEHICLE_VALUATIONS, PERMISSIONS.VIEW_VEHICLE_INFO],
};

/**
 * Which vehicle details tabs to offer, and which one to show. The chosen tab is kept until
 * it is known to be refused (a permission or the plan was lost); then the first offered one
 * is chosen instead, so a later "not known yet" cannot bring the old tab back.
 *
 * Overview is never left: the dialog lands on it, offered or not, and it holds the
 * held-deposit actions, which need `approve:requests` and not `view:vehicle_info`.
 */
export function useVehicleDetailsTabs(
  chosen: VehicleDetailsGroup,
  marketing: VehicleMarketingAccess,
  choose: (tab: VehicleDetailsGroup) => void,
) {
  const { hasPermission, isLoading } = usePermissions();
  const holds = (tab: PermissionTab) =>
    !isLoading && TAB_PERMISSIONS[tab].some((permission) => hasPermission(permission));
  // In the tab bar's order.
  const offered: Record<VehicleDetailsGroup, boolean> = {
    overview: holds("overview"),
    sales_activity: holds("sales_activity"),
    operations: holds("operations"),
    financials: holds("financials"),
    // Its button stays for whoever is on it while the answer is not known.
    marketing: marketing === "allowed" || (marketing === "unknown" && chosen === "marketing"),
  };
  const first = (Object.keys(offered) as VehicleDetailsGroup[]).find((tab) => offered[tab]) ?? "overview";
  const refused = chosen === "marketing" ? marketing === "refused" : !isLoading && !offered[chosen];
  const activeGroup = refused && chosen !== "overview" ? first : chosen;
  // React's "adjust state while rendering": the next pass sees the new choice.
  if (activeGroup !== chosen) choose(activeGroup);
  return { offered, activeGroup };
}
