import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import type { OrgId, Read, Request, Waiting } from "./approvalItems";

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;
const NONE: RequestForQueries = {};

/** One read that hands a failure back instead of throwing it. `asked` null asks nothing. */
function useRead(asked: RequestForQueries | null, name: string): { read: Read<unknown>; retry: () => void } {
  const [letGo, setLetGo] = useState(false);
  const answer: unknown = useQueries(asked && !letGo ? asked : NONE).read;
  const failure = answer instanceof Error ? answer.message : null;
  useEffect(() => {
    if (failure !== null) reportWidgetError(name, new Error(failure));
  }, [failure, name]);
  const retry = () => {
    setLetGo(true);
    setTimeout(() => setLetGo(false), LET_GO_MS);
  };
  if (failure !== null) return { read: { state: "failed", retry }, retry };
  return { read: answer === undefined ? { state: "loading" } : { state: "ready", data: answer }, retry };
}

/** Everything that waits for a decision this person may give. */
export function useWaiting(orgId: OrgId): Read<Waiting> {
  const asked = useMemo((): RequestForQueries => ({ read: { query: api.approvalFeed.waiting, args: { orgId } } }), [orgId]);
  return useRead(asked, "approvals").read as Read<Waiting>;
}

/**
 * The number beside Approvals in the menus, from the same feed as the page. "+" says there are, or may be, more.
 * No number while the answer is on its way, failed, or found nothing: a menu cannot say why, the page does.
 */
export function useWaitingCount(orgId: OrgId | null | undefined, mayApprove: boolean): string | undefined {
  const asked = useMemo(
    (): RequestForQueries | null =>
      orgId && mayApprove ? { read: { query: api.approvalFeed.waitingCount, args: { orgId } } } : null,
    [orgId, mayApprove],
  );
  const { read } = useRead(asked, "approvals-count");
  if (read.state !== "ready") return undefined;
  const { count, more, unread } = read.data as FunctionReturnType<typeof api.approvalFeed.waitingCount>;
  return count > 0 ? `${count}${more || unread ? "+" : ""}` : undefined;
}

type Prices =FunctionReturnType<typeof api.approvals.listPendingApprovals>;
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

function restQuery(orgId: OrgId, kind: Request["kind"]): RequestForQueries | null {
  if (kind === "PROFIT") return { read: { query: api.approvals.listPendingApprovals, args: { orgId } } };
  if (kind === "VEHICLE_EDIT") return { read: { query: api.vehicleEdits.listPending, args: { orgId } } };
  if (kind === "REFUND") {
    return {
      read: {
        query: api.retainedCreditRefunds.listRetainedCreditRefundApprovalQueue,
        args: { orgId, paginationOpts: { numItems: 100, cursor: null } },
      },
    };
  }
  if (kind === "CASH_BALANCE") {
    return {
      read: {
        query: api.cashBalanceViews.listCashBalancePendingApprovals,
        args: { orgId, paginationOpts: { numItems: 50, cursor: null } },
      },
    };
  }
  return null;
}

function pick({ kind, id }: Request, answer: unknown): Rest | null {
  let rest: Rest = {};
  if (kind === "PROFIT") rest = { price: (answer as Prices).find(({ _id }) => _id === id) };
  if (kind === "VEHICLE_EDIT") rest = { edit: (answer as Edits).find(({ _id }) => _id === id) };
  if (kind === "REFUND") rest = { refund: (answer as Refunds).page.find(({ _id }) => _id === id) };
  if (kind === "CASH_BALANCE") rest = { balance: (answer as Balances).page.find(({ approvalId }) => approvalId === id) };
  return Object.values(rest).some(Boolean) ? rest : null;
}

/**
 * The rest of one request, read only while the request is open in front of someone. A request the
 * read does not hold counts as failed: the screen then says so, and does not call the rest empty.
 */
export function useRest(orgId: OrgId, item: Request): Read<Rest> {
  const asked = useMemo(() => restQuery(orgId, item.kind), [orgId, item.kind]);
  const { read, retry } = useRead(asked, "approval-details");
  // Kept once read: a request that is decided leaves its list while its dialog is still open.
  const [kept, keep] = useState<{ answer: unknown; rest: Rest } | null>(null);
  if (asked === null) return { state: "ready", data: {} };
  if (read.state === "ready" && read.data !== kept?.answer) {
    const rest = pick(item, read.data);
    if (rest) keep({ answer: read.data, rest });
    else if (!kept) return { state: "failed", retry };
  }
  if (kept) return { state: "ready", data: kept.rest };
  return read.state === "failed" ? read : { state: "loading" };
}
