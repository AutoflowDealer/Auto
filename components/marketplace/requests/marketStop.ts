import type { DealerProfile } from "./useMarketReads";

const DAY_MS = 24 * 60 * 60 * 1000;
/** As in convex/marketplaceDealers.ts, for a profile older than the field that holds its end. */
const FREE_WINDOW_MS = 60 * DAY_MS;
const LEAD_PERIOD_MS = 30 * DAY_MS;

export type Stop = "founding" | "quota" | "off";

/**
 * What stops the market for this dealership, as far as its own profile says. The server decides again
 * on every reply; this only says so before somebody writes one (checkMarketplaceQuota there).
 */
export function stopOf(profile: DealerProfile, now: number): Stop | null {
  if (!profile || profile.isDeleted) return "off";
  const listing = profile.isOptedIn ? null : "off";
  if (profile.tier === "FREE_FOUNDING")
    return now >= (profile.foundingWindowEndsAt ?? profile.createdAt + FREE_WINDOW_MS) ? "founding" : listing;
  if (profile.tier !== "LEAD_PACKAGE") return listing;
  const startedAt = profile.leadPeriodStartedAt ?? profile.createdAt;
  const used = now - startedAt >= LEAD_PERIOD_MS ? 0 : profile.leadsUsedThisPeriod;
  return used >= (profile.leadQuota ?? 0) ? "quota" : listing;
}
