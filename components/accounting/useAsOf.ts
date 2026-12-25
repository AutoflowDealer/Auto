import { useState } from "react";
import { useNow } from "@/components/page-kit/When";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { calendarDateInTimeZone, resolveOrgTimeZone } from "@/lib/orgBusinessDay";

/** Every time zone in use is a whole number of these from UTC, so each one's midnight falls on one. */
const QUARTER_HOUR_MS = 900_000;

/**
 * The time the server is asked about. Which day it is stays the server's to say, so the time is kept until the
 * dealership's day changes. Someone who may not read the dealership's time zone cannot know when that is, so for them
 * it is kept until the quarter hour changes. Both times are compared under the rule in force now, so that the time zone
 * arriving does not ask again by itself.
 */
export function useAsOf(): number {
  const now = useNow();
  const settings = useOrgSettings();
  const zone = settings ? resolveOrgTimeZone(settings.timezone) : null;
  const period = (at: number) => {
    if (zone === null) return String(Math.floor(at / QUARTER_HOUR_MS));
    const { year, month, day } = calendarDateInTimeZone(zone, at);
    return `${year}-${month}-${day}`;
  };
  const [asked, setAsked] = useState(now);
  if (period(asked) !== period(now)) setAsked(now);
  return asked;
}
