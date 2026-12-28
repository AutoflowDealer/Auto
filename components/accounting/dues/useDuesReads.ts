import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { orgDayCalendarKeyRange } from "@/lib/orgBusinessDay";

type OrgId = Id<"organizations">;
export type Totals = FunctionReturnType<typeof api.customerFacts.totals>;
export type Owing = NonNullable<Totals["owing"]>;
export type PersonDebts = NonNullable<FunctionReturnType<typeof api.customerFacts.forCustomer>["owed"]>;

/** Which day "late" is about: the time sent to the server, and the time zone its day is in. */
export type Today = Readonly<{ asOf: number; timeZone: string }>;

/**
 * A read's answer, or what stands in for it. `gone`: the customer was removed, and still owes. `asking`: a newer answer
 * is on its way, so what this one does not hold cannot be called "none" yet.
 */
export type DuesRead<T> =
  | { state: "loading" }
  | { state: "gone" }
  | { state: "failed"; retry: () => void }
  | { state: "ready"; data: T; asking: boolean };

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;
function useLetGo() {
  const [letGo, setLetGo] = useState(false);
  useEffect(() => {
    if (!letGo) return;
    const timer = setTimeout(() => setLetGo(false), LET_GO_MS);
    return () => clearTimeout(timer);
  }, [letGo]);
  return [letGo, () => setLetGo(true)] as const;
}

const isGone = (error: Error) => error instanceof ConvexError && error.data === "Customer not found in this organization.";

/**
 * The same question is asked again when its time moves on, which can be every quarter of an hour. The answer before it
 * stays in view until the new one is here, so that opened rows do not close, but only on the day it is about.
 */
function useSameDay<T>(answer: T | Error | undefined, { asOf, timeZone }: Today): T | Error | undefined {
  const day = orgDayCalendarKeyRange(timeZone, asOf).start;
  const [kept, setKept] = useState<{ day: number; answer: T } | null>(null);
  if (answer instanceof Error) {
    // What was read before a failure is no longer known to stand.
    if (kept) setKept(null);
  } else if (answer !== undefined && kept?.answer !== answer) setKept({ day, answer });
  return answer ?? (kept?.day === day ? kept.answer : undefined);
}

function useRead<T>(name: string, answer: T | Error | undefined, today: Today, retry: () => void): DuesRead<T> {
  const shown = useSameDay(answer, today);
  const failure = shown instanceof Error && !isGone(shown) ? shown : null;
  useEffect(() => {
    if (failure) reportWidgetError(name, failure);
  }, [name, failure]);
  if (shown === undefined) return { state: "loading" };
  if (shown instanceof Error) return isGone(shown) ? { state: "gone" } : { state: "failed", retry };
  return { state: "ready", data: shown, asking: answer === undefined };
}

/**
 * What every customer owes, from the same read as the accounting front page. `useQueries` hands a failure back where
 * `useQuery` throws it. `asOf` is a parameter so that the contract-skew check can read its type.
 */
export function useDuesTotals(orgId: OrgId, today: Today): DuesRead<Totals> {
  return useTotalsAsOf(orgId, today.asOf, today);
}
function useTotalsAsOf(orgId: OrgId, asOf: number, today: Today) {
  const [letGo, askAgain] = useLetGo();
  const queries = useMemo(
    (): RequestForQueries => (letGo ? {} : { totals: { query: api.customerFacts.totals, args: { orgId, asOf } } }),
    [orgId, asOf, letGo],
  );
  const answer: Totals | Error | undefined = useQueries(queries).totals;
  return useRead("dues-totals", answer, today, askAgain);
}

type Facts = FunctionReturnType<typeof api.customerFacts.forCustomer>;
/** One customer's debts. Asked for while the row that shows them is open. */
export function useDebtsOf(orgId: OrgId, customerId: Id<"customers">, today: Today): DuesRead<Facts> {
  return useDebtsAsOf(orgId, customerId, today.asOf, today);
}
function useDebtsAsOf(orgId: OrgId, customerId: Id<"customers">, asOf: number, today: Today) {
  const [letGo, askAgain] = useLetGo();
  const queries = useMemo(
    (): RequestForQueries => (letGo ? {} : { debts: { query: api.customerFacts.forCustomer, args: { orgId, customerId, asOf } } }),
    [orgId, customerId, asOf, letGo],
  );
  const answer: Facts | Error | undefined = useQueries(queries).debts;
  return useRead("dues-customer", answer, today, askAgain);
}
