"use client";

import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { VehicleMarketingTab } from "@/components/vehicles/VehicleMarketingTab";

/**
 * The Marketing section of vehicle details. A hidden section still mounts its children and
 * runs their queries, so the tab is mounted only when `useVehicleMarketingAccess` says
 * "allowed"; while that is not known the section says it is loading.
 */
export function MarketingSection({
  vehicleId,
  allowed,
  hidden,
}: Readonly<{ vehicleId: Id<"vehicles">; allowed: boolean; hidden: boolean }>) {
  const { t } = useLanguage();
  return (
    <section hidden={hidden} className="m-0 rounded-lg border p-4 focus-visible:outline-none">
      <h2 className="text-base font-semibold mb-4">{t("Marketing")}</h2>
      {allowed ? (
        <VehicleMarketingTab vehicleId={vehicleId} />
      ) : (
        <div className="text-sm text-muted-foreground">{t("Loading")}</div>
      )}
    </section>
  );
}
