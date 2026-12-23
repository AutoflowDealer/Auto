import { useEffect, useState } from "react";
import { todayDateInput } from "@/lib/dateInput";

/** The time and the viewer's day (`YYYY-MM-DD`), for a page left open. */
export function useDealPageClock() {
  const [clock, setClock] = useState(readClock);
  useEffect(() => {
    const interval = window.setInterval(() => setClock(readClock()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  return clock;
}

const readClock = () => ({ now: Date.now(), day: todayDateInput() });
