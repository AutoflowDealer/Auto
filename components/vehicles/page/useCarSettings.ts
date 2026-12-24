import { useQuery } from "convex/react";
import { useOrg } from "@/components/providers/OrgProvider";
import { api } from "@/convex/_generated/api";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS as P } from "@/lib/permissions";

/**
 * The dealership's settings, asked for only by someone who may see them. Undefined until the answer is in, and null for
 * someone who may not see them, or when none are saved.
 */
export function useCarSettings() {
  const { activeOrgId } = useOrg();
  const { membership, hasPermission } = usePermissions();
  const may = hasPermission(P.VIEW_SETTINGS);
  const settings = useQuery(api.orgSettings.get, activeOrgId && may ? { orgId: activeOrgId } : "skip");
  if (!membership) return undefined;
  return may ? settings : null;
}
