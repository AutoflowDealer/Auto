"use client";
import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import { quietLink } from "@/components/tasks/TaskBoard";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";
import { availabilityOf, type PickerAvailability } from "../hooks/usePickerAvailability";
import { carName, matchesSearch, type PickerCar, type PickerCars } from "../hooks/usePickerCars";
import { fieldControl } from "./NumberField";

/** The list has no scroller of its own: it shows this many and asks for a narrower search. */
const SHOWN = 8;

const OTHER_STATUS: Record<string, TranslationKey> = {
  SOLD: "StatusSold",
  IN_INSPECTION: "StatusInInspection",
  IN_REPAIR: "StatusInRepair",
  ARCHIVED: "StatusArchived",
};

/** SCRUM-636 (ruling c22077): the server's advisory verdict. A free car says nothing. */
export function AvailabilityBadge({ availability }: Readonly<{ availability: PickerAvailability }>) {
  const { t } = useLanguage();
  if (availability === "FREE") return null;
  return (
    <span
      data-testid="vehicle-picker-availability-badge"
      data-availability={availability}
      className={cn(
        "inline-block rounded-full border px-2.5 text-sm font-semibold",
        availability === "HELD" ? "border-(--show-amber-text) text-(--show-amber-text)" : "border-dashed text-muted-foreground"
      )}
    >
      {t(availability === "HELD" ? "PickerHeldForDeal" : "PickerAvailabilityUnverified")}
    </span>
  );
}

export function SourcedBadge() {
  const { t } = useLanguage();
  return (
    <span className="inline-block rounded-full border border-(--show-pill) px-2.5 text-sm font-semibold text-muted-foreground">
      {t("Sourced")}
    </span>
  );
}

const row =
  "grid w-full grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-3 border-t py-3 text-start hover:bg-(--show-panel) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--show-accent-text) @min-[640px]:grid-cols-[72px_minmax(0,1fr)_auto] @min-[640px]:gap-4";

/** Choosing a car: search and a short list, open in the page. */
export function CarPicker({ picker, taken, onPick, onSource, onSourceLike, onCancel }: Readonly<{
  picker: PickerCars;
  /** Cars already on the quote: they are not offered twice. */
  taken: readonly string[];
  onPick: (car: PickerCar) => void;
  onSource: () => void;
  onSourceLike: (car: PickerCar) => void;
  /** Absent while there is no car to go back to. */
  onCancel?: () => void;
}>) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const [search, setSearch] = useState("");
  const { cars, others, availability } = picker;
  const matches = useMemo(
    () => (cars ?? []).filter((car) => !taken.includes(car._id) && matchesSearch(car, search)),
    [cars, taken, search]
  );
  const otherMatches = useMemo(
    () => (search.trim() ? others.filter((car) => matchesSearch(car, search)) : []),
    [others, search]
  );

  return (
    <div data-testid="car-picker">
      <div className="relative">
        <Search aria-hidden className="absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t("SearchVehiclePicker")}
          placeholder={t("SearchVehiclePicker")}
          className={cn(fieldControl, "ps-10 text-ellipsis")}
        />
      </div>
      <div className="mt-3 border-b">
        {!cars && (
          <p role="status" className="border-t py-4 text-muted-foreground">
            {t("WizCarsLoading")}
          </p>
        )}
        {cars && matches.length === 0 && otherMatches.length === 0 && (
          <p role="status" className="border-t py-4 text-muted-foreground">
            {t("NoVehiclesMatchSearch")}
          </p>
        )}
        {matches.slice(0, SHOWN).map((car) => (
          <button key={car._id} type="button" onClick={() => onPick(car)} className={row}>
            <CarShape shape={carShapeFor(car)} tone="sold" />
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold">
                <span className="min-w-0"><bdi>{carName(car)}</bdi></span>
                <AvailabilityBadge availability={availabilityOf(availability, car._id)} />
                {car.sourceType === "SOURCED" && <SourcedBadge />}
              </span>
              <span className="block break-words text-[0.9375rem] text-muted-foreground">
                <bdi>{car.vin ?? t("VINPendingLabel")}</bdi>
                {car.color && ` · ${car.color}`}
              </span>
            </span>
            <span className="text-end font-bold">{money.format(car.sellingPrice)}</span>
          </button>
        ))}
        {matches.length > SHOWN && (
          <p className="border-t py-3 text-[0.9375rem] text-muted-foreground">{t("WizMoreCars")}</p>
        )}
        {otherMatches.length > 0 && (
          <>
            <p className="border-t pt-4 pb-1 font-bold">{t("NotInStockSourceHint")}</p>
            {otherMatches.slice(0, SHOWN).map((car) => (
              <button key={car._id} type="button" onClick={() => onSourceLike(car)} className={row}>
                <CarShape shape={carShapeFor(car)} tone="outline" />
                <span className="min-w-0">
                  <span className="block font-bold">
                    <bdi>{carName(car)}</bdi>
                  </span>
                  <span className="block text-[0.9375rem] text-muted-foreground">
                    {OTHER_STATUS[car.status] ? t(OTHER_STATUS[car.status]) : car.status}
                    {car.color && ` · ${car.color}`}
                  </span>
                </span>
                <span className="flex max-w-32 items-center gap-1 text-end text-[0.9375rem] font-bold text-(--show-accent-text)">
                  {t("SourceAnotherLikeThis")}
                  <ChevronRight aria-hidden className="size-4 shrink-0 rtl:-scale-x-100" />
                </span>
              </button>
            ))}
          </>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6">
        <button type="button" onClick={onSource} className={cn(quietLink, "text-start")}>
          {t("WizSourceCar")}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className={quietLink}>
            {t("Cancel")}
          </button>
        )}
      </div>
    </div>
  );
}
