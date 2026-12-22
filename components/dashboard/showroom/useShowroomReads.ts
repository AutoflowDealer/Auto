import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { AgingStockData, PaymentsData, QuietLeadsData, Read, SoldCarsData, WaitingDealsData } from "./types";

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
export function useShowroomReads(orgId: Id<"organizations">, access: ShowroomAccess, refreshKey: number) {
  const { sales, leads, vehicles, finance } = access;
  const [paused, setPaused] = useState<ReadName | null>(null);
  const [settledKey, setSettledKey] = useState(refreshKey);
  const queries = useMemo((): RequestForQueries => {
    const requests: RequestForQueries = {};
    if (sales && paused !== "waiting") requests.waiting = { query: api.dashboardShowroom.waitingDeals, args: { orgId } };
    if (finance && paused !== "payments") requests.payments = { query: api.dashboard.todayForRole, args: { orgId } };
    for (const key of new Set([settledKey, refreshKey])) {
      const args = { orgId, refreshKey: key };
      if (sales && paused !== "sold") requests[dated("sold", key)] = { query: api.dashboardShowroom.soldCars, args };
      if (leads && paused !== "leads") requests[dated("leads", key)] = { query: api.dashboardShowroom.quietLeads, args };
      if (vehicles && paused !== "stock") requests[dated("stock", key)] = { query: api.dashboardShowroom.agingStock, args };
    }
    return requests;
  }, [orgId, sales, leads, vehicles, finance, paused, settledKey, refreshKey]);
  const results = useQueries(queries);

  const arrived = (["sold", "leads", "stock"] as const).every((name) => {
    const id = dated(name, refreshKey);
    return !(id in queries) || results[id] !== undefined;
  });
  if (settledKey !== refreshKey && paused === null && arrived) setSettledKey(refreshKey);

  function read<T>(name: ReadName, allowed: boolean): Read<T> {
    if (!allowed) return { state: "off" };
    const result: T | Error | undefined =
      name === "waiting" || name === "payments"
        ? results[name]
        : (results[dated(name, refreshKey)] ?? results[dated(name, settledKey)]);
    if (result === undefined) return { state: "loading" };
    if (result instanceof Error) {
      const retry = () => {
        // Convex keeps a failed result while anything subscribes to it, so the
        // subscription is dropped for one turn and then asked for again.
        setPaused(name);
        setTimeout(() => setPaused(null), 0);
      };
      return { state: "failed", error: result, retry };
    }
    return { state: "ready", data: result };
  }

  return {
    sold: read<SoldCarsData>("sold", sales),
    waiting: read<WaitingDealsData>("waiting", sales),
    leads: read<QuietLeadsData>("leads", leads),
    stock: read<AgingStockData>("stock", vehicles),
    payments: read<PaymentsData>("payments", finance),
  };
}
