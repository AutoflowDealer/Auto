import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { AgingStockData, PaymentsData, QuietLeadsData, Read, SoldCarsData, WaitingDealsData } from "./types";
import { refreshKeyDay } from "./useShowroomClock";

type DatedName = "sold" | "leads" | "stock";
type ReadName = DatedName | "waiting" | "payments";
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
 */
export function useShowroomReads(
  orgId: Id<"organizations">,
  access: ShowroomAccess,
  { refreshKey, paymentsKey }: Readonly<{ refreshKey: number; paymentsKey: number }>,
) {
  const { sales, leads, vehicles, finance } = access;
  const [paused, setPaused] = useState<readonly ReadName[]>([]);
  const [settledKey, setSettledKey] = useState(refreshKey);
  /** The key payments were last asked for under. */
  const [askedKey, setAskedKey] = useState(paymentsKey);
  const [heldPayments, setHeldPayments] = useState<{ orgId: string; key: number; data: PaymentsData } | null>(null);
  // Convex keeps a result while anything subscribes to it, so a read is asked
  // again by dropping its subscription for one turn.
  const askAgain = (name: ReadName) => setPaused((names) => [...names, name]);
  useEffect(() => {
    if (paused.length === 0) return;
    const timer = setTimeout(() => setPaused([]), 0);
    return () => clearTimeout(timer);
  }, [paused]);
  const queries = useMemo((): RequestForQueries => {
    const requests: RequestForQueries = {};
    const asks = (name: ReadName, allowed: boolean) => allowed && !paused.includes(name);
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
    return !paused.includes(name) && (!(id in queries) || results[id] !== undefined);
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
    askAgain("payments");
  }

  const latest = (name: DatedName) => results[dated(name, refreshKey)] ?? results[dated(name, settledKey)];

  function read<T>(name: ReadName, allowed: boolean, result: T | Error | undefined): Read<T> {
    if (!allowed) return { state: "off" };
    if (result === undefined) return { state: "loading" };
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
