import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { daysLater, firstInstantOf, wallTimeOf, type DueSummary } from "./taskDays";

/** A read's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> =
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | { state: "ready"; data: T };

export type FinishedTasks = FunctionReturnType<typeof api.tasks.finished>;

type Asked = Readonly<{ orgId: Id<"organizations">; assignedTo?: Id<"users"> }>;
/** The dealership's clock, once any answer has said it. It is never guessed. */
type OnClock<T> = { read: T; timeZone: string | null };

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
function useHeldRead<T extends { timeZone: string }>(
  widget: string,
  subject: string,
  result: T | Error | undefined,
  retry: () => void,
): OnClock<Read<T>> {
  const [held, setHeld] = useState<{ subject: string; data: T } | null>(null);
  const failure = result instanceof Error ? result : null;
  const data = result instanceof Error ? undefined : result;
  useEffect(() => {
    if (failure) reportWidgetError(widget, failure);
  }, [widget, failure]);
  if (data !== undefined && held?.data !== data) setHeld({ subject, data });
  const timeZone = (data ?? held?.data)?.timeZone ?? null;
  if (failure) return { timeZone, read: { state: "failed", retry } };
  if (data !== undefined) return { timeZone, read: { state: "ready", data } };
  return { timeZone, read: held?.subject === subject ? { state: "ready", data: held.data } : { state: "loading" } };
}

/**
 * How many open tasks are late and due on each day, and where the dealership's days start.
 * After midnight it is `refreshing` until the new day's counts come: yesterday's are not today's.
 */
export function useDueSummary({ orgId, assignedTo }: Asked): OnClock<Read<DueSummary> | { state: "refreshing" }> {
  const { asOf, askAgain } = useAsOf();
  const queries = useMemo(
    (): RequestForQueries => ({
      due: { query: api.tasks.dueSummary, args: { orgId, asOf, ...(assignedTo ? { assignedTo } : {}) } },
    }),
    [orgId, assignedTo, asOf],
  );
  const { read, timeZone } = useHeldRead<DueSummary>(
    "tasks-due",
    `${orgId}:${assignedTo ?? ""}`,
    useQueries(queries).due,
    askAgain,
  );
  const nextDay = read.state === "ready" ? read.data.days[1]?.start : undefined;
  useNextDay(nextDay, askAgain);
  return { timeZone, read: nextDay !== undefined && asOf >= nextDay ? { state: "refreshing" } : read };
}

/**
 * Only the dealership's clock, asked for while it is `needed` because nothing else said it. The finished tasks'
 * answer carries it; the week around the year 1970 has no task in it, so nothing is read for the rest of the answer.
 */
export function useTimeZoneAlone(orgId: Id<"organizations">, me: Id<"users">, needed: boolean): string | null {
  const queries = useMemo((): RequestForQueries => {
    if (!needed) return {};
    return { clock: { query: api.tasks.finished, args: { orgId, assignedTo: me, asOf: 0 } } };
  }, [orgId, me, needed]);
  const answer: FinishedTasks | Error | undefined = useQueries(queries).clock;
  return answer instanceof Error ? null : (answer?.timeZone ?? null);
}

/** Tasks finished or dropped in the dealership's last seven days, those whose closing time was kept. */
export function useFinishedTasks({ orgId, assignedTo }: Asked): OnClock<Read<FinishedTasks>> {
  const { asOf, askAgain } = useAsOf();
  const queries = useMemo(
    (): RequestForQueries => ({
      finished: { query: api.tasks.finished, args: { orgId, asOf, ...(assignedTo ? { assignedTo } : {}) } },
    }),
    [orgId, assignedTo, asOf],
  );
  const held = useHeldRead<FinishedTasks>(
    "tasks-finished",
    `${orgId}:${assignedTo ?? ""}`,
    useQueries(queries).finished,
    askAgain,
  );
  const { timeZone } = held;
  const midnight = timeZone && daysLater({ date: wallTimeOf(asOf, timeZone).date, time: "00:00" }, 1);
  useNextDay(timeZone && midnight ? firstInstantOf(midnight, timeZone) : undefined, askAgain);
  return held;
}
