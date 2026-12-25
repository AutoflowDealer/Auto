import { useMemo } from "react";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { saysNotAvailable } from "./adsWords";

export type Connection = FunctionReturnType<typeof api.ads.metaConnection.getConnectionStatus>;

/**
 * The connection as it is now: undefined while it loads, "unavailable" for a dealership outside the
 * pilot. `useQueries` hands a failure back where `useQuery` throws it, so that this one refusal can be
 * said in its own words. Any other failure is thrown for the page's boundary.
 */
export function useConnection(orgId: Id<"organizations">): Connection | "unavailable" | undefined {
  // Kept the same between renders: `useQueries` asks again for a new object.
  const requests = useMemo(
    () => ({ status: { query: api.ads.metaConnection.getConnectionStatus, args: { orgId } } }),
    [orgId],
  );
  const { status }: Record<string, Connection | Error | undefined> = useQueries(requests);
  if (!(status instanceof Error)) return status;
  if (saysNotAvailable(status)) return "unavailable";
  throw status;
}
