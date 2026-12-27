import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { money, stateWord } from "@/components/vehicles/list/lotWords";
import { VehicleMarketingTab } from "@/components/vehicles/VehicleMarketingTab";
import { VehicleValuationsTab } from "@/components/vehicles/VehicleValuationsTab";
import { useVehicleMarketingAccess } from "@/hooks/useVehicleMarketingAccess";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Part } from "./CarBones";
import { choiceText, dateText, isCut, ready, type CarPageProps } from "./carPage";
import { Record, RecordList, Records } from "./Records";
import { VehicleWebsiteCondition } from "./VehicleWebsiteCondition";

export function DetailsRow({ orgId, access, said, car, open }: CarPageProps) {
  const { t } = said;
  if (!access.info) return null;
  const photos = (car.imageUrls ?? []).filter(Boolean).length;
  const facts: readonly (readonly [string, string | null | undefined])[] = [
    ["CarMakeModel", [car.make, car.model].filter(Boolean).join(" ")],
    ["CarYear", car.year ? String(car.year) : null],
    ["CarTrim", car.trim],
    ["CarVin", car.vin],
    ["CarStatus", stateWord(said, car.status)],
    ["CarColour", car.color],
    // A car with no reading is stored as 0, which is not the same as a car that never moved.
    ["CarMileage", car.mileage ? `${car.mileage.toLocaleString("en-US")} ${t("KilometersShort")}` : null],
    ["CarGear", car.transmission && choiceText(said, "CarGear", car.transmission)],
    ["CarFuel", car.fuelType && choiceText(said, "CarFuel", car.fuelType)],
    ...(access.cost && car.minimumProfit !== undefined ? [["CarMinProfit", money(said, car.minimumProfit)] as const] : []),
    ["CarNotes", car.notes],
  ];
  return (
    <ClosedRow title={t("CarRowDetails")} summary={counted(said, "CarPhotoCount", photos)}>
      <dl className="grid gap-x-7 gap-y-3 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-3">
        {facts.map(([name, value]) => (
          <div key={name} className="min-w-0">
            <dt className="text-[0.9375rem] text-muted-foreground">{t(name)}</dt>
            <dd className="whitespace-pre-line font-bold">
              <bdi>{value || t("CarNotWritten")}</bdi>
            </dd>
          </div>
        ))}
      </dl>
      <VehicleWebsiteCondition key={car._id} orgId={orgId} access={access} car={car} said={said} />
      <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "gallery" })} className={cn(outlineButton, "px-4")}>
        {t("LotPhotos")}
      </button>
    </ClosedRow>
  );
}

export function ValuationsRow({ access, said, car }: CarPageProps) {
  const { t } = said;
  if (!access.valuations) return null;
  return (
    <ClosedRow title={t("CarRowValuations")} keepOnceOpened>
      <LoadBoundary failed={t("CarPartFailed")}>
        <VehicleValuationsTab vehicleId={car._id} />
      </LoadBoundary>
    </ClosedRow>
  );
}

export function MarketingRow({ said, car }: CarPageProps) {
  const { t } = said;
  // Its reads are refused without the settings permission or the plan for it, so it is offered only once both are known.
  if (useVehicleMarketingAccess(true) !== "allowed") return null;
  return (
    <ClosedRow title={t("CarRowMarketing")} keepOnceOpened>
      <LoadBoundary failed={t("CarPartFailed")}>
        <VehicleMarketingTab vehicleId={car._id} />
      </LoadBoundary>
    </ClosedRow>
  );
}

export function HistoryRow({ said, parts, open }: CarPageProps) {
  const { t } = said;
  const last = ready(parts.prices)?.[0];
  return (
    <ClosedRow title={t("CarRowHistory")} summary={last && dateText(said, last.changedAt)}>
      <Part read={parts.prices}>
        {(prices) => (
          <Records title={t("CarPriceMoves")} empty={prices.length === 0 ? t("CarNoPriceMoves") : undefined} note={isCut("prices", prices) && t("CarNewestShown")}>
            <RecordList>
              {prices.map((move) => (
                <Record
                  key={move._id}
                  title={interpolate(t("CarPriceMove"), { from: money(said, move.oldPrice), to: money(said, move.newPrice) })}
                  about={[dateText(said, move.changedAt)]}
                />
              ))}
            </RecordList>
          </Records>
        )}
      </Part>
      <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "history" })} className={cn(outlineButton, "px-4")}>
        {t("CarEdits")}
      </button>
    </ClosedRow>
  );
}
