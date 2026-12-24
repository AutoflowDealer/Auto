import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { calendarDateInTimeZone } from "@/lib/orgBusinessDay";
import { isOver, type CarFacts, type Fact, type FactOf, type LotCar, type LotCounts } from "./lotView";
import { useStockFacts } from "./useStockFacts";

type OrgId = Id<"organizations">;

/** A read's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> = { state: "loading" } | { state: "failed"; retry: () => void } | { state: "ready"; data: T };

/** What a person may do with cars. Each is checked again by the server. */
export type LotAccess = Readonly<{
  create: boolean;
  askCreate: boolean;
  edit: boolean;
  askEdit: boolean;
  remove: boolean;
  cost: boolean;
}>;

export type LotSaid = Wording & Readonly<{ now: number; timeZone: string; currency: string }>;
export type LotPage = Readonly<{ orgId: OrgId; access: LotAccess; said: LotSaid }>;

const MINUTE_MS = 60_000;

/** The present, looked at again every minute and whenever somebody comes back to the page. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const look = () => setNow(Date.now());
    const timer = setInterval(look, MINUTE_MS);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
  return now;
}

/** One number for the dealership's day: a new day asks the server for its day counts again. */
function dayNumber(timeZone: string, now: number): number {
  const { year, month, day } = calendarDateInTimeZone(timeZone, now);
  return year * 10_000 + month * 100 + day;
}

/** The day the reads are for, and the number they carry. The server ignores it, so another number is simply another try. */
export function useReadTurn({ timeZone, now }: LotSaid) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((count) => count + 1), []);
  const day = dayNumber(timeZone, now);
  return { day, refreshKey: day * 100 + (attempt % 100), retry };
}
type ReadTurn = ReturnType<typeof useReadTurn>;

/** The server's count over the whole lot. It stays in view during another try, but never passes for a new day's count. */
export function useLotCounts(orgId: OrgId, { day, refreshKey, retry }: ReadTurn): Read<LotCounts> {
  const queries = useMemo(
    (): RequestForQueries => ({ counts: { query: api.vehicleStock.counts, args: { orgId, refreshKey } } }),
    [orgId, refreshKey],
  );
  const answer: LotCounts | Error | undefined = useQueries(queries).counts;
  const failure = answer instanceof Error ? answer.message : null;
  const [held, setHeld] = useState<{ day: number; data: LotCounts } | null>(null);
  if (answer && !(answer instanceof Error) && (answer !== held?.data || day !== held.day)) setHeld({ day, data: answer });
  useEffect(() => {
    if (failure !== null) reportWidgetError("vehicle-counts", new Error(failure));
  }, [failure]);
  if (failure !== null) return { state: "failed", retry };
  const data = answer instanceof Error ? null : (answer ?? (held?.day === day ? held.data : null));
  return data ? { state: "ready", data } : { state: "loading" };
}

type StockAnswer = FunctionReturnType<typeof api.vehicleStock.rows>;
type Lot = ReturnType<typeof useStockFacts>[number];
type Held = Readonly<{ day: number; seen: readonly unknown[]; facts: ReadonlyMap<string, Fact>; waitingUnsure: boolean }>;

const LOADING: Fact = { state: "loading" };
const UNKNOWN: Fact = { state: "unknown" };
/** A failure is a new object on every look, so it is told apart by this mark. */
const FAILED = "failed";
const markOf = ({ answer }: Lot) => (answer instanceof Error ? FAILED : answer);

/** What is known after these answers. A car already known stays so while its next answer is on its way. */
export function mergeFacts(before: ReadonlyMap<string, Fact>, lots: readonly Lot[]): ReadonlyMap<string, Fact> {
  const facts = new Map(before);
  for (const { asked, answer } of lots) {
    if (answer === undefined) {
      for (const id of asked) if (facts.get(id)?.state === "unknown") facts.delete(id);
      continue;
    }
    // A car the server did not read, or left out, was not answered: that is not the same as "nothing to say".
    const cars = answer instanceof Error ? [] : (answer as StockAnswer).cars;
    const answered = new Map<string, CarFacts>(cars.map((car) => [car.vehicleId, car]));
    for (const id of asked) {
      const found = answered.get(id);
      facts.set(id, found ? { state: "known", facts: found } : UNKNOWN);
    }
  }
  return facts;
}

/** Days here, last price and waiting requests of the loaded cars. Sold and archived cars need none of it. */
export function useLotFacts(orgId: OrgId, cars: readonly LotCar[], { day, refreshKey }: ReadTurn) {
  const ids = useMemo(() => cars.filter((car) => !isOver(car)).map(({ _id }) => _id), [cars]);
  const lots = useStockFacts(orgId, ids, refreshKey);
  const [held, setHeld] = useState<Held>({ day, seen: [], facts: new Map(), waitingUnsure: false });
  // Set while rendering, as React documents for what follows from an earlier render: rows never blink empty.
  const seen = lots.flatMap((lot) => [lot.asked, markOf(lot)]);
  if (day !== held.day || seen.length !== held.seen.length || seen.some((one, index) => one !== held.seen[index])) {
    const answers = lots.map(({ answer }) => answer).filter((answer) => answer !== undefined && !(answer instanceof Error));
    // Days here are counted by the day, so yesterday's are not carried into today.
    const sameDay = day === held.day;
    setHeld({
      day,
      seen,
      facts: mergeFacts(sameDay ? held.facts : new Map(), lots),
      waitingUnsure: answers.length > 0 ? answers.some((answer) => !(answer as StockAnswer).waitingComplete) : sameDay && held.waitingUnsure,
    });
  }
  const failure = lots.map(({ answer }) => answer).find((answer): answer is Error => answer instanceof Error)?.message ?? null;
  useEffect(() => {
    if (failure !== null) reportWidgetError("vehicle-facts", new Error(failure));
  }, [failure]);
  const { facts, waitingUnsure } = held;
  const factOf: FactOf = useCallback((car) => facts.get(car._id) ?? LOADING, [facts]);
  return { factOf, waitingUnsure };
}

export type StatusRequest = FunctionReturnType<typeof api.vehicleRequests.listPending>[number];
export type EditRequest = FunctionReturnType<typeof api.vehicleEdits.listPending>[number];
export type LotRequestsRead = Read<Readonly<{ statuses: readonly StatusRequest[]; edits: readonly EditRequest[] }>>;

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** The requests that wait for an answer, for someone who may give one. Null for everybody else: nothing is asked. */
export function useLotRequests(orgId: OrgId, approver: boolean): LotRequestsRead | null {
  const [letGo, setLetGo] = useState(false);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(approver && !letGo ? { statuses: { query: api.vehicleRequests.listPending, args: { orgId } } } : {}),
      ...(approver && !letGo ? { edits: { query: api.vehicleEdits.listPending, args: { orgId } } } : {}),
    }),
    [orgId, approver, letGo],
  );
  const answers = useQueries(queries);
  const statuses: readonly StatusRequest[] | Error | undefined = answers.statuses;
  const edits: readonly EditRequest[] | Error | undefined = answers.edits;
  const failed = [statuses, edits].find((answer): answer is Error => answer instanceof Error);
  const failure = failed ? failed.message : null;
  useEffect(() => {
    if (failure !== null) reportWidgetError("vehicle-requests", new Error(failure));
  }, [failure]);
  if (!approver) return null;
  if (statuses instanceof Error || edits instanceof Error) {
    return {
      state: "failed",
      retry: () => {
        setLetGo(true);
        setTimeout(() => setLetGo(false), LET_GO_MS);
      },
    };
  }
  return statuses && edits ? { state: "ready", data: { statuses, edits } } : { state: "loading" };
}
