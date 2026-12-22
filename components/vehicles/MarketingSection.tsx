"use client";

import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { VehicleMarketingTab } from "@/components/vehicles/VehicleMarketingTab";

/**
 * The Marketing section of vehicle details. A hidden section still mounts its children and
 * runs their queries, so mount this only when `useVehicleMarketingAccess` is true.
 */
export function MarketingSection({
  vehicleId,
  hidden,
}: Readonly<{ vehicleId: Id<"vehicles">; hidden: boolean }>) {
  const { t } = useLanguage();
  return (
    <section hidden={hidden} className="m-0 rounded-lg border p-4 focus-visible:outline-none">
      <h2 className="text-base font-semibold mb-4">{t("Marketing")}</h2>
      <VehicleMarketingTab vehicleId={vehicleId} />
    </section>
  );
}
