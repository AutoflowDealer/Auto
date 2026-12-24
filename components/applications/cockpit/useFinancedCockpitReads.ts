import { useMemo } from "react";
import { useQueries, useQuery, type RequestForQueries } from "convex/react";
import type { FunctionReference, FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useSideReadResult } from "./useSideReadResult";

export function useFinancedCockpitReads({
  orgId,
  applicationId,
  canViewApplications,
  canViewDealCosts,
}: Readonly<{
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  canViewApplications: boolean;
  canViewDealCosts: boolean;
}>) {
  /**
   * The financed read model, served by the `dealWorkspace` wrapper rather than
   * by `applications.dealCockpit` directly.
   *
   * The wrapper composes that same authority through `ctx.runQuery` — one query
   * for the client, one read snapshot — and adds the two facts this screen
   * could not previously answer: who actually appraised the vehicle, and
   * whether a stopped deal is still sitting on the customer's money. Nothing
   * about the spine changed, which is why the cash rail below still calls
   * `sales.dealCockpit` and renders through the same view.
   */
  const deal = useQuery(api.dealWorkspace.financedDealCockpit, {
    orgId,
    applicationId,
  });

  /**
   * ---- The facts and commands the Review dialog used to own ----------------
   *
   * `applications.get` is the query that dialog reads, authorized on the same
   * `view:sales` as the cockpit query, so nothing here widens who may see what.
   * It carries the workflow facts the stage rail does not: the recorded
   * settlement route and whether the direct route is available, the
   * disbursement evidence, the deal's deposits, and the pinned economics
   * currency the disbursement figures are denominated in. `documents.getForApplication`
   * requires `view:finance_applications` and THROWS otherwise, so it is
   * skipped for a caller without it — the same discipline as `getEconomics`.
   *
   * Every mutation below is the one the Review dialog calls. The caller moved;
   * the authority did not. No new economic command exists on this screen.
   */
  const appQueries = useMemo(
    (): RequestForQueries => ({ read: { query: api.applications.get, args: { orgId, applicationId } } }),
    [orgId, applicationId],
  );
  const appRead: Read<typeof api.applications.get> = useQueries(appQueries).read;
  const { data: app, failed: appFailed } = useSideReadResult(appRead);
  /**
   * The side reads, answered without throwing (`useQueries` hands an error back
   * as a value): one that fails costs its own part of the page, not the page.
   *
   * - `history`, round 3 (S417-R3-1): files kept for requirements removed after
   *   the upload, view only, on the active list's permission.
   * - `costs` requires both grants, including while permissions load.
   * - `overview` is composed on the server from the cockpit's own money payload
   *   plus the vehicle's pre-deal cost basis, on the permission the cockpit
   *   itself takes (view:sales). The server withholds each half by its own
   *   permission and returns null for it, never a zero.
   */
  const hasDeal = Boolean(deal);
  const queries = useMemo((): RequestForQueries => {
    if (!hasDeal) return {};
    const args = { orgId, applicationId };
    return {
      overview: { query: api.dealOverview.financedDealOverview, args },
      ...(canViewApplications
        ? {
            documents: { query: api.documents.getForApplication, args },
            history: { query: api.documents.getHistoryForApplication, args },
          }
        : {}),
      ...(canViewDealCosts ? { costs: { query: api.financeDealCosts.listDealCosts, args } } : {}),
    };
  }, [hasDeal, canViewApplications, canViewDealCosts, orgId, applicationId]);
  const results = useQueries(queries);
  const documents: Read<typeof api.documents.getForApplication> = results.documents;
  const history: Read<typeof api.documents.getHistoryForApplication> = results.history;
  const costs: Read<typeof api.financeDealCosts.listDealCosts> = results.costs;
  const overview: Read<typeof api.dealOverview.financedDealOverview> = results.overview;

  return {
    deal,
    app,
    documents: answered(documents),
    documentHistory: answered(history),
    dealCosts: answered(costs),
    overview: answered(overview),
    failed: {
      documents: documents instanceof Error || history instanceof Error,
      // The costs are drawn from the application too: without it the section must say so, not disappear.
      costs: costs instanceof Error || (appFailed && canViewDealCosts),
      overview: overview instanceof Error,
      actions: appFailed,
    },
  };
}

type Read<Query extends FunctionReference<"query">> = FunctionReturnType<Query> | Error | undefined;

function answered<Value>(read: Value | Error | undefined): Value | undefined {
  return read instanceof Error ? undefined : read;
}
