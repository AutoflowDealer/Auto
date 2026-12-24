"use client";

import { useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";

/**
 * Addresses that named one car on the list, from supplier pages and from notifications already sent, now lead to that
 * car's own page. It says "not found" by itself, so nothing is read here.
 */
export function SupplierVehicleTarget({ orgId }: Readonly<{ orgId: Id<"organizations"> | null }>) {
  const search = useSearchParams();
  const router = useRouter();
  const { hasPermission, isLoading } = usePermissions();
  const car = search.get("supplierVehicleId") || search.get("highlightId");
  const allowed = !isLoading && hasPermission("view:vehicles");
  useEffect(() => {
    if (orgId && car && allowed) router.replace(`/${orgId}/vehicles/${encodeURIComponent(car)}`);
  }, [orgId, car, allowed, router]);
  return null;
}
