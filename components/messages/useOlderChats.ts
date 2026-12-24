import { useMemo, useState } from "react";
import { flushSync } from "react-dom";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MOST_CHATS } from "./chatLimits";

type Answer = FunctionReturnType<typeof api.directMessages.listMyConversations>;

/**
 * The longer list of chats, read only while it is wanted. `useQueries` hands a failure back in place of
 * throwing it, so the chats that did come stay on screen when only this read fails.
 */
export function useOlderChats(orgId: Id<"organizations">, wanted: boolean) {
  const [paused, setPaused] = useState(false);
  const queries = useMemo(
    (): RequestForQueries =>
      wanted && !paused
        ? { older: { query: api.directMessages.listMyConversations, args: { orgId, limit: MOST_CHATS } } }
        : {},
    [orgId, wanted, paused],
  );
  const older: Answer | Error | undefined = useQueries(queries).older;
  return {
    answer: older instanceof Error ? undefined : older,
    failed: older instanceof Error,
    /** Convex keeps a failure for as long as the read is held, so it is let go first and then asked again. */
    tryAgain: () => {
      flushSync(() => setPaused(true));
      setPaused(false);
    },
  };
}
