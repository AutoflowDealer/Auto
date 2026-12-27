import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { PAGE_TITLE_ID } from "@/components/page-kit/PageFrame";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { saysNotAvailable } from "./adsWords";

export type Connection = FunctionReturnType<typeof api.ads.metaConnection.getConnectionStatus>;
type AdsRead = {
  available?: boolean;
  connection?: Connection | "unavailable";
  retry?: () => void;
};

// A live read can remove a focused field, account switch or retry button within the same step.
// Leave focus alone on the first read and whenever the current control is still on the page.
function useReadFocus(state: string) {
  const previous = useRef(state);
  useEffect(() => {
    const before = previous.current;
    // Retry has an intermediate loading frame before the form replaces its heading.
    if (state !== "loading") previous.current = state;
    if (before !== state && before !== "loading" && document.activeElement === document.body) {
      document.getElementById(PAGE_TITLE_ID)?.focus();
    }
  }, [state]);
}

function focusState(allowed: boolean | Error | undefined, status: Connection | Error | undefined) {
  if (allowed instanceof Error || status instanceof Error) return "failed";
  if (allowed === false) return "closed";
  if (!allowed) return "loading";
  return status ? String(status.generation) : "available";
}

/** A closed pilot is normal. Actual failures stay local to the page and can be retried. */
export function useConnection(orgId: Id<"organizations">, mode: "status" | "availability" = "status"): AdsRead {
  const [paused, setPaused] = useState(false);
  // Release a failed subscription before asking again. Do not keep the timer after navigation.
  useEffect(() => {
    if (!paused) return;
    const timer = setTimeout(() => setPaused(false), 50);
    return () => clearTimeout(timer);
  }, [paused]);
  const access = useMemo(
    (): RequestForQueries => paused ? {} : { allowed: { query: api.ads.metaConnection.getAvailability, args: { orgId } } },
    [orgId, paused],
  );
  const { allowed }: Record<string, boolean | Error | undefined> = useQueries(access);
  // Only a positive answer enables the subscription. The status query still checks the pilot.
  const requests = useMemo(
    (): RequestForQueries => allowed === true && mode === "status"
      ? { status: { query: api.ads.metaConnection.getConnectionStatus, args: { orgId } } }
      : {},
    [allowed, mode, orgId],
  );
  const { status }: Record<string, Connection | Error | undefined> = useQueries(requests);
  useReadFocus(focusState(allowed, status));
  const retry = () => setPaused(true);
  if (allowed instanceof Error) return { retry };
  if (allowed === false) return { available: false, connection: "unavailable" };
  if (allowed !== true) return {};
  if (!(status instanceof Error)) return { available: true, connection: status };
  if (saysNotAvailable(status)) return { available: false, connection: "unavailable" };
  return { retry };
}
