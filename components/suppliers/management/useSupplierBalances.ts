import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { useNow } from "@/components/page-kit/When";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { dayInAmman, type BalanceRow } from "./supplierMoney";

type OrgId = Id<"organizations">;
type Subscription = FunctionReturnType<typeof api.subscriptions.getMySubscription>;
type BalancePage = FunctionReturnType<typeof api.supplierBalances.list>;

const HOUR_MS = 3_600_000;
/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

export type Accounts = Readonly<{
  rows: readonly BalanceRow[];
  /** Some of these reads have not answered yet. */
  checking: boolean;
  /** A read after the first one failed: the rows before it stand. */
  cutShort: boolean;
  /** There is no supplier beside these. */
  reachedAll: boolean;
  /** Every supplier's account was read whole: only then may anything be said about all of them. */
  everything: boolean;
  /** Accounts the server could not read whole. */
  unread: number;
  /** The day the lateness is about. */
  today: string;
  next?: () => void;
  before?: () => void;
  retry: () => void;
}>;
export type Balances =
  | { state: "waiting" }
  | { state: "withheld" }
  | { state: "plan" }
  | { state: "failed"; retry: () => void }
  | { state: "open"; accounts: Accounts };

/** One read of five suppliers. A new hour asks again, and the answer before it stays in view until the new one is here. */
function useBalancePage(orgId: OrgId, nowMs: number, cursor: string | null | undefined): BalancePage | Error | undefined {
  const queries = useMemo(
    (): RequestForQueries => (cursor === undefined ? {} : { balances: { query: api.supplierBalances.list, args: { orgId, nowMs, cursor } } }),
    [orgId, nowMs, cursor],
  );
  const answer: BalancePage | Error | undefined = useQueries(queries).balances;
  const from = `${orgId} ${cursor}`;
  const [held, setHeld] = useState<{ from: string; page: BalancePage } | null>(null);
  if (answer && !(answer instanceof Error) && held?.page !== answer) setHeld({ from, page: answer });
  return answer ?? (cursor !== undefined && held?.from === from ? held.page : undefined);
}

/** Where the next read starts, or nothing while this one has not answered or was the last. */
const after = (page: BalancePage | Error | undefined) =>
  page && !(page instanceof Error) && !page.isDone ? page.continueCursor : undefined;

/**
 * The accounts of the suppliers, 25 at a time. The server reads five in one answer, so five reads follow each other,
 * each starting where the one before it stopped. Nothing is asked for without the permissions the amounts need.
 */
export function useSupplierBalances(orgId: OrgId): Balances {
  const { hasPermission, isLoading } = usePermissions();
  const allowed = !isLoading && hasPermission(PERMISSIONS.VIEW_FINANCE) && hasPermission(PERMISSIONS.VIEW_COST_PRICE);
  // On the hour, so that a new day in Amman is noticed and everyone looking within it shares one answer.
  const nowMs = Math.floor(useNow() / HOUR_MS) * HOUR_MS;
  const [starts, setStarts] = useState<readonly (string | null)[]>([null]);
  const [letGo, setLetGo] = useState(false);
  useEffect(() => {
    if (!letGo) return;
    const timer = setTimeout(() => setLetGo(false), LET_GO_MS);
    return () => clearTimeout(timer);
  }, [letGo]);

  const planQueries = useMemo(
    (): RequestForQueries => (allowed && !letGo ? { plan: { query: api.subscriptions.getMySubscription, args: { orgId } } } : {}),
    [allowed, letGo, orgId],
  );
  const plan: Subscription | Error | undefined = useQueries(planQueries).plan;
  const included = plan !== undefined && !(plan instanceof Error) && plan?.planDetails?.gates?.accounting === true;

  const start = starts[starts.length - 1];
  const first = useBalancePage(orgId, nowMs, included ? start : undefined);
  const second = useBalancePage(orgId, nowMs, after(first));
  const third = useBalancePage(orgId, nowMs, after(second));
  const fourth = useBalancePage(orgId, nowMs, after(third));
  const fifth = useBalancePage(orgId, nowMs, after(fourth));

  const failure = [plan, first, second, third, fourth, fifth].find((one) => one instanceof Error);
  const failed = failure instanceof Error ? failure.message : null;
  useEffect(() => {
    if (failed !== null) reportWidgetError("supplier-balances", new Error(failed));
  }, [failed]);

  const retry = () => setLetGo(true);
  if (isLoading) return { state: "waiting" };
  if (!allowed) return { state: "withheld" };
  if (plan instanceof Error || first instanceof Error) return { state: "failed", retry };
  if (plan === undefined) return { state: "waiting" };
  if (!included) return { state: "plan" };
  if (first === undefined) return { state: "waiting" };

  const answered: BalancePage[] = [];
  for (const page of [first, second, third, fourth, fifth]) {
    if (page === undefined || page instanceof Error) break;
    answered.push(page);
    if (page.isDone) break;
  }
  const last = answered[answered.length - 1];
  const rows = [...new Map(answered.flatMap(({ page }) => page).map((row) => [row.supplierId, row])).values()];
  const unread = rows.filter((row) => !row.complete).length;
  const cutShort = failed !== null;
  const reachedAll = start === null && last.isDone;
  const nextStart = answered.length === 5 && !last.isDone ? last.continueCursor : null;
  return {
    state: "open",
    accounts: {
      rows,
      checking: !cutShort && answered.length < 5 && !last.isDone,
      cutShort,
      reachedAll,
      everything: reachedAll && unread === 0,
      unread,
      today: dayInAmman(nowMs),
      ...(nextStart !== null && { next: () => setStarts([...starts, nextStart]) }),
      ...(starts.length > 1 && { before: () => setStarts(starts.slice(0, -1)) }),
      retry,
    },
  };
}
