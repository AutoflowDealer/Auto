"use client";

import { PERMISSIONS } from "@/convex/utils/permissions";
import { usePermissions } from "@/hooks/use-permissions";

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
 * Which vehicle details tabs to offer, and which one to show. A chosen tab that is not
 * offered (a permission or the plan was lost) would leave no current tab, so the first
 * offered one is shown instead. While permissions load, the chosen tab is kept.
 */
export function useVehicleDetailsTabs(chosen: VehicleDetailsGroup, canUseMarketing: boolean) {
  const { hasPermission, isLoading } = usePermissions();
  const holds = (tab: PermissionTab) =>
    !isLoading && TAB_PERMISSIONS[tab].some((permission) => hasPermission(permission));
  // In the tab bar's order.
  const offered: Record<VehicleDetailsGroup, boolean> = {
    overview: holds("overview"),
    sales_activity: holds("sales_activity"),
    operations: holds("operations"),
    financials: holds("financials"),
    marketing: canUseMarketing,
  };
  const first = (Object.keys(offered) as VehicleDetailsGroup[]).find((tab) => offered[tab]) ?? "overview";
  return { offered, activeGroup: isLoading || offered[chosen] ? chosen : first };
}
