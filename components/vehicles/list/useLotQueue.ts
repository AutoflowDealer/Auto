import { useEffect, useMemo, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { VEHICLE_VIEW_OPTIONS, type VehicleSavedView, type VehicleStatusFilter } from "@/components/vehicles/vehicleListView";
import { useHighlightRow } from "@/hooks/useHighlightRow";
import { useStoredViewPreference } from "@/hooks/useStoredViewPreference";
import {
  daysHere,
  filtersOfView,
  hasStatus,
  holdsEvery,
  holdsEveryCarHere,
  isHere,
  isOver,
  lotList,
  needsMore,
  usesAvailableStockAge,
  NO_FILTERS,
  type LotCar,
} from "./lotView";
import type { LotChoice } from "./useLotChoice";
import { useLotCounts, useLotFacts, useLotRequests, useReadTurn, type LotPage } from "./useLotReads";

const PAGE_SIZE = 100;
/** The server calls a car long here from this many days, until its own number is in. */
export const LONG_DAYS = 60;

export type LotDialog =
  | { kind: "add" | "import" | "saveView" | "approvals" }
  | { kind: "edit" | "history" | "archive" | "gallery"; car: LotCar }
  | { kind: "status"; cars: readonly LotCar[] };

/** Which dialog is open. It is kept above the list, so a failed read of the list does not close it. */
export type OpenDialog = Readonly<{ dialog: LotDialog | null; setDialog: (dialog: LotDialog | null) => void }>;

/** The list of cars: what is loaded, what is shown of it, and what is chosen. */
export function useLotQueue(page: LotPage, { filters, linkedTo, saved, change }: LotChoice, { dialog, setDialog }: OpenDialog) {
  const { orgId, access, said } = page;

  const { results, status, loadMore } = usePaginatedQuery(api.vehicles.list, { orgId }, { initialNumItems: PAGE_SIZE });
  const cars: readonly LotCar[] = results;
  const turn = useReadTurn(said);
  const counts = useLotCounts(orgId, turn);
  const { factOf, waitingUnsure } = useLotFacts(orgId, cars, turn);
  const requests = useLotRequests(orgId, access.edit);
  const known = counts.state === "ready" ? counts.data : null;
  const longDays = known?.longInStockDays ?? LONG_DAYS;

  const allRead = status === "Exhausted";
  const allHere = allRead || (status !== "LoadingFirstPage" && holdsEveryCarHere(cars, known));
  const walking = !allRead && needsMore({ filters, allHere, counted: known !== null, linked: linkedTo !== null });
  useEffect(() => {
    if (walking && status === "CanLoadMore") loadMore(PAGE_SIZE);
  }, [walking, status, loadMore]);
  // The count says whether older cars are missing, and they belong on top: rows shown before it would jump.
  const counting = counts.state === "loading" && !allRead && linkedTo === null;
  const highlighted = useHighlightRow({
    rows: results,
    getId: (car) => car._id,
    pagination: { status, loadMore, batchSize: PAGE_SIZE },
  });

  const seen = useMemo(() => ({ factOf, now: said.now, longDays }), [factOf, said.now, longDays]);
  const shown = useMemo(() => lotList(cars, filters, seen), [cars, filters, seen]);
  // Which cars are old is the server's answer, so that choice waits for it.
  const needsAge = (car: LotCar) =>
    (filters.status === "LONG" && !isOver(car)) ||
    (usesAvailableStockAge(filters) && car.status === "AVAILABLE" && isHere(car));
  const agesComing = cars.some((car) => needsAge(car) && factOf(car).state === "loading");

  // Pages or ages are still on their way, and the list cannot be believed before they are in.
  const finding = walking || agesComing || counting;
  const listed = !finding && status !== "LoadingFirstPage";
  // A car whose age could not be read may be an old one, so a list of the old ones may then miss it.
  const agesRead = cars.every((car) => !needsAge(car) || !isHere(car) || daysHere(factOf(car)) !== null);

  const [view, setView] = useStoredViewPreference(`autoflow:${orgId}:vehicle-view`, "table", VEHICLE_VIEW_OPTIONS);
  const [picking, setPicking] = useState(false);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());

  /** How many cars a choice holds, or null while the list cannot say. */
  function countOf(one: VehicleStatusFilter): number | null {
    if (one === "LONG") return known?.complete ? known.longInStock : null;
    return holdsEvery(one, { allRead, allHere }) ? cars.filter((car) => hasStatus(car, one, seen)).length : null;
  }

  return {
    page,
    cars,
    shown,
    factOf,
    longDays,
    counts,
    requests,
    waitingUnsure,
    retryFacts: turn.retry,
    status,
    loadMore: () => loadMore(PAGE_SIZE),
    allRead,
    allHere,
    nothingAtAll: allRead && cars.length === 0,
    /** The rows are in view. Until then only their outlines are, and nothing can be said about them. */
    listed,
    /** No car that fits the choice can be missing from the rows, so their number is exact. */
    complete: holdsEvery(filters.status, { allRead, allHere }) && agesRead,
    filters,
    change,
    clear: () => change({ ...NO_FILTERS, sort: filters.sort }),
    narrowed: filters.search.trim() !== "" || filters.status !== "UNSOLD" || filters.aging !== "ALL" || filters.minAgeDays !== null,
    countOf,
    highlighted,
    view,
    setView: (next: typeof view) => {
      setView(next);
      saved.setActiveId("");
    },
    saved,
    applySaved: (chosen: VehicleSavedView) => {
      change(filtersOfView(chosen));
      setView(chosen.view);
      saved.setActiveId(chosen.id);
    },
    saveView: (name: string) => {
      const [sortKey, sortDir] = filters.sort.split(":") as [string, "asc" | "desc"];
      const { search, aging, minAgeDays } = filters;
      return saved.save({ name, search, status: filters.status, aging, minAgeDays: minAgeDays ?? undefined, view, sortKey, sortDir });
    },
    picking,
    setPicking: (on: boolean) => {
      setPicking(on);
      setMarked(new Set());
    },
    /** Only cars in view can be chosen, so nothing out of sight is ever changed. */
    picked: picking && listed ? shown.filter(({ _id }) => marked.has(_id)) : [],
    toggle: (id: string) => {
      const next = new Set(marked);
      if (!next.delete(id)) next.add(id);
      setMarked(next);
    },
    mark: (ids: readonly string[]) => setMarked(new Set(ids)),
    dialog,
    setDialog,
  };
}

export type LotQueue = ReturnType<typeof useLotQueue>;
