import { useEffect, useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/** A read beside the list. `useQueries` hands its failure back where `useQuery` would take the page down. */
type SideRead<T> = { state: "loading" } | { state: "failed" } | { state: "ready"; data: T };

/** Each caller runs its own `useQueries`, so the contract check can follow every request to its function. */
function useSideRead<T>(widget: string, result: T | Error | undefined): SideRead<T> {
  const failure = result instanceof Error ? result : null;
  useEffect(() => {
    if (failure) reportWidgetError(widget, failure);
  }, [widget, failure]);
  if (result instanceof Error) return { state: "failed" };
  return result === undefined ? { state: "loading" } : { state: "ready", data: result };
}

/** The dealership's plan, which says whether branches can be added and changed. */
export function usePlan(orgId: Id<"organizations">) {
  const queries = useMemo(
    (): RequestForQueries => ({ read: { query: api.subscriptions.getMySubscription, args: { orgId } } }),
    [orgId],
  );
  return useSideRead<FunctionReturnType<typeof api.subscriptions.getMySubscription>>("branches-plan", useQueries(queries).read);
}

const FIRST_PEOPLE = 100;

/** The people who can manage a branch, among the first of the team. */
export function useManagers(orgId: Id<"organizations">) {
  const queries = useMemo(
    (): RequestForQueries => ({
      read: { query: api.memberships.list, args: { orgId, paginationOpts: { numItems: FIRST_PEOPLE, cursor: null } } },
    }),
    [orgId],
  );
  const team = useSideRead<FunctionReturnType<typeof api.memberships.list>>("branches-team", useQueries(queries).read);
  const people = team.state === "ready" ? team.data.page : [];
  return {
    state: team.state,
    isWhole: team.state === "ready" && team.data.isDone,
    managers: people
      .filter((person) => person.roleName === "MANAGER" || person.isSystemOwnerRole)
      .map((person) => ({ id: person.userId, name: person.userName })),
  };
}
