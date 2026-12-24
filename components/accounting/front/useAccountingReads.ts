import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { useNow } from "@/components/page-kit/When";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { calendarDateInTimeZone, resolveOrgTimeZone } from "@/lib/orgBusinessDay";

/** A read's answer, or what stands in for it. `off` was not asked for: this person may not see it. */
export type Read<T> = { state: "off" } | { state: "loading" } | { state: "failed" } | { state: "ready"; data: T };

type Answers = {
  customers: FunctionReturnType<typeof api.customerFacts.totals>;
  finance: FunctionReturnType<typeof api.claims.financeCompanyReceivableTotals>;
  banks: FunctionReturnType<typeof api.bankAccounts.listBookBalances>;
  waiting: FunctionReturnType<typeof api.approvalFeed.waitingCount>;
  collections: FunctionReturnType<typeof api.collections.summary>;
  setup: FunctionReturnType<typeof api.accountingSetup.status>;
  failed: FunctionReturnType<typeof api.accountingSetup.listFailedEvents>;
};
export type ReadName = keyof Answers;
export type AccountingReads = { readonly [Name in ReadName]: Read<Answers[Name]> };

/** Enough to say "10 or more", as the entries still waiting are counted. */
const FAILED_READ = { numItems: 10, cursor: null };
/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;
/** Every time zone in use is a whole number of these from UTC, so each one's midnight falls on one. */
const QUARTER_HOUR_MS = 900_000;

/**
 * The time the server is asked about. Which day it is stays the server's to say, so the time is kept until the
 * dealership's day changes. Someone who may not read the dealership's time zone cannot know when that is, so for them
 * it is kept until the quarter hour changes. Both times are compared under the rule in force now, so that the time zone
 * arriving does not ask again by itself.
 */
function useAsOf(): number {
  const now = useNow();
  const settings = useOrgSettings();
  const zone = settings ? resolveOrgTimeZone(settings.timezone) : null;
  const period = (at: number) => {
    if (zone === null) return String(Math.floor(at / QUARTER_HOUR_MS));
    const { year, month, day } = calendarDateInTimeZone(zone, at);
    return `${year}-${month}-${day}`;
  };
  const [asked, setAsked] = useState(now);
  if (period(asked) !== period(now)) setAsked(now);
  return asked;
}

type Sees = Readonly<{ seesCustomers: boolean; managesFinance: boolean }>;
type Front = { reads: AccountingReads; askAgain: (names: readonly ReadName[]) => void };

/**
 * The front page's reads. `useQueries` hands a failure back where `useQuery` throws it, so one that fails marks its
 * own part and the rest stands. Each request is written out in place: the contract-skew check reads it there.
 */
export function useAccountingReads(orgId: Id<"organizations">, sees: Sees): Front {
  return useReadsAsOf(orgId, useAsOf(), sees);
}

/** `asOf` is a parameter so that the contract-skew check can read its type: it cannot through `useState`. */
function useReadsAsOf(orgId: Id<"organizations">, asOf: number, { seesCustomers, managesFinance }: Sees): Front {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo((): RequestForQueries => {
    const asks = (name: ReadName) => !letGo.includes(name);
    return {
      ...(seesCustomers && asks("customers") ? { customers: { query: api.customerFacts.totals, args: { orgId, asOf } } } : {}),
      ...(asks("finance") ? { finance: { query: api.claims.financeCompanyReceivableTotals, args: { orgId } } } : {}),
      ...(asks("banks") ? { banks: { query: api.bankAccounts.listBookBalances, args: { orgId } } } : {}),
      ...(asks("waiting") ? { waiting: { query: api.approvalFeed.waitingCount, args: { orgId } } } : {}),
      ...(asks("collections") ? { collections: { query: api.collections.summary, args: { orgId } } } : {}),
      ...(asks("setup") ? { setup: { query: api.accountingSetup.status, args: { orgId } } } : {}),
      ...(managesFinance && asks("failed")
        ? { failed: { query: api.accountingSetup.listFailedEvents, args: { orgId, paginationOpts: FAILED_READ } } }
        : {}),
    };
  }, [orgId, seesCustomers, managesFinance, asOf, letGo]);
  const answers: Record<string, unknown> = useQueries(queries);

  const failure = Object.values(answers).find((answer) => answer instanceof Error);
  useEffect(() => {
    if (failure) reportWidgetError("accounting-front", failure);
  }, [failure]);

  function read<Name extends ReadName>(name: Name, allowed = true): Read<Answers[Name]> {
    if (!allowed) return { state: "off" };
    const answer = answers[name];
    if (answer === undefined) return { state: "loading" };
    return answer instanceof Error ? { state: "failed" } : { state: "ready", data: answer as Answers[Name] };
  }
  return {
    reads: {
      customers: read("customers", seesCustomers),
      finance: read("finance"),
      banks: read("banks"),
      waiting: read("waiting"),
      collections: read("collections"),
      setup: read("setup"),
      failed: read("failed", managesFinance),
    },
    askAgain: (names) => {
      setLetGo(names);
      setTimeout(() => setLetGo([]), LET_GO_MS);
    },
  };
}
