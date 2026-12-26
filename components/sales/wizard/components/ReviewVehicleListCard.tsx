"use client";

import { Doc } from "@/convex/_generated/dataModel";
import { Car } from "lucide-react";
import { cn } from "@/lib/utils";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";

interface ReviewVehicleListCardProps {
  vehicles: Array<{ vehicle: Doc<"vehicles">; unitPrice: number }>;
  className?: string;
}

/** Multi-vehicle counterpart to ReviewVehicleCard — used when a CASH quote covers 2+ vehicles. */
export default function ReviewVehicleListCard({ vehicles, className }: ReviewVehicleListCardProps) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const total = vehicles.reduce((sum, { unitPrice }) => sum + unitPrice, 0);

  return (
    <div className={cn("min-w-0 space-y-2 [overflow-wrap:anywhere]", className)}>
      <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground">
        <Car className="w-3.5 h-3.5" />
        {t("Vehicle")} ({vehicles.length})
      </div>

      <div className="space-y-2">
        {vehicles.map(({ vehicle, unitPrice }) => (
          <div key={vehicle._id} className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-bold">
                {vehicle.year} {vehicle.make} {vehicle.model}
                {vehicle.trim ? ` ${vehicle.trim}` : ""}
              </p>
              <p className="text-xs text-muted-foreground">{vehicle.vin}</p>
            </div>
            <span className="font-semibold tabular-nums">
              {money.format(unitPrice)}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-baseline justify-between gap-2 border-t pt-2">
        <span className="text-xs text-muted-foreground">{t("TotalVehiclesCount") ?? "Total"}</span>
        <span className="text-lg font-bold">
          {money.format(total)}
        </span>
      </div>
    </div>
  );
}
