import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type DealDecision = NonNullable<FunctionReturnType<typeof api.dealPage.decision>>;

/** The server's answer, or why there is none. A failed read is its own state, so it can never pass for "ready". */
export type DealDecisionRead =
  | Readonly<{ state: "LOADING" | "FAILED" }>
  | Readonly<{ state: "ANSWERED"; decision: DealDecision | null }>;

/**
 * What the server says the deal needs next (SCRUM-1206). Read without throwing, for the reason
 * `useClosingReadiness` gives: the screen ships before the backend does, and one failed read must not take the page.
 */
export function useDealPageDecision({ orgId, applicationId, asOfDay, enabled }: Readonly<{
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  /** The viewer's day, so a page left open asks again on a new one. */
  asOfDay: string;
  enabled: boolean;
}>): DealDecisionRead {
  const queries = useMemo(
    (): RequestForQueries =>
      enabled ? { decision: { query: api.dealPage.decision, args: { orgId, applicationId, asOfDay } } } : {},
    [enabled, orgId, applicationId, asOfDay],
  );
  const result: DealDecision | Error | null | undefined = useQueries(queries).decision;
  if (result instanceof Error) return { state: "FAILED" };
  return result === undefined ? { state: "LOADING" } : { state: "ANSWERED", decision: result };
}
