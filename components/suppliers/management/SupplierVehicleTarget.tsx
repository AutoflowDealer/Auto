"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LotBones } from "@/components/vehicles/list/LotBones";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";

/**
 * Addresses that named one car on the list, from supplier pages and from notifications already sent, now lead to that
 * car's own page. It says "not found" by itself, so nothing is read here, and the list (`children`) is not started for
 * someone who is only passing through.
 */
export function SupplierVehicleTarget({ orgId, children }: Readonly<{ orgId: Id<"organizations"> | null; children?: ReactNode }>) {
  const search = useSearchParams();
  const router = useRouter();
  const { hasPermission, isLoading } = usePermissions();
  const car = search.get("supplierVehicleId") || search.get("highlightId");
  const allowed = !isLoading && hasPermission("view:vehicles");
  useEffect(() => {
    if (orgId && car && allowed) router.replace(`/${orgId}/vehicles/${encodeURIComponent(car)}`);
  }, [orgId, car, allowed, router]);
  return car ? <LotBones /> : children;
}
