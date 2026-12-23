import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { daysLater, instantOf, wallTimeOf, type DueSummary } from "./taskDays";

/** A read's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> =
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "ready"; data: T };

export type FinishedTasks = FunctionReturnType<typeof api.tasks.finished>;

type Asked = Readonly<{ orgId: Id<"organizations">; assignedTo?: Id<"users"> }>;

/** Past midnight by this much, so a timer that fires early still lands on the new day. */
const AFTER_MIDNIGHT_MS = 1000;

/** The time the server is asked about, and a way to ask again about now. */
function useAsOf() {
  const [asOf, setAsOf] = useState(() => Date.now());
  return { asOf, askAgain: useCallback(() => setAsOf(Date.now()), []) };
}

/** Asks again once the dealership's next day has started. */
function useNextDay(nextDay: number | undefined, askAgain: () => void) {
  useEffect(() => {
    if (nextDay === undefined) return;
    const moveOn = () => {
      if (Date.now() >= nextDay) askAgain();
    };
    const timer = setTimeout(moveOn, Math.max(0, nextDay - Date.now()) + AFTER_MIDNIGHT_MS);
    // A sleeping computer's timer waits for it to wake; coming back to the page does not.
    document.addEventListener("visibilitychange", moveOn);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", moveOn);
    };
  }, [nextDay, askAgain]);
}

/**
 * `useQueries` hands a failure back where `useQuery` throws it, so the rest of the
 * page stands. While a new `asOf` is being answered the last answer about the same
 * `subject` stays on screen; a failure of the new one does not hide behind it.
 */
function useHeldRead<T>(widget: string, subject: string, result: T | Error | undefined, retry: () => void): Read<T> {
  const [held, setHeld] = useState<{ subject: string; data: T } | null>(null);
  const failure = result instanceof Error ? result : null;
  const data = result instanceof Error ? undefined : result;
  useEffect(() => {
    if (failure) reportWidgetError(widget, failure);
  }, [widget, failure]);
  if (data !== undefined && held?.data !== data) setHeld({ subject, data });
  if (failure) return { state: "failed", retry };
  if (data !== undefined) return { state: "ready", data };
  return held?.subject === subject ? { state: "ready", data: held.data } : { state: "loading" };
}

/** How many open tasks are late and due on each day, and where the dealership's days start. */
export function useDueSummary({ orgId, assignedTo }: Asked): Read<DueSummary> {
  const { asOf, askAgain } = useAsOf();
  const queries = useMemo(
    (): RequestForQueries => ({ due: { query: api.tasks.dueSummary, args: { orgId, assignedTo, asOf } } }),
    [orgId, assignedTo, asOf],
  );
  const read = useHeldRead<DueSummary>("tasks-due", `${orgId}:${assignedTo ?? ""}`, useQueries(queries).due, askAgain);
  useNextDay(read.state === "ready" ? read.data.days[1]?.start : undefined, askAgain);
  return read;
}

/** Tasks finished or dropped in the dealership's last seven days, those whose closing time was kept. */
export function useFinishedTasks({ orgId, assignedTo }: Asked, timeZone: string): Read<FinishedTasks> {
  const { asOf, askAgain } = useAsOf();
  const queries = useMemo(
    (): RequestForQueries => ({ finished: { query: api.tasks.finished, args: { orgId, assignedTo, asOf } } }),
    [orgId, assignedTo, asOf],
  );
  const midnight = { date: wallTimeOf(asOf, timeZone).date, time: "00:00" };
  useNextDay(instantOf(daysLater(midnight, 1), timeZone) ?? undefined, askAgain);
  return useHeldRead<FinishedTasks>(
    "tasks-finished",
    `${orgId}:${assignedTo ?? ""}`,
    useQueries(queries).finished,
    askAgain,
  );
}
