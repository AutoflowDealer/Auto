"use client";

import { PERMISSIONS } from "@/convex/utils/permissions";
import { usePermissions } from "@/hooks/use-permissions";

export type VehicleDetailsGroup = "overview" | "sales_activity" | "operations" | "financials" | "marketing";

type PermissionTab = Exclude<VehicleDetailsGroup, "marketing">;

// A role is offered a tab when it holds any of these. The order is the tab bar's order.
const TAB_PERMISSIONS: Record<PermissionTab, string[]> = {
  overview: [PERMISSIONS.VIEW_VEHICLE_INFO],
  sales_activity: [PERMISSIONS.VIEW_VEHICLE_LEADS, PERMISSIONS.VIEW_VEHICLE_TEST_DRIVES, PERMISSIONS.VIEW_VEHICLE_INFO],
  operations: [PERMISSIONS.VIEW_VEHICLE_TASKS, PERMISSIONS.VIEW_VEHICLE_WORK_ORDERS],
  financials: [PERMISSIONS.VIEW_VEHICLE_EXPENSES, PERMISSIONS.VIEW_VEHICLE_VALUATIONS, PERMISSIONS.VIEW_VEHICLE_INFO],
};

/**
 * Which vehicle details tabs to offer, and which one to show. Someone on Marketing who
 * loses it (permission or plan) would otherwise see no section and no current tab, so
 * they are shown the first tab they still have.
 */
export function useVehicleDetailsTabs(chosen: VehicleDetailsGroup, canUseMarketing: boolean) {
  const { hasPermission, isLoading } = usePermissions();
  const holds = (tab: PermissionTab) =>
    !isLoading && TAB_PERMISSIONS[tab].some((permission) => hasPermission(permission));
  const offered: Record<PermissionTab, boolean> = {
    overview: holds("overview"),
    sales_activity: holds("sales_activity"),
    operations: holds("operations"),
    financials: holds("financials"),
  };
  const lostMarketing = chosen === "marketing" && !canUseMarketing;
  const fallback = (Object.keys(TAB_PERMISSIONS) as PermissionTab[]).find((tab) => offered[tab]) ?? "overview";
  return { offered, activeGroup: lostMarketing ? fallback : chosen };
}
