"use client";

import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { useOrg } from "@/components/providers/OrgProvider";
import { usePermissions } from "@/hooks/use-permissions";

export type VehicleMarketingAccess = "allowed" | "refused" | "unknown";

/**
 * Whether the vehicle Marketing section may be mounted. Its reads are refused without
 * `view:settings` (the connection status), `view:vehicle_info` (the post history) or the
 * plan's Social Inbox, and a refused Convex query throws while React renders.
 * "unknown" while the dialog is closed or the permissions or the plan are unanswered:
 * that is not a refusal, so nothing may be taken away from the person on it.
 */
export function useVehicleMarketingAccess(dialogOpen: boolean): VehicleMarketingAccess {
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
  if (!dialogOpen) return "unknown";
  if (!isLoading && !permitted) return "refused";
  if (plan instanceof Error) return "refused";
  if (plan === undefined) return "unknown";
  return plan.planDetails?.gates?.socialInbox === true ? "allowed" : "refused";
}
