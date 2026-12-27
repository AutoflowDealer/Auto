import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { NativeSelect } from "@/components/tasks/TaskFields";
import { VehicleExportButton } from "@/components/vehicles/VehicleExportButton";
import type { AgingFilter, VehicleStatusFilter } from "@/components/vehicles/vehicleListView";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { carsAsCsv, OLDEST_FIRST, SORTS, STATUS_CHOICES, usesAvailableStockAge, type LotSort } from "./lotView";
import { stateWord } from "./lotWords";
import type { LotQueue } from "./useLotQueue";

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";
const selectLook =
  "min-h-11 w-full rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]";
const pill = cn(outlineButton, "px-4");

const CHIPS = ["UNSOLD", "AVAILABLE", "RESERVED", "LONG", "IN_INSPECTION", "IN_REPAIR", "SOURCING"] as const satisfies readonly VehicleStatusFilter[];
const AGES: readonly (readonly [AgingFilter, string])[] = [
  ["ALL", "LotAnyAge"],
  ["0-30", "LotAge_30"],
  ["31-60", "LotAge_60"],
  ["61-90", "LotAge_90"],
  ["90+", "LotAge_old"],
];
/** The age a link or a saved choice asked for. The list offers it only while it is in use. */
const LINKED_AGE = "LINKED";

function chipName({ longDays, page: { said } }: LotQueue, one: (typeof CHIPS)[number]): string {
  if (one === "UNSOLD") return said.t("WorkAll");
  if (one === "LONG") return interpolate(said.t("LotOldChip"), { days: longDays });
  return one === "AVAILABLE" ? said.t("LotForSale") : stateWord(said, one);
}

function StatusChips({ q }: Readonly<{ q: LotQueue }>) {
  return (
    <div role="group" aria-label={q.page.said.t("WorkShow")} className="flex flex-wrap gap-2">
      {CHIPS.map((one) => {
        const count = q.countOf(one);
        const on = q.filters.status === one;
        // A choice that would show nothing takes no room. Cars on order are offered as soon as one is loaded.
        if (one !== "UNSOLD" && !on && (count === 0 || (one === "SOURCING" && !q.cars.some((car) => car.status === one)))) return null;
        return (
          <button key={one} type="button" aria-pressed={on} onClick={() => q.change({ status: one })} className={cn(outlineButton, pressed, "gap-2 px-4")}>
            {/* The space is for whoever hears the name: "All 4", not "All4". */}
            {chipName(q, one)} {count !== null && <span className="font-medium opacity-70">{count}</span>}
          </button>
        );
      })}
    </div>
  );
}

function minimumAgeLabel({ filters, page }: LotQueue) {
  const key = usesAvailableStockAge(filters) ? "LotStockAtLeast" : "LotAgeAtLeast";
  return filters.minAgeDays === null ? "" : interpolate(page.said.t(key), { days: filters.minAgeDays });
}

function MoreChoices({ q }: Readonly<{ q: LotQueue }>) {
  const { filters, saved, change } = q;
  const { said } = q.page;
  const { t } = said;
  const ages = AGES.map(([value, name]) => [value as string, t(name)] as const);
  const sorts: readonly LotSort[] = (SORTS as readonly LotSort[]).includes(filters.sort) ? SORTS : [...SORTS, filters.sort];
  return (
    <div className="space-y-3">
      <div className="grid gap-2 @min-[480px]:grid-cols-2 @min-[900px]:grid-cols-4">
        <NativeSelect
          aria-label={t("LotStatusFilter")}
          value={filters.status}
          onChange={(value) => change({ status: value as VehicleStatusFilter })}
          options={[
            ["UNSOLD", t("LotUnsold")],
            ["LONG", interpolate(t("LotOldChip"), { days: q.longDays })],
            ...[...STATUS_CHOICES, "ARCHIVED"].map((one) => [one, stateWord(said, one)] as const),
            ["ALL", t("LotEveryStatus")],
          ]}
          className={selectLook}
        />
        <NativeSelect
          aria-label={t(usesAvailableStockAge(filters) ? "LotStockAgeFilter" : "LotAgeFilter")}
          value={filters.minAgeDays === null ? filters.aging : LINKED_AGE}
          onChange={(value) => change({ aging: value as AgingFilter, minAgeDays: null })}
          options={
            filters.minAgeDays === null
              ? ages
              : [[LINKED_AGE, minimumAgeLabel(q)], ...ages]
          }
          className={selectLook}
        />
        <NativeSelect
          aria-label={t("LotOrder")}
          value={filters.sort}
          onChange={(value) => change({ sort: value as LotSort })}
          options={sorts.map((one) => [one, t(`LotOrder_${one}`)] as const)}
          className={selectLook}
        />
        {saved.views.length > 0 && (
          <NativeSelect
            aria-label={t("LotSavedViews")}
            value={saved.active?.id ?? ""}
            onChange={(id) => {
              const chosen = saved.views.find((view) => view.id === id);
              if (chosen) q.applySaved(chosen);
              else saved.setActiveId("");
            }}
            options={[["", t("LotSavedViews")], ...saved.views.map(({ id, name }) => [id, name] as const)]}
            className={selectLook}
          />
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("LotLook")} className="flex flex-wrap gap-2">
          {(["table", "cards"] as const).map((one) => (
            <button key={one} type="button" aria-pressed={q.view === one} onClick={() => q.setView(one)} className={cn(pill, pressed)}>
              {t(one === "table" ? "LotAsList" : "LotAsCards")}
            </button>
          ))}
        </div>
        {!q.nothingAtAll && (
          <button type="button" aria-pressed={q.picking} onClick={() => q.setPicking(!q.picking)} className={cn(pill, pressed)}>
            {t("LotPickSome")}
          </button>
        )}
        <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "saveView" })} className={pill}>
          {t("LotSaveView")}
        </button>
        {saved.active && (
          <button type="button" onClick={saved.removeActive} className={pill}>
            {interpolate(t("LotDeleteView"), { name: `\u2068${saved.active.name}\u2069` })}
          </button>
        )}
        <VehicleExportButton className={cn(pill, "h-auto text-base hover:bg-(--show-page)")} />
      </div>
    </div>
  );
}

/** Ways to narrow, order and look at the list. The few that are used every day are in view; the rest are one press away. */
export function LotTools({ q }: Readonly<{ q: LotQueue }>) {
  const { filters } = q;
  const { said } = q.page;
  const { t } = said;
  const [more, setMore] = useState(false);
  const chosen = [
    !(CHIPS as readonly VehicleStatusFilter[]).includes(filters.status),
    filters.aging !== "ALL" || filters.minAgeDays !== null,
    filters.sort !== OLDEST_FIRST,
    q.view === "cards",
  ].filter(Boolean).length;
  const found = counted(said, "LotFound", q.shown.length);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2.5">
        {/* With no cars there is nothing to search, but saved choices and the export stay in reach. */}
        {!q.nothingAtAll && (
          <input
            type="search"
            aria-label={t("LotSearch")}
            placeholder={t("LotSearch")}
            value={filters.search}
            onChange={(event) => q.change({ search: event.target.value })}
            className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
          />
        )}
        <button type="button" aria-expanded={more} aria-controls="lot-more" onClick={() => setMore(!more)} className={cn(outlineButton, "gap-2 px-3.5 @min-[640px]:px-4")}>
          <SlidersHorizontal aria-hidden className="size-4" />
          <span className="@max-[640px]:sr-only">{t("LotMore")}</span> {chosen > 0 && <span className="font-medium">{chosen}</span>}
        </button>
        {!q.nothingAtAll && <StatusChips q={q} />}
      </div>
      <div id="lot-more" hidden={!more}>
        {more && <MoreChoices q={q} />}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 empty:hidden">
        {(q.narrowed || !q.listed) && (
          <p role="status" className={cn("text-muted-foreground", q.narrowed ? q.shown.length === 0 && "font-bold text-foreground" : "sr-only")}>
            {!q.listed ? t("LoadingInventory") : q.complete ? found : interpolate(t("LotFoundSoFar"), { cars: found })}
          </p>
        )}
        {filters.minAgeDays !== null && (
          <>
            <p className="font-bold">{minimumAgeLabel(q)}</p>
            <button type="button" onClick={() => q.change({ minAgeDays: null })} className={pill}>
              {t("LotClearAge")}
            </button>
          </>
        )}
        {q.narrowed && (
          <button type="button" onClick={q.clear} className={pill}>
            {t("WorkShowAll")}
          </button>
        )}
      </div>
    </div>
  );
}

const CSV_HEADERS = ["VIN", "Year", "Make", "Model", "Trim", "Status", "VehicleCsvPrice", "VehicleCsvInventoryAgeDays"] as const;

/** What can be done with several cars at once. It stays in view while they are being chosen. */
export function PickedCars({ q }: Readonly<{ q: LotQueue }>) {
  const { access, said } = q.page;
  const { t } = said;
  if (!q.picking) return null;
  const { picked } = q;
  const all = q.shown.length > 0 && picked.length === q.shown.length;

  function download() {
    const headers = CSV_HEADERS.map((key) => interpolate(t(key), { currency: moneyDisplayLabel(said.currency, said.locale) }));
    const text = carsAsCsv(picked, headers, (status) => stateWord(said, status), said.now);
    // The mark at the start tells Excel the file is UTF-8, so Arabic stays readable.
    const url = URL.createObjectURL(new Blob([`\ufeff${text}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `vehicles_selected_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="sticky bottom-3 z-20 mt-4 flex flex-wrap items-center gap-2 rounded-[18px] border bg-(--show-panel) p-3 shadow-lg">
      <p role="status" className="px-1 font-bold">
        {picked.length > 0 ? counted(said, "LotCars", picked.length) : t("LotPickHint")}
      </p>
      {/* Rows still on their way cannot be chosen: nobody has seen them yet. */}
      <button type="button" disabled={!q.listed} onClick={() => q.mark(all ? [] : q.shown.map(({ _id }) => _id))} className={cn(pill, "disabled:opacity-60")}>
        {t(all ? "LotPickNone" : "LotPickAll")}
      </button>
      {picked.length > 0 && (
        <>
          {(access.edit || access.askEdit) && (
            <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "status", cars: picked })} className={pill}>
              {t(access.edit ? "LotStatusAction" : "LotAskStatusAction")}
            </button>
          )}
          <button type="button" onClick={download} className={pill}>
            {t("LotExportPicked")}
          </button>
        </>
      )}
      <button type="button" onClick={() => q.setPicking(false)} className={pill}>
        {t("LotPickDone")}
      </button>
    </div>
  );
}
