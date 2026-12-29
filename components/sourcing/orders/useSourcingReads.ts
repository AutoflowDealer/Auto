import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Account, CostList, Order } from "./orderRows";

type ListName = "orders" | "accounts" | "costs";

/** A list's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> = { state: "loading" } | { state: "failed"; retry: () => void } | { state: "ready"; data: T };

export const dataOf = <T>(read: Read<T>): T | null => (read.state === "ready" ? read.data : null);

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** The page's three lists. Each may fail on its own: `useQueries` hands a failure back where `useQuery` throws it. */
export function useSourcingReads(orgId: Id<"organizations">) {
  const [letGo, setLetGo] = useState<readonly ListName[]>([]);
  // Written out in place: the contract-skew check cannot follow a request map through a helper (SCRUM-711).
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(letGo.includes("orders") ? {} : { orders: { query: api.sourcingPayables.listPipeline, args: { orgId } } }),
      ...(letGo.includes("accounts") ? {} : { accounts: { query: api.sourcingPayables.list, args: { orgId } } }),
      ...(letGo.includes("costs") ? {} : { costs: { query: api.supplierCostRecoveries.list, args: { orgId } } }),
    }),
    [orgId, letGo],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  const failure = Object.values(answers).find((answer): answer is Error => answer instanceof Error);
  useEffect(() => {
    if (failure) reportWidgetError("special-orders", failure);
  }, [failure]);
  const askAgain = useCallback((name: ListName) => {
    setLetGo((held) => [...held, name]);
    setTimeout(() => setLetGo((held) => held.filter((one) => one !== name)), LET_GO_MS);
  }, []);
  function read<T>(name: ListName): Read<T> {
    const answer = answers[name];
    if (answer === undefined) return { state: "loading" };
    if (answer instanceof Error) return { state: "failed", retry: () => askAgain(name) };
    return { state: "ready", data: answer as T };
  }
  return { orders: read<Order[]>("orders"), accounts: read<Account[]>("accounts"), costs: read<CostList>("costs") };
}
