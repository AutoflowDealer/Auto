"use client";
import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { RefreshCw } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getErrorMessage } from "@/lib/errors";
import { EditRoleDialog } from "./EditRoleDialog";
import { syncRolePermissionsMessage } from "./syncRolePermissionsMessage";
import type { Role } from "./teamFacts";
import { BackToTeam } from "./TeamParts";

/** The roles and what each one allows, for an owner. Moved here from a tab of the old Team page. */
export function RolesView({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const roles = useQuery(api.roles.list, { orgId });
  const syncRolePermissions = useMutation(api.memberships.syncRolePermissionsToTemplate);
  const [roleToEdit, setRoleToEdit] = useState<Role | null>(null);

  const busy = useRef(false);
  async function sync() {
    if (busy.current) return;
    busy.current = true;
    try {
      // A backend older than this page returns a bare count (the frontend
      // deploys first); the sync has already written, so never fail here.
      const result: Awaited<ReturnType<typeof syncRolePermissions>> | number = await syncRolePermissions({ orgId });
      toast.success(syncRolePermissionsMessage(result, (key) => t(key)));
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      busy.current = false;
    }
  }
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <BackToTeam orgId={orgId} />
          <h1 className="mt-2 text-xl font-bold">{t("RolesPermissions")}</h1>
        </div>
        <Button variant="outline" onClick={sync}>
          <RefreshCw className="me-2 h-4 w-4" /> {t("SyncRolePermissions")}
        </Button>
      </div>
      <div className="rounded-md border overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("Role")}</TableHead>
              <TableHead>{t("PermissionsCount")}</TableHead>
              <TableHead className="text-end">{t("Actions")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {!roles?.length ? (
              <TableRow>
                <TableCell colSpan={3} className="text-center py-8 text-muted-foreground">
                  {t(roles ? "NoRolesFound" : "LoadingRoles")}
                </TableCell>
              </TableRow>
            ) : (
              roles.map((role) => (
                <TableRow key={role._id}>
                  <TableCell className="font-medium">{t(role.name) || role.name}</TableCell>
                  <TableCell>
                    <Badge variant="outline">
                      {role.permissions.length} {t("Allowed")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-end">
                    <Button variant="outline" size="sm" onClick={() => setRoleToEdit(role)}>
                      {t("EditPermissions")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      {roleToEdit && <EditRoleDialog role={roleToEdit} open onOpenChange={(open) => !open && setRoleToEdit(null)} />}
    </div>
  );
}
