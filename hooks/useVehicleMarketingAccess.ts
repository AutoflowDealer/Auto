"use client";

import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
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
  const queries = useMemo(
    (): RequestForQueries =>
      dialogOpen && permitted && activeOrgId
        ? { plan: { query: api.subscriptions.getMySubscription, args: { orgId: activeOrgId } } }
        : {},
    [dialogOpen, permitted, activeOrgId],
  );
  // This read only decides whether a tab is offered. `useQueries` hands a refusal back as a
  // value, where `useQuery` would throw it and take the page down.
  const plan: FunctionReturnType<typeof api.subscriptions.getMySubscription> | Error | undefined =
    useQueries(queries).plan;
  return permitted && !(plan instanceof Error) && plan?.planDetails?.gates?.socialInbox === true;
}
