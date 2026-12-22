import { useEffect, useState } from "react";
import { calendarDateInTimeZone } from "@/lib/orgBusinessDay";

const HOUR_MS = 60 * 60 * 1000;
/**
 * Convex may repeat a cached result that read the clock until it is MAX_CACHE_AGE
 * old: 17 s by default, the query timeout plus a second (get-convex/convex-backend,
 * crates/application/src/cache/mod.rs). A minute later nothing from before is left.
 */
const CACHE_CLEAR_MS = 60 * 1000;

/**
 * The minute it is now on the dealership's calendar, for a page left open.
 *
 * `refreshKey` changes every hour and whenever the date on screen changes. It
 * only asks the server to look again: the server reads its own clock, so which
 * month it is never comes from this browser. `paymentsKey` is the same key a
 * minute later, for the payments read, which takes no key of its own.
 */
export function useShowroomClock(timeZone: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  return {
    now,
    today: calendarDateInTimeZone(timeZone, now),
    refreshKey: keyAt(timeZone, now),
    paymentsKey: keyAt(timeZone, now - CACHE_CLEAR_MS),
  };
}

/** A day of the month is below 32, so no two pairs of hour and day share a key. */
const keyAt = (timeZone: string, at: number) =>
  Math.floor(at / HOUR_MS) * 32 + calendarDateInTimeZone(timeZone, at).day;

/** The day of the month a refresh key was made on. */
export const refreshKeyDay = (refreshKey: number) => refreshKey % 32;
