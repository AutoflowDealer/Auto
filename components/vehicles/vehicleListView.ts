import type { Doc } from "@/convex/_generated/dataModel";

/** The Vehicles list's filters, saved views and the filters a link may ask for. */
export type AgingFilter = "ALL" | "0-30" | "31-60" | "61-90" | "90+";
export type VehicleStatus = Doc<"vehicles">["status"];
/** `UNSOLD`: not sold and not archived. `LONG`: here as long as the server calls long, or longer. */
export type VehicleStatusFilter = "ALL" | "UNSOLD" | "LONG" | VehicleStatus;
export type VehicleView = "table" | "cards";

export const VEHICLE_VIEW_OPTIONS = ["table", "cards"] as const;
export const VEHICLE_STATUS_FILTERS = new Set<VehicleStatusFilter>([
  "ALL", "UNSOLD", "LONG", "AVAILABLE", "SOURCING", "RESERVED", "SOLD", "IN_INSPECTION", "IN_REPAIR", "ARCHIVED",
]);
const VEHICLE_AGING_FILTERS = new Set<AgingFilter>(["ALL", "0-30", "31-60", "61-90", "90+"]);
const VEHICLE_SORT_KEYS = new Set(["model", "price", "year", "addedDate"]);

export interface VehicleSavedView {
  id: string;
  name: string;
  search: string;
  status: VehicleStatusFilter;
  aging: AgingFilter;
  /** Cars at least this many days old, consigned ones included; views saved before it existed have none. */
  minAgeDays?: number;
  view: VehicleView;
  sortKey?: string;
  sortDir: "asc" | "desc";
}

export function isVehicleSavedView(value: unknown): value is VehicleSavedView {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<VehicleSavedView>;
  return (
    typeof candidate.id === "string" &&
    typeof candidate.name === "string" &&
    typeof candidate.search === "string" &&
    !!candidate.status && VEHICLE_STATUS_FILTERS.has(candidate.status) &&
    !!candidate.aging && VEHICLE_AGING_FILTERS.has(candidate.aging) &&
    (candidate.minAgeDays === undefined || (Number.isSafeInteger(candidate.minAgeDays) && candidate.minAgeDays >= 0)) &&
    (candidate.view === "table" || candidate.view === "cards") &&
    (candidate.sortKey === undefined || VEHICLE_SORT_KEYS.has(candidate.sortKey)) &&
    (candidate.sortDir === "asc" || candidate.sortDir === "desc")
  );
}

export type VehicleListLink = {
  status: VehicleStatusFilter;
  minAgeDays: number | null;
  oldestFirst: boolean;
};

/**
 * The view `?status=&sort=oldest&minAge=` asks for. Each value is checked on its
 * own, and one the page does not know is ignored, so a link can narrow the list
 * but never break it.
 */
export function readVehicleListLink(params: Pick<URLSearchParams, "get">): VehicleListLink {
  const status = [...VEHICLE_STATUS_FILTERS].find((known) => known === params.get("status"));
  const minAge = params.get("minAge");
  return {
    status: status ?? "ALL",
    minAgeDays: minAge !== null && /^\d{1,4}$/.test(minAge) ? Number(minAge) : null,
    oldestFirst: params.get("sort") === "oldest",
  };
}
