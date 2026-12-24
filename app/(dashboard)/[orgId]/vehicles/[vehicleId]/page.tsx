"use client";
import { use } from "react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { VehiclePage } from "@/components/vehicles/page/VehiclePage";

export default function VehicleRoute({ params }: Readonly<{ params: Promise<{ vehicleId: string }> }>) {
  const { vehicleId } = use(params);
  return (
    <RoleGuard permissions={["view:vehicles"]}>
      <VehiclePage linkValue={vehicleId} />
    </RoleGuard>
  );
}
