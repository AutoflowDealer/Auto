import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { CarTone } from "@/components/page-kit/CarShape";
import type { AgingFilter, VehicleSavedView, VehicleStatus, VehicleStatusFilter } from "@/components/vehicles/vehicleListView";

/** What the list knows about cars, and how it sorts, narrows and counts them. No React here. */
export type LotCar = FunctionReturnType<typeof api.vehicles.list>["page"][number];
export type LotCounts = FunctionReturnType<typeof api.vehicleStock.counts>;
type StockAnswer = FunctionReturnType<typeof api.vehicleStock.rows>;
export type CarFacts = StockAnswer["cars"][number];

/**
 * What the server said about one car's days, last price and requests. `unknown` is a failed read,
 * or a car the server says it did not read: it is shown as "could not check", never as nothing.
 */
export type Fact = { state: "loading" } | { state: "unknown" } | { state: "known"; facts: CarFacts };
export type FactOf = (car: LotCar) => Fact;

const DAY_MS = 86_400_000;
/** The most ids one `vehicleStock.rows` request may carry. The server refuses more. */
export const FACTS_AT_ONCE = 100;

export const isOver = (car: Pick<LotCar, "status">) => car.status === "SOLD" || car.status === "ARCHIVED";

/** The same words the server counts by (convex/vehicleStock.ts), so the list can tell when it holds every car here. */
export const isOnOrder = (car: Pick<LotCar, "status" | "sourceType" | "arrivedAt" | "preHoldStatus">) =>
  car.sourceType === "SOURCED" && car.arrivedAt === undefined && (car.status === "SOURCING" || car.preHoldStatus === "SOURCING");
export const isHere = (car: LotCar) => !isOver(car) && !isOnOrder(car);

export const addedAt = (car: LotCar) => car.createdAt ?? car._creationTime;
export const daysSinceAdded = (car: LotCar, now: number) => Math.max(0, Math.floor((now - addedAt(car)) / DAY_MS));

/** The day the car's time here is counted from, or the day it was added while that is not known. */
function since(car: LotCar, factOf: FactOf): number {
  const fact = factOf(car);
  return (fact.state === "known" && fact.facts.stock?.since) || addedAt(car);
}

export const daysHere = (fact: Fact): number | null => (fact.state === "known" ? (fact.facts.stock?.days ?? null) : null);

/** Every car's facts are in, whatever they say. */
export const allKnown = (cars: readonly LotCar[], factOf: FactOf) => cars.every((car) => factOf(car).state === "known");

export function toneOf(car: LotCar, fact: Fact, longDays: number): CarTone {
  if (isOver(car)) return "idle";
  if (isOnOrder(car)) return "outline";
  if ((daysHere(fact) ?? 0) >= longDays) return "late";
  return car.status === "RESERVED" ? "waiting" : "sold";
}

export const SORTS = ["addedDate:asc", "addedDate:desc", "price:desc", "price:asc", "model:asc"] as const;
/** `year` and `model:desc` are not offered any more; a view saved with one still opens in its order. */
export type LotSort = (typeof SORTS)[number] | "model:desc" | "year:asc" | "year:desc";
export const OLDEST_FIRST: LotSort = "addedDate:asc";
export const NEWEST_FIRST: LotSort = "addedDate:desc";
const EVERY_SORT: readonly LotSort[] = [...SORTS, "model:desc", "year:asc", "year:desc"];

export type LotFilters = Readonly<{
  search: string;
  status: VehicleStatusFilter;
  aging: AgingFilter;
  minAgeDays: number | null;
  sort: LotSort;
}>;
export const NO_FILTERS: LotFilters = { search: "", status: "UNSOLD", aging: "ALL", minAgeDays: null, sort: OLDEST_FIRST };

/** A view saved before the order was always written down had none, which meant the newest first. */
export const filtersOfView = (view: VehicleSavedView): LotFilters => ({
  search: view.search,
  status: view.status,
  aging: view.aging,
  minAgeDays: view.minAgeDays ?? null,
  sort: EVERY_SORT.find((sort) => sort === `${view.sortKey ?? ""}:${view.sortDir}`) ?? NEWEST_FIRST,
});

const bucketOf = (days: number): AgingFilter => {
  if (days <= 30) return "0-30";
  if (days <= 60) return "31-60";
  return days <= 90 ? "61-90" : "90+";
};

type Seen = Readonly<{ factOf: FactOf; now: number; longDays: number }>;

export function hasStatus(car: LotCar, status: VehicleStatusFilter, { factOf, longDays }: Pick<Seen, "factOf" | "longDays">): boolean {
  if (status === "ALL") return true;
  if (status === "UNSOLD") return !isOver(car);
  if (status === "LONG") return !isOver(car) && (daysHere(factOf(car)) ?? -1) >= longDays;
  return car.status === status;
}

/** The dashboard links to available stock. Other saved views retain their original entry-date filter. */
export const usesAvailableStockAge = (filters: LotFilters) => filters.status === "AVAILABLE" && filters.minAgeDays !== null;

function matches(car: LotCar, filters: LotFilters, seen: Seen): boolean {
  if (!hasStatus(car, filters.status, seen)) return false;
  const days = daysSinceAdded(car, seen.now);
  if (filters.aging !== "ALL" && (car.sourceType === "SOURCED" || bucketOf(days) !== filters.aging)) return false;
  if (filters.minAgeDays !== null) {
    const age = usesAvailableStockAge(filters) ? daysHere(seen.factOf(car)) : days;
    if (age === null || age < filters.minAgeDays) return false;
  }
  const words = filters.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [car.vin, car.make, car.model, car.trim, car.color, car.year, car.notes].filter(Boolean).join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}

const nameOf = (car: LotCar) => `${car.make} ${car.model}`;

export function lotList(cars: readonly LotCar[], filters: LotFilters, seen: Seen): LotCar[] {
  const orders: Record<LotSort, (a: LotCar, b: LotCar) => number> = {
    "addedDate:asc": (a, b) => since(a, seen.factOf) - since(b, seen.factOf),
    "addedDate:desc": (a, b) => since(b, seen.factOf) - since(a, seen.factOf),
    "price:desc": (a, b) => b.sellingPrice - a.sellingPrice,
    "price:asc": (a, b) => a.sellingPrice - b.sellingPrice,
    "model:asc": (a, b) => nameOf(a).localeCompare(nameOf(b)),
    "model:desc": (a, b) => nameOf(b).localeCompare(nameOf(a)),
    "year:asc": (a, b) => a.year - b.year,
    "year:desc": (a, b) => b.year - a.year,
  };
  return cars.filter((car) => matches(car, filters, seen)).sort(orders[filters.sort]);
}

/** Choices that hold only cars here: every match is in once every car here is. */
const HERE_ONLY = new Set<VehicleStatusFilter>(["LONG", "AVAILABLE", "RESERVED", "IN_INSPECTION", "IN_REPAIR"]);
/** The list also stops at every car here for UNSOLD, though a car on order may still be further back. */
const STOPS_AT_HERE = new Set<VehicleStatusFilter>([...HERE_ONLY, "UNSOLD"]);

/** Whether every car a status can hold is loaded, so that counting the loaded ones is exact. */
export const holdsEvery = (status: VehicleStatusFilter, { allRead, allHere }: Readonly<{ allRead: boolean; allHere: boolean }>) =>
  allRead || (allHere && HERE_ONLY.has(status));

/**
 * Whether more pages must be read before the list can be believed. Cars arrive newest first, so the oldest,
 * which matter most, come last. It stops as soon as every car here is in: sold cars, which only ever grow
 * in number, are read when somebody asks for them.
 */
export function needsMore({ filters, allHere, counted, linked }: Readonly<{
  filters: LotFilters;
  /** Every car here is loaded, by the server's count. */
  allHere: boolean;
  /** The server's count is in, so it can say when to stop. */
  counted: boolean;
  /** A link names one car: looking for it is another reader's work. */
  linked: boolean;
}>): boolean {
  if (filters.status === "ALL" ? !linked : !STOPS_AT_HERE.has(filters.status)) return true;
  if (allHere) return false;
  const narrowed =
    filters.search.trim() !== "" ||
    filters.aging !== "ALL" ||
    filters.minAgeDays !== null ||
    (filters.status !== "UNSOLD" && filters.status !== "ALL") ||
    (filters.sort !== OLDEST_FIRST && filters.sort !== NEWEST_FIRST);
  return narrowed || (counted && !linked);
}

/** Whether every car here is among the loaded ones. A held car on order counts in `reserved` only. */
export function holdsEveryCarHere(cars: readonly LotCar[], counts: LotCounts | null): boolean {
  if (!counts?.complete) return false;
  const reserved = cars.filter(({ status }) => status === "RESERVED").length;
  return cars.filter(isHere).length >= counts.inStock && reserved >= counts.reserved;
}

/** The sum of the asking prices, or null when one of them has none: a sum without it would mislead. */
export function askingTotal(cars: readonly LotCar[]): number | null {
  return cars.length > 0 && cars.every((car) => car.sellingPrice > 0) ? cars.reduce((sum, car) => sum + car.sellingPrice, 0) : null;
}

/** What a car still lacks. Its cost is looked at only for someone who may see it: for others it is not even sent. */
export function missingOn(car: LotCar, canViewCost: boolean): ("LotMissingVin" | "LotMissingPhotos" | "LotMissingCost")[] {
  if (isOver(car)) return [];
  const cost = car.sourceType === "SOURCED" ? car.sourceCost : car.purchasePrice;
  return [
    ...(car.vin ? [] : (["LotMissingVin"] as const)),
    ...(car.imageUrls?.some(Boolean) ? [] : (["LotMissingPhotos"] as const)),
    ...(canViewCost && car.status !== "SOURCING" && !(cost != null && cost > 0) ? (["LotMissingCost"] as const) : []),
  ];
}

export const STATUS_CHOICES = ["AVAILABLE", "SOURCING", "RESERVED", "SOLD", "IN_INSPECTION", "IN_REPAIR"] as const satisfies readonly VehicleStatus[];
export type StatusChoice = (typeof STATUS_CHOICES)[number];

const cell = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`;

/** The chosen cars as a file for a spreadsheet. It holds nothing about what a car cost. */
export function carsAsCsv(cars: readonly LotCar[], headers: readonly string[], statusName: (status: string) => string, now: number): string {
  const rows = cars.map((car) => [
    car.vin ?? "", car.year, car.make, car.model, car.trim ?? "", statusName(car.status), car.sellingPrice, daysSinceAdded(car, now),
  ]);
  return [headers, ...rows].map((row) => row.map(cell).join(",")).join("\n");
}
