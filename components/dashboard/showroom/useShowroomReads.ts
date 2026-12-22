import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { AgingStockData, PaymentsData, QuietLeadsData, Read, SoldCarsData, WaitingDealsData } from "./types";
import { refreshKeyDay } from "./useShowroomClock";

type DatedName = "sold" | "leads" | "stock";
type ReadName = DatedName | "waiting" | "payments";
type Tries = Readonly<Partial<Record<ReadName, string>>>;
/** A read whose subscription is dropped for now, with the failure that started it when it was an automatic try. */
type Pause = Readonly<{ name: ReadName; failure?: Error }>;

/** How long a failed read waits before it is asked again by itself, once. */
const AUTO_RETRY_MS = 2000;
/** The names the boundary reports each failed read under (see ReadFailure). */
const WIDGETS: Readonly<Record<ReadName, string>> = {
  sold: "dashboard-sold-cars",
  waiting: "dashboard-waiting-deals",
  leads: "dashboard-quiet-leads",
  stock: "dashboard-aging-stock",
  payments: "dashboard-customer-payments",
};
const READ_NAMES = Object.keys(WIDGETS) as ReadName[];

export type ShowroomAccess = Readonly<{ sales: boolean; leads: boolean; vehicles: boolean; finance: boolean }>;

/** The three reads that take a refresh key, asked again whenever it changes. */
const dated = (name: DatedName, refreshKey: number) => `${name}:${refreshKey}`;

/**
 * The dashboard's five reads, each asked for only by someone who may see it.
 *
 * `useQueries` hands an error back as a value where `useQuery` throws it during
 * render, so one failed read leaves the others standing and "nothing to do" can
 * never be said while one of them is missing (the same choice as
 * components/applications/cockpit/useClosingReadiness.ts).
 *
 * A new `refreshKey` makes the server look at its calendar again. Until every
 * answer for it has arrived the previous subscriptions stay open and on screen,
 * so the page rolls over without flashing its skeleton.
 *
 * A read that fails is reported and asked again once by itself. It counts as
 * loading until that second answer; only a second failure is shown. An answer or
 * a new key gives the automatic try back, so a lasting error never loops.
 */
export function useShowroomReads(
  orgId: Id<"organizations">,
  access: ShowroomAccess,
  { refreshKey, paymentsKey }: Readonly<{ refreshKey: number; paymentsKey: number }>,
) {
  const { sales, leads, vehicles, finance } = access;
  const [paused, setPaused] = useState<readonly Pause[]>([]);
  const timers = useRef(new Map<Pause, ReturnType<typeof setTimeout>>());
  const [settledKey, setSettledKey] = useState(refreshKey);
  /** The key payments were last asked for under. */
  const [askedKey, setAskedKey] = useState(paymentsKey);
  const [heldPayments, setHeldPayments] = useState<{ orgId: string; key: number; data: PaymentsData } | null>(null);
  /** The key under which each read has used its one automatic try. */
  const [tried, setTried] = useState<Tries>({});
  // Convex keeps a result while anything subscribes to it, so a read is asked
  // again by dropping its subscription: for one turn, or for a while after a failure.
  const askAgain = (name: ReadName, failure?: Error) => setPaused((pauses) => [...pauses, { name, failure }]);
  useEffect(() => {
    for (const pause of paused) {
      if (timers.current.has(pause)) continue;
      if (pause.failure) reportWidgetError(WIDGETS[pause.name], pause.failure);
      const resume = () => {
        timers.current.delete(pause);
        setPaused((pauses) => pauses.filter((other) => other !== pause));
      };
      timers.current.set(pause, setTimeout(resume, pause.failure ? AUTO_RETRY_MS : 0));
    }
  }, [paused]);
  useEffect(() => {
    const running = timers.current;
    return () => {
      running.forEach((timer) => clearTimeout(timer));
      running.clear();
    };
  }, []);
  const isPaused = (name: ReadName) => paused.some((pause) => pause.name === name);
  const queries = useMemo((): RequestForQueries => {
    const requests: RequestForQueries = {};
    const asks = (name: ReadName, allowed: boolean) => allowed && !paused.some((pause) => pause.name === name);
    if (asks("waiting", sales)) requests.waiting = { query: api.dashboardShowroom.waitingDeals, args: { orgId } };
    if (asks("payments", finance)) requests.payments = { query: api.dashboard.todayForRole, args: { orgId } };
    for (const key of new Set([settledKey, refreshKey])) {
      const args = { orgId, refreshKey: key };
      if (asks("sold", sales)) requests[dated("sold", key)] = { query: api.dashboardShowroom.soldCars, args };
      if (asks("leads", leads)) requests[dated("leads", key)] = { query: api.dashboardShowroom.quietLeads, args };
      if (asks("stock", vehicles)) requests[dated("stock", key)] = { query: api.dashboardShowroom.agingStock, args };
    }
    return requests;
  }, [orgId, sales, leads, vehicles, finance, paused, settledKey, refreshKey]);
  const results = useQueries(queries);

  const arrived = (["sold", "leads", "stock"] as const).every((name) => {
    const id = dated(name, refreshKey);
    return !isPaused(name) && (!(id in queries) || results[id] !== undefined);
  });
  if (settledKey !== refreshKey && arrived) setSettledKey(refreshKey);

  // Asked again, Convex's OptimisticQueryResults first repeats the old object, and
  // RemoteQuerySet decodes each server answer into a new one: the same object is no
  // answer yet. (A failure needs no such check: it can never read as nothing owed.)
  const payments: PaymentsData | Error | undefined =
    results.payments === heldPayments?.data ? undefined : results.payments;

  // `todayForRole` reads the clock but takes no key, so it is asked again instead,
  // late enough (see useShowroomClock) that the server works it out afresh.
  if (askedKey !== paymentsKey) {
    if (payments instanceof Error) setHeldPayments(null);
    else if (payments) setHeldPayments({ orgId, key: askedKey, data: payments });
    setAskedKey(paymentsKey);
    // One that had failed is asked again below: the new key gives it back its automatic try.
    if (!(payments instanceof Error)) askAgain("payments");
  }

  // A busy server can miss Convex's one-second limit once. The subscription stays
  // dropped for the whole wait, so the old failure is gone when it is asked again.
  const tryKey = (name: ReadName) => `${orgId}:${name === "payments" ? askedKey : refreshKey}`;
  const current: Record<ReadName, unknown> = {
    sold: results[dated("sold", refreshKey)],
    leads: results[dated("leads", refreshKey)],
    stock: results[dated("stock", refreshKey)],
    waiting: results.waiting,
    payments,
  };
  for (const name of READ_NAMES) {
    const result = current[name];
    if (result instanceof Error && tried[name] !== tryKey(name)) {
      setTried((tries) => ({ ...tries, [name]: tryKey(name) }));
      askAgain(name, result);
    } else if (result !== undefined && !(result instanceof Error) && tried[name] !== undefined) {
      setTried((tries) => ({ ...tries, [name]: undefined }));
    }
  }

  const latest = (name: DatedName) => results[dated(name, refreshKey)] ?? results[dated(name, settledKey)];

  function read<T>(name: ReadName, allowed: boolean, result: T | Error | undefined): Read<T> {
    if (!allowed) return { state: "off" };
    if (result === undefined) return { state: "loading" };
    if (result instanceof Error && tried[name] !== tryKey(name)) return { state: "loading" };
    if (result instanceof Error) {
      const retry = () => {
        if (name === "payments") setHeldPayments(null);
        askAgain(name);
      };
      return { state: "failed", error: result, retry };
    }
    return { state: "ready", data: result };
  }

  /** The last answer stands in for the next one within a day. What was late or due yesterday says nothing about today. */
  function readPayments(): Read<PaymentsData> {
    const askedToday = (key: number) => refreshKeyDay(key) === refreshKeyDay(refreshKey);
    const fresh = read<PaymentsData>("payments", finance, payments);
    if (fresh.state === "off") return fresh;
    if (!askedToday(askedKey)) return { state: "loading" };
    return fresh.state === "loading" && heldPayments?.orgId === orgId && askedToday(heldPayments.key)
      ? { state: "ready", data: heldPayments.data }
      : fresh;
  }

  return {
    sold: read<SoldCarsData>("sold", sales, latest("sold")),
    waiting: read<WaitingDealsData>("waiting", sales, results.waiting),
    leads: read<QuietLeadsData>("leads", leads, latest("leads")),
    stock: read<AgingStockData>("stock", vehicles, latest("stock")),
    payments: readPayments(),
  };
}
