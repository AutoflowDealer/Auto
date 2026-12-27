import { useState, useEffect } from "react";
import { useMutation } from "convex/react";
import type { Doc } from "@/convex/_generated/dataModel";
import { isSystemOwnerRole, isUnqualifiedOwnerNamed } from "@/convex/utils/permissions";
import { api } from "@/convex/_generated/api";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { mainButton, outlineButton, pageColours } from "@/components/page-kit/styles";
import { RolePermissionsEditor } from "@/components/team/RolePermissionsEditor";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import { ScrollArea } from "@/components/ui/scroll-area";
import { getLocalizedErrorMessage } from "@/lib/errors";

export function EditRoleDialog({
  role,
  open,
  onOpenChange,
}: {
  role: Pick<Doc<"roles">, "_id" | "name" | "permissions" | "isSystemOwnerRole" | "isDeleted">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { activeOrgId } = useOrg();
  const { t, isRtl } = useLanguage();
  
  const updateRole = useMutation(api.roles.update);

  const [name, setName] = useState("");
  // The field shows the translated label; only a real edit renames the role.
  // The stored name is what template sync and the SCRUM-413 transition key on.
  const [initialName, setInitialName] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (role?.name && Array.isArray(role.permissions)) {
      const shownName = t(role.name) || role.name;
      setName(shownName);
      setInitialName(shownName);
      setPermissions(role.permissions || []);
    }
  }, [role]);

  if (!role?.name || !Array.isArray(role.permissions) || role.isDeleted) return null;

  const isOwnerRole = isSystemOwnerRole(role);
  const ownerNameLocked = isUnqualifiedOwnerNamed(role);
  const permissionsLocked = isOwnerRole || ownerNameLocked;
  const cannotSave = isSubmitting || isOwnerRole || (ownerNameLocked && name === initialName);
  const permissionsChanged = permissions.length !== role.permissions.length ||
    permissions.some((p, index) => role.permissions[index] !== p);

  const handleSave = async () => {
    if (!activeOrgId || !role || cannotSave) return;

    setIsSubmitting(true);
    try {
      await updateRole({
        orgId: activeOrgId,
        roleId: role._id,
        name: name === initialName ? undefined : name,
        expectedRole: { name: role.name, permissions: role.permissions },
        ...(!permissionsLocked && permissionsChanged ? { permissions } : {}),
      });
      toast.success(t("RoleUpdated" as any));
      onOpenChange(false);
    } catch (error) {
      toast.error(getLocalizedErrorMessage(error, t as (key: string) => string));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t("Close")}
        aria-describedby={undefined}
        dir={isRtl ? "rtl" : "ltr"}
        className={`${pageColours} flex h-[85dvh] max-w-2xl flex-col gap-0 overflow-hidden rounded-[18px] bg-(--show-page) p-0 sm:rounded-[22px]`}
      >
        <DialogHeader className="px-6 py-4 border-b">
          <DialogTitle>{t("EditRole" as any)} - {t(role.name) || role?.name}</DialogTitle>
        </DialogHeader>
        
        <ScrollArea className="flex-1 px-6 py-4">
          <div className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="role-name">{t("RoleName" as any)}</Label>
              <Input
                id="role-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={isOwnerRole}
              />
              {isOwnerRole && (
                <p className="text-xs text-muted-foreground">{t("OwnerRoleCannotBeRenamed" as any)}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label>{t("Permissions" as any)}</Label>
              {isOwnerRole && (
                <p className="text-xs text-muted-foreground">{t("OwnerRolePermissionsLocked" as any)}</p>
              )}
              {ownerNameLocked && (
                <p className="text-xs text-muted-foreground">{t("ServerError_OWNER_NAMED_ROLE_LOCKED")}</p>
              )}
              <RolePermissionsEditor
                selectedPermissions={permissions}
                onChange={setPermissions}
                isOwnerRole={isOwnerRole}
                disabled={permissionsLocked}
              />
            </div>
          </div>
        </ScrollArea>

        <DialogFooter className="gap-2 border-t bg-muted/50 px-6 py-4 sm:space-x-0">
          <button type="button" className={`${outlineButton} disabled:opacity-50`} onClick={() => onOpenChange(false)} disabled={isSubmitting}>
            {t("Cancel" as any)}
          </button>
          <button type="button" className={`${mainButton} disabled:opacity-50`} onClick={handleSave} disabled={cannotSave}>
            {isSubmitting ? t("Saving" as any) : t("Save" as any)}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
