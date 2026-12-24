import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/convex/utils/permissions";

export function useSaleDealPermissions() {
  const { hasPermission, isLoading: permissionsLoading } = usePermissions();
  return {
    permissionsLoading,
    // Cash and financed deals settle suppliers through the same finance mutation.
    canSettleSupplier:
      !permissionsLoading && hasPermission(PERMISSIONS.MANAGE_FINANCE),
    canWriteSale:
      !permissionsLoading &&
      hasPermission(PERMISSIONS.CREATE_SALES) &&
      hasPermission(PERMISSIONS.EDIT_SALES),
    canReadSaleForm:
      !permissionsLoading &&
      hasPermission(PERMISSIONS.VIEW_CUSTOMERS) &&
      hasPermission(PERMISSIONS.VIEW_VEHICLES) &&
      hasPermission(PERMISSIONS.VIEW_USERS),
    // SCRUM-969: what `sales.update` demands to cancel a sale (the server still decides).
    canCancelCashDeal: !permissionsLoading && hasPermission(PERMISSIONS.EDIT_SALES) && hasPermission(PERMISSIONS.APPROVE_REQUESTS),
    canViewSales: hasPermission(PERMISSIONS.VIEW_SALES),
    canViewFinance: hasPermission(PERMISSIONS.VIEW_FINANCE),
  };
}
