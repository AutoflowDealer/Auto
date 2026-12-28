import { useEffect, useMemo } from "react";
import { usePaginatedQuery, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Role, SideRead, Usage } from "./teamFacts";

type OrgId = Id<"organizations">;

const PEOPLE_AT_ONCE = 100;

/**
 * Everyone on the team, read to the end by itself: the server drops people being removed after it
 * cut the page, so only `whole` can prove a number, "you are alone" or "not on the team".
 */
export function usePeople(orgId: OrgId) {
  const { results, status, loadMore } = usePaginatedQuery(api.memberships.list, { orgId }, { initialNumItems: PEOPLE_AT_ONCE });
  useEffect(() => {
    if (status === "CanLoadMore") loadMore(PEOPLE_AT_ONCE);
  }, [status, loadMore]);
  return { people: results, whole: status === "Exhausted" };
}

function useSideRead<Answer>(widget: string, result: Answer | Error | undefined): SideRead<Answer> {
  const failure = result instanceof Error ? result : null;
  useEffect(() => {
    if (failure) reportWidgetError(widget, failure);
  }, [widget, failure]);
  if (result instanceof Error) return "failed";
  return result === undefined ? "loading" : result;
}

/** The roles that were not deleted, with what each one allows. Needs `view:users`, as the list does. "loading" until `needed`. */
export function useRoles(orgId: OrgId, needed = true): SideRead<Role[]> {
  const queries = useMemo((): RequestForQueries => {
    if (!needed) return {};
    return { read: { query: api.roles.list, args: { orgId } } };
  }, [orgId, needed]);
  return useSideRead<Role[]>("team-roles", useQueries(queries).read);
}

/** How many people the plan takes and how many count against it. It reads every car too: only for an open window. */
export function useSeats(orgId: OrgId): SideRead<Usage> {
  const queries = useMemo((): RequestForQueries => ({ read: { query: api.subscriptions.getUsageStats, args: { orgId } } }), [orgId]);
  return useSideRead<Usage>("team-seats", useQueries(queries).read);
}

/** How the dealership works out commissions; null for someone who may not see commissions. */
export function useCommissionMode(orgId: OrgId) {
  type Mode = FunctionReturnType<typeof api.orgSettings.getCommissionMode>;
  const queries = useMemo(
    (): RequestForQueries => ({ read: { query: api.orgSettings.getCommissionMode, args: { orgId } } }),
    [orgId],
  );
  const mode = useSideRead<Mode>("team-commission-mode", useQueries(queries).read);
  return mode === "loading" || mode === "failed" ? null : mode;
}
