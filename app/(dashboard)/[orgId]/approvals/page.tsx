"use client";
import { ApprovalsView } from "@/components/approvals/ApprovalsView";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { usePermissions } from "@/hooks/use-permissions";

export default function ApprovalsPage() {
  return (
    <RoleGuard anyPermissions={[PERMISSIONS.APPROVE_REQUESTS, PERMISSIONS.CONFIRM_FINANCE_DISBURSEMENT]}>
      <ApprovalsContent />
    </RoleGuard>
  );
}

/** Which requests a person sees is the server's answer; chosen here are the links, one line of text, and whether a sent request stays in view. */
function ApprovalsContent() {
  const { activeOrgId } = useOrg();
  const { hasPermission, membership } = usePermissions();
  const { t } = useLanguage();
  if (!activeOrgId) return <output>{t("Loading")}</output>;
  const decidesMore = [
    PERMISSIONS.APPROVE_REQUESTS,
    PERMISSIONS.EDIT_VEHICLES,
    PERMISSIONS.MANAGE_FINANCE,
    PERMISSIONS.MANAGE_PAYROLL,
  ].some((permission) => hasPermission(permission));
  return (
    <ApprovalsView
      key={`${activeOrgId}:${membership?._id}`}
      orgId={activeOrgId}
      can={{
        deals: hasPermission(PERMISSIONS.VIEW_SALES),
        cars: hasPermission(PERMISSIONS.VIEW_VEHICLES),
        customers: hasPermission(PERMISSIONS.VIEW_CUSTOMERS),
        money: hasPermission(PERMISSIONS.VIEW_FINANCE),
        payroll: hasPermission(PERMISSIONS.VIEW_PAYROLL),
        requests: hasPermission(PERMISSIONS.APPROVE_REQUESTS),
        deposits: hasPermission(PERMISSIONS.CONFIRM_FINANCE_DISBURSEMENT),
        carChanges: hasPermission(PERMISSIONS.EDIT_VEHICLES),
      }}
      moneyOnly={!decidesMore}
    />
  );
}
