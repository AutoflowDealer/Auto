"use client";

import { PERMISSIONS } from "@/convex/utils/permissions";
import { usePermissions } from "@/hooks/use-permissions";

/**
 * What the server lets this person do with test drives. A refused Convex query throws
 * while React renders, so a list is only read by someone the server would answer.
 * Everything is false until the permissions are known.
 */
export function useTestDriveAccess() {
  const { hasPermission, isLoading } = usePermissions();
  const can = (permission: string) => !isLoading && hasPermission(permission);
  const canManageDrives = can(PERMISSIONS.MANAGE_TEST_DRIVES);
  const canReadCustomers = can(PERMISSIONS.VIEW_CUSTOMERS);
  const canReadStaff = can(PERMISSIONS.VIEW_USERS);
  return {
    isLoading,
    canReadCustomers,
    canReadStaff,
    /** A new drive has to be given a customer and a salesperson from those lists. */
    canLog: canManageDrives && canReadCustomers && canReadStaff,
    /** Completing reuses what the drive already holds, so it needs neither list. */
    canComplete: canManageDrives,
  };
}
