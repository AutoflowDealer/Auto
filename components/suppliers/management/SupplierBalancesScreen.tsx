"use client";

import type { Id } from "@/convex/_generated/dataModel";
import { SupplierListScreen } from "./SupplierListScreen";

/** The address that notices about due amounts link to: the suppliers' page, on those the dealership owes. */
export function SupplierBalancesScreen({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  return <SupplierListScreen orgId={orgId} startOn="OWE" />;
}
