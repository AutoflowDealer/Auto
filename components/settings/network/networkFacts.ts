import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type Profile = NonNullable<FunctionReturnType<typeof api.marketplaceDealers.getMyProfile>>;

/** What the dealer writes. Whether he is listed is not among it: only the two buttons change that. */
export type NetworkFields = { areas: string[]; brandsCarried: string[]; whatsappNumber: string | undefined };

export const storedFields = (profile: Profile | null): NetworkFields => ({
  areas: profile?.areas ?? [],
  brandsCarried: profile?.brandsCarried ?? [],
  whatsappNumber: profile?.whatsappNumber,
});

/** The server cuts a longer list without a word (convex/marketplaceDealers.ts, updateProfile). */
export const MOST_AREAS = 20;
export const MOST_MAKES = 40;

// The same three numbers as in convex/marketplaceDealers.ts, which the browser cannot import.
const DAY_MS = 86_400_000;
const FREE_DAYS_MS = 60 * DAY_MS;
const PERIOD_MS = 30 * DAY_MS;

export type Room =
  | { kind: "free"; daysLeft: number }
  | { kind: "over" }
  | { kind: "package"; used: number; quota: number; restartsAt: number | null }
  | { kind: "full"; quota: number; restartsAt: number }
  | { kind: "noQuota" }
  | { kind: "featured" };

/** How many replies the dealer has left, by the rule the server refuses with (`checkMarketplaceQuota`). */
export function roomOf(profile: Profile, now: number): Room {
  if (profile.tier === "FEATURED") return { kind: "featured" };
  if (profile.tier === "FREE_FOUNDING") {
    const left = (profile.foundingWindowEndsAt ?? profile.createdAt + FREE_DAYS_MS) - now;
    return left > 0 ? { kind: "free", daysLeft: Math.ceil(left / DAY_MS) } : { kind: "over" };
  }
  const quota = profile.leadQuota ?? 0;
  if (quota <= 0) return { kind: "noQuota" };
  const restartsAt = (profile.leadPeriodStartedAt ?? profile.createdAt) + PERIOD_MS;
  // The next period starts with the next reply, so there is no date to name yet.
  if (now >= restartsAt) return { kind: "package", used: 0, quota, restartsAt: null };
  const used = profile.leadsUsedThisPeriod;
  return used >= quota ? { kind: "full", quota, restartsAt } : { kind: "package", used, quota, restartsAt };
}
