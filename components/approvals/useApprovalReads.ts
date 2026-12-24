import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { mainNavigation, navItemPermitted } from "@/lib/navigation";
import type { OrgId, Read, Request, Waiting } from "./approvalItems";

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** While `letGo` is true the hook asks for nothing. */
function useAskAgain() {
  const [letGo, setLetGo] = useState(false);
  const askAgain = useCallback(() => {
    setLetGo(true);
    setTimeout(() => setLetGo(false), LET_GO_MS);
  }, []);
  return { letGo, askAgain };
}

/**
 * One answer of `useQueries`, which hands a failure back where `useQuery` throws it. Each hook calls
 * `useQueries` itself, on requests written out in place: the contract-skew check cannot follow a
 * request map through a helper (SCRUM-711).
 */
function useAnswer<T>(widget: string, answer: unknown, askAgain: () => void): Read<T> {
  const failure = answer instanceof Error ? answer.message : null;
  useEffect(() => {
    if (failure !== null) reportWidgetError(widget, new Error(failure));
  }, [failure, widget]);
  if (failure !== null) return { state: "failed", retry: askAgain };
  return answer === undefined ? { state: "loading" } : { state: "ready", data: answer as T };
}

/** Everything that waits for a decision this person may give. */
export function useWaiting(orgId: OrgId): Read<Waiting> {
  const { letGo, askAgain } = useAskAgain();
  const queries = useMemo(
    (): RequestForQueries => (letGo ? {} : { read: { query: api.approvalFeed.waiting, args: { orgId } } }),
    [orgId, letGo],
  );
  return useAnswer<Waiting>("approvals", useQueries(queries).read, askAgain);
}

const approvalsEntry = mainNavigation.find(({ name }) => name === "Approvals");

/**
 * The number beside Approvals in the menus, from the same feed as the page and for everybody who has the page in
 * the menu. "+" says there are, or may be, more. No number while the answer is on its way, failed, or found
 * nothing: a menu cannot say why, the page does.
 */
export function useWaitingCount(orgId: OrgId | null | undefined, permissions: readonly string[]): string | undefined {
  const { letGo, askAgain } = useAskAgain();
  const mayOpen = approvalsEntry !== undefined && navItemPermitted(approvalsEntry, permissions);
  const queries = useMemo(
    (): RequestForQueries =>
      orgId && mayOpen && !letGo ? { read: { query: api.approvalFeed.waitingCount, args: { orgId } } } : {},
    [orgId, mayOpen, letGo],
  );
  const read = useAnswer<FunctionReturnType<typeof api.approvalFeed.waitingCount>>(
    "approvals-count",
    useQueries(queries).read,
    askAgain,
  );
  if (read.state !== "ready") return undefined;
  const { count, more, unread } = read.data;
  return count > 0 ? `${count}${more || unread ? "+" : ""}` : undefined;
}

type Prices = FunctionReturnType<typeof api.approvals.listPendingApprovals>;
type Refunds = FunctionReturnType<typeof api.retainedCreditRefunds.listRetainedCreditRefundApprovalQueue>;
type Balances = FunctionReturnType<typeof api.cashBalanceViews.listCashBalancePendingApprovals>;
type Edits = FunctionReturnType<typeof api.vehicleEdits.listPending>;

/** What the feed leaves out of a request, from the read that the kind already has. */
export type Rest = Readonly<{
  price?: Prices[number];
  refund?: Refunds["page"][number];
  balance?: Balances["page"][number];
  edit?: Edits[number];
}>;

/** The kinds that have such a read. Of every other kind the feed says all there is. */
const HAS_REST: ReadonlySet<Request["kind"]> = new Set(["PROFIT", "VEHICLE_EDIT", "REFUND", "CASH_BALANCE"]);

function pick({ kind, id }: Request, answer: unknown): Rest | null {
  let rest: Rest = {};
  if (kind === "PROFIT") rest = { price: (answer as Prices).find(({ _id }) => _id === id) };
  if (kind === "VEHICLE_EDIT") rest = { edit: (answer as Edits).find(({ _id }) => _id === id) };
  if (kind === "REFUND") rest = { refund: (answer as Refunds).page.find(({ _id }) => _id === id) };
  if (kind === "CASH_BALANCE") rest = { balance: (answer as Balances).page.find(({ approvalId }) => approvalId === id) };
  return Object.values(rest).some(Boolean) ? rest : null;
}

/** The feed starts at the oldest request and these lists at the newest, so an old one is looked for page by page. */
const PAGES_AT_MOST = 20;
const START: Readonly<{ cursor: string | null; page: number }> = { cursor: null, page: 1 };

function cursorAfter({ kind }: Request, answer: unknown): string | null {
  if (kind !== "REFUND" && kind !== "CASH_BALANCE") return null;
  const { isDone, continueCursor } = answer as Refunds | Balances;
  return isDone ? null : continueCursor;
}

/**
 * The rest of one request, read only while the request is open in front of someone. A request the
 * read does not hold counts as failed: the screen then says so, and does not call the rest empty.
 * `keepLast` holds on to what was read while an answer to the request is on its way, because the request
 * then leaves its list; at any other time what can no longer be read is not shown.
 */
export function useRest(orgId: OrgId, item: Request, keepLast = false): Read<Rest> {
  const { kind } = item;
  const { letGo, askAgain } = useAskAgain();
  const [{ cursor, page }, goTo] = useState(START);
  const queries = useMemo((): RequestForQueries => {
    if (letGo) return {};
    if (kind === "PROFIT") return { read: { query: api.approvals.listPendingApprovals, args: { orgId } } };
    if (kind === "VEHICLE_EDIT") return { read: { query: api.vehicleEdits.listPending, args: { orgId } } };
    if (kind === "REFUND") {
      return {
        read: {
          query: api.retainedCreditRefunds.listRetainedCreditRefundApprovalQueue,
          args: { orgId, paginationOpts: { numItems: 100, cursor } },
        },
      };
    }
    if (kind === "CASH_BALANCE") {
      return {
        read: {
          query: api.cashBalanceViews.listCashBalancePendingApprovals,
          args: { orgId, paginationOpts: { numItems: 50, cursor } },
        },
      };
    }
    return {};
  }, [orgId, kind, letGo, cursor]);
  const fromStart = useCallback(() => {
    goTo(START);
    askAgain();
  }, [askAgain]);
  const read = useAnswer<unknown>("approval-details", useQueries(queries).read, fromStart);
  const [last, setLast] = useState<{ answer: unknown; rest: Rest } | null>(null);
  if (!HAS_REST.has(kind)) return { state: "ready", data: {} };
  if (read.state === "ready") {
    if (last && last.answer === read.data) return { state: "ready", data: last.rest };
    const rest = pick(item, read.data);
    if (rest) {
      setLast({ answer: read.data, rest });
      return { state: "ready", data: rest };
    }
  }
  if (last && keepLast) return { state: "ready", data: last.rest };
  if (last) setLast(null);
  if (read.state !== "ready") return read.state === "failed" ? read : { state: "loading" };
  const next = cursorAfter(item, read.data);
  if (next === null || page >= PAGES_AT_MOST) return { state: "failed", retry: fromStart };
  goTo({ cursor: next, page: page + 1 });
  return { state: "loading" };
}
