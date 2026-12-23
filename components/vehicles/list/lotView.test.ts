import { expect, test } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import {
  askingTotal,
  carsAsCsv,
  holdsEveryCarHere,
  lotList,
  missingOn,
  needsMore,
  NO_FILTERS,
  toneOf,
  type Fact,
  type LotCar,
  type LotCounts,
  type LotFilters,
} from "./lotView";
import { mergeFacts } from "./useLotReads";
import { chunkIds } from "./useStockFacts";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 22, 7);
const car = (id: string, addedDaysAgo: number, more: object = {}) =>
  ({
    _id: id, _creationTime: NOW - addedDaysAgo * DAY, make: "Make", model: id, year: 2020, status: "AVAILABLE",
    sourceType: "STOCK", sellingPrice: 10_000, vin: `VIN-${id}`, imageUrls: ["photo"], ...more,
  }) as unknown as LotCar;
const known = (vehicleId: string, days: number | null): Fact =>
  ({ state: "known", facts: { vehicleId, stock: days === null ? null : { since: NOW - days * DAY, basis: "ARRIVED", days }, lastPriceChange: null, waiting: [] } }) as unknown as Fact;
const factsOf = (facts: Record<string, Fact>) => (one: LotCar) => facts[one._id] ?? { state: "loading" as const };
const list = (cars: LotCar[], filters: Partial<LotFilters> = {}, facts: Record<string, Fact> = {}) =>
  lotList(cars, { ...NO_FILTERS, ...filters }, { factOf: factsOf(facts), now: NOW, longDays: 60 }).map(({ _id }) => _id as string);
const counts = (facts: Partial<LotCounts> = {}) =>
  ({ inStock: 2, reserved: 0, longInStock: 0, longInStockDays: 60, waitingCars: 0, complete: true, waitingComplete: true, ...facts }) as LotCounts;

test("the oldest car by the day it arrived is first, and sold cars are not in the ordinary list", () => {
  const cars = [car("typed-in-late", 1), car("sold", 90, { status: "SOLD" }), car("early", 50)];
  expect(list(cars, {}, { "typed-in-late": known("typed-in-late", 80), early: known("early", 50) })).toEqual(["typed-in-late", "early"]);
  expect(list(cars, { status: "ALL" })).toContain("sold");
});

test("a car whose days could not be read is never counted as an old one", () => {
  const cars = [car("old", 70), car("unread", 90)];
  const facts: Record<string, Fact> = { old: known("old", 70), unread: { state: "unknown" } };
  expect(list(cars, { status: "LONG" }, facts)).toEqual(["old"]);
  expect(toneOf(cars[1], facts.unread, 60)).toBe("sold");
  expect(toneOf(cars[0], facts.old, 60)).toBe("late");
});

test("every word of a search must be on the car", () => {
  const cars = [car("Tucson", 1, { color: "White" }), car("Sorento", 1, { color: "White" })];
  expect(list(cars, { search: " white tucson " })).toEqual(["Tucson"]);
});

test("ids are asked for in lots the server accepts, each once", () => {
  const ids = Array.from({ length: 230 }, (_, index) => `car${index}`);
  expect(chunkIds([...ids, "car0"]).map(({ length }) => length)).toEqual([100, 100, 30]);
  expect(chunkIds([])).toEqual([]);
});

const ids = (...names: string[]) => names as Id<"vehicles">[];

test("a car the server did not read, or a failed lot, is unknown and never empty", () => {
  const { facts } = known("a", 5) as Extract<Fact, { state: "known" }>;
  const read = mergeFacts(new Map(), [
    { asked: ids("a", "b", "c"), answer: { cars: [facts], notRead: ids("b"), waitingComplete: true } },
    { asked: ids("d"), answer: new Error("down") },
    { asked: ids("e"), answer: undefined },
  ]);
  expect([...read].map(([id, { state }]) => [id, state])).toEqual([["a", "known"], ["b", "unknown"], ["c", "unknown"], ["d", "unknown"]]);
  // Asked again: what was known stays, what failed is on its way.
  const again = mergeFacts(read, [{ asked: ids("a", "d"), answer: undefined }]);
  expect(again.get("a")?.state).toBe("known");
  expect(again.has("d")).toBe(false);
});

test("pages are read until every car here is loaded, and no further", () => {
  const ask = { filters: NO_FILTERS, allHere: false, counted: true, linked: false };
  expect(needsMore(ask)).toBe(true);
  expect(needsMore({ ...ask, allHere: true })).toBe(false);
  expect(needsMore({ ...ask, counted: false })).toBe(false);
  expect(needsMore({ ...ask, allHere: true, filters: { ...NO_FILTERS, status: "SOLD" } })).toBe(true);
  // A link to one car leaves the reading to the reader that looks for it.
  expect(needsMore({ ...ask, linked: true, filters: { ...NO_FILTERS, status: "ALL" } })).toBe(false);
});

test("the list holds every car here only when a complete count says so", () => {
  const cars = [car("a", 1), car("b", 2), car("on-order", 3, { sourceType: "SOURCED", status: "SOURCING" }), car("sold", 9, { status: "SOLD" })];
  expect(holdsEveryCarHere(cars, counts())).toBe(true);
  expect(holdsEveryCarHere(cars, counts({ inStock: 3 }))).toBe(false);
  expect(holdsEveryCarHere(cars, counts({ reserved: 1 }))).toBe(false);
  expect(holdsEveryCarHere(cars, counts({ complete: false }))).toBe(false);
  expect(holdsEveryCarHere(cars, null)).toBe(false);
});

test("prices are added up only when every car has one", () => {
  expect(askingTotal([car("a", 1), car("b", 1)])).toBe(20_000);
  expect(askingTotal([car("a", 1), car("b", 1, { sellingPrice: 0 })])).toBeNull();
  expect(askingTotal([])).toBeNull();
});

test("a missing cost is named only to someone who may see costs", () => {
  const bare = car("a", 1, { vin: undefined, imageUrls: [] });
  expect(missingOn(bare, true)).toEqual(["LotMissingVin", "LotMissingPhotos", "LotMissingCost"]);
  expect(missingOn(bare, false)).toEqual(["LotMissingVin", "LotMissingPhotos"]);
  expect(missingOn(car("b", 1, { sourceType: "SOURCED", sourceCost: 9_000 }), true)).toEqual([]);
});

test("the file of chosen cars holds no cost, and quotes survive", () => {
  const text = carsAsCsv([car("a", 3, { trim: 'the "best"', purchasePrice: 7_123, sourceCost: 6_456 })], ["VIN"], (one) => one, NOW);
  expect(text).toBe('"VIN"\n"VIN-a","2020","Make","a","the ""best""","AVAILABLE","10000","3"');
});
