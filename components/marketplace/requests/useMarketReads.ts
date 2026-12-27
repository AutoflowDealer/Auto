import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import type { Read } from "@/components/leads/useLeadReads";

type OrgId = Id<"organizations">;
export type DealerProfile = FunctionReturnType<typeof api.marketplaceDealers.getMyProfile>;
export type OrgSettings = FunctionReturnType<typeof api.orgSettings.get>;
export type CarPage = FunctionReturnType<typeof api.vehicles.list>;

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** A failure is handed back, never shown as an empty list, and reported once. */
function useRead(widget: string, answers: Record<string, unknown>) {
  const failed = Object.values(answers).some(answer => answer instanceof Error);
  useEffect(() => {
    if (failed) reportWidgetError(widget, new Error("Market read failed"));
  }, [widget, failed]);
  return function read<T>(name: string, retry: () => void): Read<T> {
    const answer = answers[name];
    if (answer === undefined) return { state: "loading" };
    return answer instanceof Error ? { state: "failed", error: new Error("Market read failed"), retry } : { state: "ready", data: answer as T };
  };
}

/** The two lists, and what else the page may know. Each may fail on its own. */
export function useMarketReads(orgId: OrgId, { seesProfile }: { seesProfile: boolean }) {
  const [letGo, setLetGo] = useState(false);
  const [failed, setFailed] = useState<readonly string[]>([]);
  // Written out in place: the contract-skew check cannot follow a request map through a helper (SCRUM-711).
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(letGo && failed.includes("requests") ? {} : { requests: { query: api.marketplaceResponses.listForOrg, args: { orgId } } }),
      ...(letGo && failed.includes("tradeIns") ? {} : { tradeIns: { query: api.marketplaceTradeIns.listForOrg, args: { orgId } } }),
      settings: { query: api.orgSettings.get, args: { orgId } },
      ...(seesProfile ? { profile: { query: api.marketplaceDealers.getMyProfile, args: { orgId } } } : {}),
    }),
    [orgId, seesProfile, letGo, failed],
  );
  const answers = useQueries(queries);
  /** Asks again for whichever list failed. */
  const retry = useCallback(() => {
    setFailed(["requests", "tradeIns"].filter((name) => answers[name] instanceof Error));
    setLetGo(true);
    setTimeout(() => setLetGo(false), LET_GO_MS);
  }, [answers]);
  const read = useRead("market-requests", answers);
  return {
    requests: read<FunctionReturnType<typeof api.marketplaceResponses.listForOrg>>("requests", retry),
    tradeIns: read<FunctionReturnType<typeof api.marketplaceTradeIns.listForOrg>>("tradeIns", retry),
    settings: read<OrgSettings>("settings", retry),
    profile: read<DealerProfile>("profile", retry),
  };
}

/** The first 100 cars for sale, only for someone who may see cars: the server refuses anyone else. */
export function useCarsForSale(orgId: OrgId, seesCars: boolean): Read<CarPage> {
  const [letGo, setLetGo] = useState(false);
  const queries = useMemo(
    (): RequestForQueries =>
      seesCars && !letGo
        ?{ cars: { query: api.vehicles.list, args: { orgId, status: "AVAILABLE", paginationOpts: { numItems: 100, cursor: null } } } }
        : {},
    [orgId, seesCars, letGo],
  );
  const read = useRead("market-requests-cars", useQueries(queries));
  return read<CarPage>("cars", () => {
    setLetGo(true);
    setTimeout(() => setLetGo(false), LET_GO_MS);
  });
}
