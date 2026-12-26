"use client";
import { useId, useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { SupplierSelect } from "@/components/suppliers/SupplierSelect";
import { quietLink } from "@/components/tasks/TaskBoard";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { GENERIC_ERROR_MESSAGE, getLocalizedErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useReplyRef } from "../hooks/useReplyRef";
import type { VehicleLineItem, WizardLaunchSeed } from "../types";
import { FieldError, fieldControl } from "./NumberField";

type SourcedCar = {
  make: string;
  model: string;
  year: number;
  trim?: string;
  color: string;
  mileage: number;
  fuelType: string;
  transmission: string;
  sourcedSupplierId?: Id<"suppliers">;
  /** Shown by the supplier list only: the server writes the stored name (SCRUM-868). */
  sourcedFromName: string;
  sourceCost: number;
  sellingPrice: number;
  vin?: string;
};
export type SourceSeed = NonNullable<WizardLaunchSeed["sourceLikeVehicle"]>;

const emptyCar = (): SourcedCar => ({
  make: "",
  model: "",
  year: new Date().getFullYear(),
  trim: "",
  color: "",
  mileage: 0,
  fuelType: "Gasoline",
  transmission: "Automatic",
  sourcedFromName: "",
  sourceCost: 0,
  sellingPrice: 0,
  vin: "",
});

function Labelled({ label, children }: Readonly<{ label: string; children: (id: string) => ReactNode }>) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-bold">
        {label}
      </label>
      {children(id)}
    </div>
  );
}

/** A car we do not have: its details, whom it comes from, and its cost and price. */
export function SourceCarForm({ seed, onCreated, onPending, onCancel }: Readonly<{
  seed?: SourceSeed;
  /** The new car at the price written here. */
  onCreated: (line: VehicleLineItem) => void;
  /** +1 when the request leaves, -1 when it answers, also after this form is closed. */
  onPending: (change: 1 | -1) => void;
  onCancel: () => void;
}>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const money = useMoneyDisplay();
  const createSourced = useMutation(api.vehicles.createSourced);
  const [car, setCar] = useState<SourcedCar>(() => ({ ...emptyCar(), ...seed }));
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const createdRef = useReplyRef(onCreated);
  const change = (part: Partial<SourcedCar>) => {
    if (!saving) setCar((held) => ({ ...held, ...part }));
  };
  const complete = Boolean(
    car.make && car.model && car.color && car.sourcedSupplierId && car.sourceCost && car.sellingPrice
  );

  async function submit() {
    const { sourcedFromName: _shownName, sourcedSupplierId, ...vehicle } = car;
    if (!activeOrgId || !sourcedSupplierId || !complete || saving) return;
    setSaving(true);
    setFailure(null);
    onPending(1);
    try {
      const vehicleId = await createSourced({ orgId: activeOrgId as Id<"organizations">, ...vehicle, sourcedSupplierId });
      // Cancelled, or its row was removed, while the car was being made: it is in stock, not on this sale.
      createdRef.current?.({ vehicleId, unitPrice: car.sellingPrice });
    } catch (error) {
      console.error("createSourced failed", error);
      const message = getLocalizedErrorMessage(error, t);
      setFailure(message === GENERIC_ERROR_MESSAGE ? t("WizSourceFailed") : message);
    } finally {
      setSaving(false);
      onPending(-1);
    }
  }

  const text = (label: string, field: "make" | "model" | "color" | "trim" | "vin", placeholder?: string) => (
    <Labelled label={label}>
      {(id) => (
        <input
          id={id}
          dir="auto"
          value={car[field] ?? ""}
          placeholder={placeholder}
          onChange={(event) => change({ [field]: event.target.value })}
          className={fieldControl}
        />
      )}
    </Labelled>
  );
  const amount = (label: string, field: "sourceCost" | "sellingPrice") => (
    <Labelled label={`${label} (${money.label}) *`}>
      {(id) => (
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min="0"
          step="0.001"
          value={car[field] || ""}
          onWheel={(event) => event.currentTarget.blur()}
          onChange={(event) => change({ [field]: Number.parseFloat(event.target.value) || 0 })}
          className={fieldControl}
        />
      )}
    </Labelled>
  );
  const select = (label: string, field: "fuelType" | "transmission", options: readonly string[]) => (
    <Labelled label={label}>
      {(id) => (
        <select
          id={id}
          value={car[field]}
          onChange={(event) => change({ [field]: event.target.value })}
          className={fieldControl}
        >
          {/* A copied car may hold a word this list does not: show what will be saved. */}
          {(options.includes(car[field]) ? options : [car[field], ...options]).map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
      )}
    </Labelled>
  );
  const margin = car.sellingPrice - car.sourceCost;

  return (
    <section data-testid="source-car-form" aria-label={t("SourceVehicleForCustomer")} className={cn(panel, "p-4 @min-[640px]:p-6")}>
      <h2 className="text-lg font-extrabold">{t("SourceVehicleForCustomer")}</h2>
      <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("CarNotInStockHint")}</p>
      <fieldset disabled={saving} className="mt-4 grid min-w-0 gap-4 @min-[640px]:grid-cols-2">
        {text(`${t("Make")} *`, "make")}
        {text(`${t("Model")} *`, "model")}
        <Labelled label={`${t("Year")} *`}>
          {(id) => (
            <input
              id={id}
              type="number"
              min="2000"
              max="2030"
              value={car.year}
              onWheel={(event) => event.currentTarget.blur()}
              onChange={(event) =>
                change({ year: Number.parseInt(event.target.value, 10) || new Date().getFullYear() })
              }
              className={fieldControl}
            />
          )}
        </Labelled>
        {text(`${t("Color")} *`, "color")}
        {text(t("TrimOptional"), "trim")}
        {text(t("VINOptionalLabel"), "vin", t("VINBlankHint"))}
        {select(t("FuelType"), "fuelType", ["Gasoline", "Diesel", "Hybrid", "Electric"])}
        {select(t("Transmission"), "transmission", ["Automatic", "Manual"])}
        <div className="min-w-0 @min-[640px]:col-span-full">
          <p className="mb-1.5 font-bold">{t("SourceDealerName")} *</p>
          <SupplierSelect
            orgId={activeOrgId}
            value={car.sourcedSupplierId}
            valueLabel={car.sourcedFromName}
            ariaLabel={t("SourceDealerName")}
            dataTestId="vehicle-picker-source-supplier"
            onChange={(supplier) => change({ sourcedSupplierId: supplier.id, sourcedFromName: supplier.displayName })}
          />
        </div>
        {amount(t("SupplierCostLabel"), "sourceCost")}
        {amount(t("SellingPriceLabel"), "sellingPrice")}
      </fieldset>
      {car.sourceCost > 0 && car.sellingPrice > 0 && (
        <p className="mt-3 text-[0.9375rem] text-muted-foreground">
          {t("MarginLabel")}: <span className="font-bold text-foreground">{money.format(margin)}</span> (
          {((margin / car.sourceCost) * 100).toFixed(1)}%)
        </p>
      )}
      {failure && <FieldError>{failure}</FieldError>}
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
        <button
          type="button"
          disabled={saving || !complete}
          onClick={submit}
          // Outlined: the step's own Continue stays the one main button.
          className={cn(outlineButton, "w-full disabled:cursor-not-allowed disabled:opacity-50 @min-[640px]:w-auto")}
        >
          {t(saving ? "CreatingSourcingVehicle" : "CreateAndSelectVehicle")}
        </button>
        <button type="button" onClick={onCancel} className={quietLink}>
          {t("BackToList")}
        </button>
      </div>
    </section>
  );
}
