"use client";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { useOrg } from "@/components/providers/OrgProvider";
import { SupplierVehicleTarget } from "@/components/suppliers/management/SupplierVehicleTarget";
import { VehicleLot } from "@/components/vehicles/list/VehicleLot";

export default function VehiclesPage() {
  const { activeOrgId } = useOrg();
  return (
    <RoleGuard permissions={["view:vehicles"]}>
      <SupplierVehicleTarget orgId={activeOrgId}>
        <VehicleLot />
      </SupplierVehicleTarget>
    </RoleGuard>
  );
}
