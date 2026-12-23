import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import {
  readVehicleListLink,
  VEHICLE_VIEW_OPTIONS,
  type VehicleSavedView,
  type VehicleStatusFilter,
} from "@/components/vehicles/vehicleListView";
import { useHighlightRow } from "@/hooks/useHighlightRow";
import { useStoredViewPreference } from "@/hooks/useStoredViewPreference";
import {
  filtersOfView,
  hasStatus,
  holdsEveryCarHere,
  isOver,
  lotList,
  needsMore,
  NO_FILTERS,
  type LotCar,
  type LotFilters,
} from "./lotView";
import { useLotCounts, useLotFacts, useLotRequests, useRefreshKey, type LotPage } from "./useLotReads";
import { useSavedViews } from "./useSavedViews";

const PAGE_SIZE = 100;
/** The server calls a car long here from this many days, until its own number is in. */
const LONG_DAYS = 60;

export type LotDialog =
  | { kind: "add" | "import" | "saveView" | "approvals" }
  | { kind: "edit" | "details" | "history" | "archive" | "gallery"; car: LotCar }
  | { kind: "status"; cars: readonly LotCar[] };

/** The list of cars: what is loaded, what is shown of it, what is chosen, and which dialog is open. */
export function useLotQueue(page: LotPage) {
  const { orgId, access, said } = page;
  const params = useSearchParams();
  const target = params.get("highlightId");
  const [filters, setFilters] = useState<LotFilters>(() => {
    const { status, minAgeDays } = readVehicleListLink(params);
    return { ...NO_FILTERS, status: status === "ALL" ? NO_FILTERS.status : status, minAgeDays };
  });
  // A link that names one car may name a sold one, so it opens on every car. It can also arrive while the page is open.
  const [linkedTo, setLinkedTo] = useState<string | null>(null);
  const [seenTarget, setSeenTarget] = useState<string | null>(null);
  if (target !== seenTarget) {
    setSeenTarget(target);
    setLinkedTo(target);
    if (target) setFilters({ ...NO_FILTERS, status: "ALL" });
  }

  const { results, status, loadMore } = usePaginatedQuery(api.vehicles.list, { orgId }, { initialNumItems: PAGE_SIZE });
  const cars: readonly LotCar[] = results;
  const { refreshKey, retry } = useRefreshKey(said);
  const counts = useLotCounts(orgId, refreshKey, retry);
  const { factOf, waitingUnsure } = useLotFacts(orgId, cars, refreshKey);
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
  const agesComing = filters.status === "LONG" && cars.some((car) => !isOver(car) && factOf(car).state === "loading");

  const [view, setView] = useStoredViewPreference(`autoflow:${orgId}:vehicle-view`, "table", VEHICLE_VIEW_OPTIONS);
  const saved = useSavedViews(orgId, said.t);
  const [picking, setPicking] = useState(false);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const [dialog, setDialog] = useState<LotDialog | null>(null);

  function change(next: Partial<LotFilters>) {
    setFilters({ ...filters, ...next });
    setLinkedTo(null);
    saved.setActiveId("");
  }

  /** How many cars a choice holds, or null while the list cannot say. */
  function countOf(one: VehicleStatusFilter): number | null {
    if (one === "LONG") return known?.complete ? known.longInStock : null;
    if (one === "UNSOLD" || one === "SOURCING" ? !allRead : !allHere) return null;
    return cars.filter((car) => hasStatus(car, one, seen)).length;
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
    retryFacts: retry,
    status,
    loadMore: () => loadMore(PAGE_SIZE),
    allRead,
    allHere,
    /** Pages or ages are still on their way, and the list cannot be believed before they are in. */
    finding: walking || agesComing || counting,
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
    picked: picking ? shown.filter(({ _id }) => marked.has(_id)) : [],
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
