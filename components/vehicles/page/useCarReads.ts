import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import type { Read } from "@/components/vehicles/list/useLotReads";

type OrgId = Id<"organizations">;

export type CarRow = NonNullable<FunctionReturnType<typeof api.vehicleLinks.getSupplierTarget>>;
export type CarRelations = FunctionReturnType<typeof api.vehicles.getRelations>;
export type CarHolds = FunctionReturnType<typeof api.vehicles.getReservationHistory>;
export type CarHoldRow = CarHolds[number];
export type CarDeposits = FunctionReturnType<typeof api.deposits.listByVehicle>;
export type CarPrices = FunctionReturnType<typeof api.vehicles.getPricingHistory>;

/** What the server says about a car of another dealership. A wrong id and a removed car come back as null. */
const NOT_HERE = new Set(["Record not found in this organization.", "Vehicle not found in this organization."]);
const isNotHere = (error: Error) => error instanceof ConvexError && typeof error.data === "string" && NOT_HERE.has(error.data);

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;
function useLetGo<Name extends string>() {
  const [letGo, setLetGo] = useState<Name | null>(null);
  useEffect(() => {
    if (letGo === null) return;
    const timer = setTimeout(() => setLetGo(null), LET_GO_MS);
    return () => clearTimeout(timer);
  }, [letGo]);
  return [letGo, setLetGo] as const;
}

function useReport(name: string, failure: string | null) {
  useEffect(() => {
    if (failure !== null) reportWidgetError(name, new Error(failure));
  }, [name, failure]);
}

/**
 * The car the address names. `useQueries` hands a failure back as a value, where `useQuery` would throw it, so a car
 * that is not here and a read that failed can be told apart.
 */
export function useCarRead(orgId: OrgId, linkValue: string): Read<CarRow> | { state: "gone" } {
  const [letGo, setLetGo] = useLetGo<"car">();
  const queries = useMemo(
    (): RequestForQueries => (letGo ? {} : { car: { query: api.vehicleLinks.getSupplierTarget, args: { orgId, linkValue } } }),
    [orgId, linkValue, letGo],
  );
  const answer: CarRow | null | Error | undefined = useQueries(queries).car;
  const gone = answer === null || (answer instanceof Error && isNotHere(answer));
  useReport("vehicle-page", answer instanceof Error && !gone ? answer.message : null);
  if (gone) return { state: "gone" };
  if (answer instanceof Error) return { state: "failed", retry: () => setLetGo("car") };
  return answer ? { state: "ready", data: answer } : { state: "loading" };
}

type PartName = "relations" | "holds" | "deposits" | "prices";
/** A part of the car. One that this person may not see is never asked for. */
export type PartRead<T> = Read<T> | Readonly<{ state: "refused" }>;
export type CarParts = Readonly<{
  relations: PartRead<CarRelations>;
  holds: PartRead<CarHolds>;
  deposits: PartRead<CarDeposits>;
  prices: PartRead<CarPrices>;
}>;
/** Which parts any row of the page may use. The deposits show to everyone who may open the car. */
export type PartAccess = Readonly<{ relations: boolean; holds: boolean; prices: boolean }>;

/** What belongs to the car. One that fails says so in its own place, and the rest of the page stands. */
export function useCarParts(orgId: OrgId, vehicleId: Id<"vehicles">, may: PartAccess): CarParts {
  const [letGo, setLetGo] = useLetGo<PartName>();
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(may.relations && letGo !== "relations" ? { relations: { query: api.vehicles.getRelations, args: { orgId, vehicleId } } } : {}),
      ...(may.holds && letGo !== "holds" ? { holds: { query: api.vehicles.getReservationHistory, args: { orgId, vehicleId } } } : {}),
      ...(letGo !== "deposits" ? { deposits: { query: api.deposits.listByVehicle, args: { orgId, vehicleId } } } : {}),
      ...(may.prices && letGo !== "prices" ? { prices: { query: api.vehicles.getPricingHistory, args: { orgId, vehicleId } } } : {}),
    }),
    [orgId, vehicleId, may.relations, may.holds, may.prices, letGo],
  );
  const answers = useQueries(queries);
  const relations: CarRelations | Error | undefined = answers.relations;
  const holds: CarHolds | Error | undefined = answers.holds;
  const deposits: CarDeposits | Error | undefined = answers.deposits;
  const prices: CarPrices | Error | undefined = answers.prices;
  const failed = [relations, holds, deposits, prices].find((answer): answer is Error => answer instanceof Error);
  useReport("vehicle-page-parts", failed ? failed.message : null);
  const readOf = useCallback(
    <T,>(name: PartName, answer: T | Error | undefined): Read<T> => {
      if (answer instanceof Error) return { state: "failed", retry: () => setLetGo(name) };
      return answer === undefined ? { state: "loading" } : { state: "ready", data: answer };
    },
    [setLetGo],
  );
  return {
    relations: may.relations ? readOf("relations", relations) : { state: "refused" },
    holds: may.holds ? readOf("holds", holds) : { state: "refused" },
    deposits: readOf("deposits", deposits),
    prices: may.prices ? readOf("prices", prices) : { state: "refused" },
  };
}
