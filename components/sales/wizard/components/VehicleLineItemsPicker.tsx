"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import VehiclePicker, { type SourceVehicleData } from "./VehiclePicker";
import type { PickerAvailability } from "../hooks/usePickerAvailability";
import type { VehicleLineItem } from "../types";

interface VehicleLineItemsPickerProps {
  vehicles: any[] | undefined;
  availability?: ReadonlyMap<string, PickerAvailability>;
  nonSelectableVehicles?: any[];
  items: VehicleLineItem[];
  /** Adding or removing a row. */
  onChange: (items: VehicleLineItem[]) => void;
  /** One row's car. A late reply must not write back the other rows as it last saw them. */
  onLineChange: (index: number, line: VehicleLineItem) => void;
  onSourceVehicle?: (data: SourceVehicleData) => Promise<string>;
  /** SCRUM-746: opens the first row's "source a vehicle" form pre-filled. */
  initialSourceData?: Partial<SourceVehicleData>;
}

/**
 * Wraps the existing single-vehicle VehiclePicker to let a CASH quote cover
 * multiple vehicles (or several units of the same model — each its own
 * inventory row/VIN). Each row is its own independent VehiclePicker instance;
 * "quantity" of one model is achieved by adding that model's other units as
 * separate rows, since inventory is tracked per-VIN.
 */
export function VehicleLineItemsPicker({
  vehicles,
  availability,
  nonSelectableVehicles,
  items,
  onChange,
  onLineChange,
  onSourceVehicle,
  initialSourceData,
}: VehicleLineItemsPickerProps) {
  const { t } = useLanguage();
  const currency = useMoneyDisplay();

  const selectedIds = new Set(items.map((item) => item.vehicleId).filter(Boolean));

  const addItem = () => onChange([...items, { vehicleId: "", unitPrice: 0 }]);
  const removeItem = (index: number) => onChange(items.filter((_, i) => i !== index));

  // SCRUM-1255: rows are told apart by position, so none is added or removed
  // while a sourcing reply is still on its way to one of them.
  const [pendingSources, setPendingSources] = useState(0);
  const isSourcing = pendingSources > 0;
  const sourceVehicle =
    onSourceVehicle &&
    (async (data: SourceVehicleData) => {
      setPendingSources((count) => count + 1);
      try {
        return await onSourceVehicle(data);
      } finally {
        setPendingSources((count) => count - 1);
      }
    });

  const total = items.reduce((sum, item) => sum + (item.unitPrice || 0), 0);

  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={index} className="flex items-start gap-2">
          <div className="flex-1">
            <VehiclePicker
              vehicles={vehicles?.filter((v) => !selectedIds.has(v._id) || v._id === item.vehicleId)}
              availability={availability}
              nonSelectableVehicles={nonSelectableVehicles}
              value={item.vehicleId}
              onChange={(vehicleId, unitPrice) => onLineChange(index, { vehicleId, unitPrice })}
              onSourceVehicle={sourceVehicle}
              initialSourceData={index === 0 ? initialSourceData : undefined}
            />
          </div>
          {items.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => removeItem(index)}
              disabled={isSourcing}
              className="mt-0.5 shrink-0"
            >
              <X className="w-4 h-4 text-muted-foreground" />
            </Button>
          )}
        </div>
      ))}

      <Button type="button" variant="outline" size="sm" onClick={addItem} disabled={isSourcing} className="gap-1.5">
        <Plus className="w-3.5 h-3.5" />
        {t("AddAnotherVehicle" as any) ?? "Add another vehicle"}
      </Button>

      {/* Says why the buttons are off, also after the row's form was closed. */}
      {isSourcing && (
        <p role="status" className="text-xs text-muted-foreground">
          {t("CreatingSourcingVehicle")}
        </p>
      )}

      {items.length > 1 && (
        <div className="flex justify-between items-center rounded-lg border border-teal-500/30 bg-teal-500/5 px-4 py-2.5 text-sm">
          <span className="text-muted-foreground">
            {t("TotalVehiclesCount" as any) ?? "Total"} ({items.length})
          </span>
          <span className="font-bold">{currency.format(total)}</span>
        </div>
      )}
    </div>
  );
}
