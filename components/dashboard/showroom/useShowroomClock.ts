import { useEffect, useState } from "react";
import { calendarDateInTimeZone } from "@/lib/orgBusinessDay";

const HOUR_MS = 60 * 60 * 1000;

/**
 * The minute it is now on the dealership's calendar, for a page left open.
 *
 * `refreshKey` changes every hour and whenever the date on screen changes. It
 * only asks the server to look again: the server reads its own clock, so which
 * month it is never comes from this browser.
 */
export function useShowroomClock(timeZone: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  const today = calendarDateInTimeZone(timeZone, now);
  // A day of the month is below 32, so no two pairs of hour and day share a key.
  return { now, today, refreshKey: Math.floor(now / HOUR_MS) * 32 + today.day };
}

/** The day of the month a refresh key was made on. */
export const refreshKeyDay = (refreshKey: number) => refreshKey % 32;
