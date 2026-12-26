import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { AgingStockData, PaymentsData, QuietLeadsData, Read, SoldCarsData, WaitingDealsData } from "./types";
import { refreshKeyDay } from "./useShowroomClock";

/** How long a failed read waits before it is asked again by itself, once. */
const AUTO_RETRY_MS = 2000;
/** The names the boundary reports each failed read under (see ReadFailure). */
const WIDGETS = {
  sold: "dashboard-sold-cars",
  waiting: "dashboard-waiting-deals",
  leads: "dashboard-quiet-leads",
  stock: "dashboard-aging-stock",
  payments: "dashboard-customer-payments",
} as const;
type ReadName = keyof typeof WIDGETS;
const READ_NAMES = Object.keys(WIDGETS) as ReadName[];
/** The three reads that take a refresh key. */
const DATED = ["sold", "leads", "stock"] as const;

/** One request: a read for one dealership under one key. */
const requestId = (orgId: string, name: ReadName, key: number) => `${orgId}:${name}:${key}`;
/**
 * What is known about a request beyond its result: how long its subscription stays
 * dropped, if it is dropped now, and the failure that used up its automatic try.
 */
type Attempt = Readonly<{ name: ReadName; wait: number | null; failure?: Error }>;

export type ShowroomAccess = Readonly<{ sales: boolean; leads: boolean; vehicles: boolean; finance: boolean }>;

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
  { refreshKey, paymentsKey, now }: Readonly<{ refreshKey: number; paymentsKey: number; now: number }>,
) {
  const { sales, leads, vehicles, finance } = access;
  const allowed = { sold: sales, waiting: sales, leads, stock: vehicles, payments: finance };
  // A lead can turn quiet between hourly refreshes. Only renew its subscription.
  const [transition, setTransition] = useState<{ hour: number; minute: number }>();
  const quietKey = transition?.hour === refreshKey ? transition.minute : refreshKey;
  const [{ settledKey, settledQuietKey }, setSettled] = useState({ settledKey: refreshKey, settledQuietKey: quietKey });
  /** The key payments were last asked for under. */
  const [askedKey, setAskedKey] = useState(paymentsKey);
  /** The payments answer from before the last refresh. `failed` once a read has failed since. */
  const [heldPayments, setHeldPayments] = useState<{ orgId: string; key: number; data: PaymentsData; failed: boolean } | null>(null);
  const [attempts, setAttempts] = useState<Readonly<Record<string, Attempt>>>({});
  const attempt = (id: string, next: Attempt) => setAttempts((all) => ({ ...all, [id]: next }));

  // Convex keeps a result while anything subscribes to it, so a request is asked
  // again by dropping its subscription: for one turn, or for a while after a failure.
  // A timer belongs to one attempt, not to its id: the same request may be let go and asked for again meanwhile.
  const timers = useRef(new Map<Attempt, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const kept = new Set(Object.values(attempts));
    timers.current.forEach((timer, made) => {
      if (kept.has(made)) return;
      clearTimeout(timer);
      timers.current.delete(made);
    });
    for (const [id, made] of Object.entries(attempts)) {
      if (made.wait === null || timers.current.has(made)) continue;
      if (made.wait === AUTO_RETRY_MS) reportWidgetError(WIDGETS[made.name], made.failure);
      const resume = () => {
        timers.current.delete(made);
        setAttempts((all) => (all[id] === made ? { ...all, [id]: { ...made, wait: null } } : all));
      };
      timers.current.set(made, setTimeout(resume, made.wait));
    }
  }, [attempts]);
  useEffect(() => {
    const running = timers.current;
    return () => {
      running.forEach((timer) => clearTimeout(timer));
      running.clear();
    };
  }, []);

  // Every request is written out in the returned object: the contract-skew check reads
  // it there and cannot follow one assigned onto a map or built by a helper (SCRUM-711).
  // While no new key is settling, a settled entry and its refresh twin share one id.
  const queries = useMemo((): RequestForQueries => {
    /** The request's id if it may be asked now: permitted, and not waiting to be asked again. */
    const askable = (may: boolean, name: ReadName, key: number) => {
      const id = requestId(orgId, name, key);
      return may && typeof attempts[id]?.wait !== "number" ? id : null;
    };
    const waiting = askable(sales, "waiting", refreshKey);
    const payments = askable(finance, "payments", askedKey);
    const settledSold = askable(sales, "sold", settledKey);
    const settledLeads = askable(leads, "leads", settledQuietKey);
    const settledStock = askable(vehicles, "stock", settledKey);
    const sold = askable(sales, "sold", refreshKey);
    const quiet = askable(leads, "leads", quietKey);
    const stock = askable(vehicles, "stock", refreshKey);
    const settledArgs = { orgId, refreshKey: settledKey };
    const args = { orgId, refreshKey };
    return {
      ...(waiting ? { [waiting]: { query: api.dashboardShowroom.waitingDeals, args: { orgId } } } : {}),
      ...(payments ? { [payments]: { query: api.dashboard.todayForRole, args: { orgId } } } : {}),
      ...(settledSold ? { [settledSold]: { query: api.dashboardShowroom.soldCars, args: settledArgs } } : {}),
      ...(settledLeads ? { [settledLeads]: { query: api.dashboardShowroom.quietLeads, args: { orgId, refreshKey: settledQuietKey } } } : {}),
      ...(settledStock ? { [settledStock]: { query: api.dashboardShowroom.agingStock, args: settledArgs } } : {}),
      ...(sold ? { [sold]: { query: api.dashboardShowroom.soldCars, args } } : {}),
      ...(quiet ? { [quiet]: { query: api.dashboardShowroom.quietLeads, args: { orgId, refreshKey: quietKey } } } : {}),
      ...(stock ? { [stock]: { query: api.dashboardShowroom.agingStock, args } } : {}),
    };
  }, [orgId, sales, leads, vehicles, finance, attempts, settledKey, settledQuietKey, refreshKey, quietKey, askedKey]);
  const results = useQueries(queries);

  const currentId = (name: ReadName) => {
    if (name === "leads") return requestId(orgId, name, quietKey);
    return requestId(orgId, name, name === "payments" ? askedKey : refreshKey);
  };
  const settledId = (name: ReadName) => requestId(orgId, name, name === "leads" ? settledQuietKey : settledKey);
  // An attempt lives as long as its request: one let go and asked for again later starts afresh.
  const live = new Set([
    ...READ_NAMES.filter((name) => allowed[name]).map(currentId),
    ...DATED.filter((name) => allowed[name]).map(settledId),
  ]);
  if (Object.keys(attempts).some((id) => !live.has(id)))
    setAttempts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => live.has(id))));
  /** The current request's result. A first failure is no result yet: it is about to be asked again. */
  function current(name: ReadName) {
    const id = currentId(name);
    const result = results[id];
    // Asked again, Convex's OptimisticQueryResults first repeats the old object, and
    // RemoteQuerySet decodes each server answer into a new one: the same object is no
    // answer yet. (A failure needs no such check: it can never read as nothing owed.)
    if (name === "payments" && result === heldPayments?.data) return undefined;
    return result instanceof Error && !attempts[id]?.failure ? undefined : result;
  }

  // A busy server can miss Convex's one-second limit once. The subscription stays
  // dropped for the whole wait, so the old failure is gone when it is asked again.
  for (const name of READ_NAMES) {
    const id = currentId(name);
    const result = results[id];
    if (result instanceof Error && !attempts[id]?.failure) attempt(id, { name, wait: AUTO_RETRY_MS, failure: result });
    else if (attempts[id]?.failure && current(name) !== undefined && !(result instanceof Error)) attempt(id, { name, wait: null });
  }

  const arrived = DATED.every((name) => !allowed[name] || current(name) !== undefined);
  if ((settledKey !== refreshKey || settledQuietKey !== quietKey) && arrived) {
    setSettled({ settledKey: refreshKey, settledQuietKey: quietKey });
  }

  const paymentsFailed = results[currentId("payments")] instanceof Error;
  if (paymentsFailed && heldPayments && !heldPayments.failed) setHeldPayments({ ...heldPayments, failed: true });
  // `todayForRole` reads the clock but takes no key, so it is asked again instead,
  // late enough (see useShowroomClock) that the server works it out afresh.
  if (askedKey !== paymentsKey) {
    setAskedKey(paymentsKey);
    // One that had failed is asked again above: the new key gives it back its automatic try.
    if (!paymentsFailed) {
      const data = current("payments");
      if (data) setHeldPayments({ orgId, key: askedKey, data, failed: false });
      attempt(requestId(orgId, "payments", paymentsKey), { name: "payments", wait: 0 });
    }
  }

  function read<T>(name: ReadName, result: T | Error | undefined): Read<T> {
    if (!allowed[name]) return { state: "off" };
    if (result === undefined) return { state: "loading" };
    if (result instanceof Error) {
      const retry = () => attempt(currentId(name), { name, wait: 0, failure: result });
      return { state: "failed", error: result, retry };
    }
    return { state: "ready", data: result };
  }

  /** Until the new key's result is here, the answer for the last one stands in; a failure of it does not. */
  function readDated<T>(name: (typeof DATED)[number]): Read<T> {
    const settled = results[settledId(name)];
    return read<T>(name, current(name) ?? (settled instanceof Error ? undefined : settled));
  }

  /** The last answer stands in for the next one within a day. What was late or due yesterday says nothing about today. */
  function readPayments(): Read<PaymentsData> {
    const askedToday = (key: number) => refreshKeyDay(key) === refreshKeyDay(refreshKey);
    const fresh = read<PaymentsData>("payments", current("payments"));
    if (fresh.state === "off") return fresh;
    if (!askedToday(askedKey)) return { state: "loading" };
    const held = heldPayments?.orgId === orgId && !heldPayments.failed && askedToday(heldPayments.key);
    return fresh.state === "loading" && held ? { state: "ready", data: heldPayments.data } : fresh;
  }

  // An expired count cannot establish that nobody needs a follow-up while its replacement loads.
  const leadCount = readDated<QuietLeadsData>("leads");
  const next = leadCount.state === "ready" ? leadCount.data?.nextQuietAt : undefined;
  const expired = next !== undefined && next <= now;
  const minute = Math.floor(now / 60_000);
  if (expired && current("leads") !== undefined && quietKey !== minute) setTransition({ hour: refreshKey, minute });

  return {
    sold: readDated<SoldCarsData>("sold"),
    waiting: read<WaitingDealsData>("waiting", current("waiting")),
    leads: expired ? { state: "loading" as const } : leadCount,
    stock: readDated<AgingStockData>("stock"),
    payments: readPayments(),
  };
}
