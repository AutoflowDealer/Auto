import { useEffect, useMemo, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayScale } from "@/lib/moneyDisplay";
import { keyOf, type ListedKind, type OrgId, type Request } from "./approvalItems";
import { RequestRow, type Page } from "./RequestParts";

/** The kinds' own lists keep amounts in the smallest unit; the feed, and so this page, in the whole one. */
const whole = (minor: number, currency: string) => minor / 10 ** moneyDisplayScale(currency);

type Refund = FunctionReturnType<typeof api.retainedCreditRefunds.listRetainedCreditRefundApprovalQueue>["page"][number];
const refundOf = (row: Refund): Request => ({
  kind: "REFUND",
  id: row._id,
  askedAt: row.createdAt,
  askedByName: row.requestedByName,
  customerName: row.customerName,
  amount: whole(row.amountMinor, row.currency),
  currency: row.currency,
  reason: row.reason,
  waitsForOther: row.requestedByMe,
  approvalBlocked: row.payoutAvailable ? undefined : true,
});

type Balance = FunctionReturnType<typeof api.cashBalanceViews.listCashBalancePendingApprovals>["page"][number];
const balanceOf = (row: Balance): Request => ({
  kind: "CASH_BALANCE",
  id: row.approvalId,
  askedAt: row.requestedAt,
  askedByName: row.requestedByName ?? undefined,
  customerName: row.customerName ?? undefined,
  vehicleLabel: row.vehicleLabel ?? undefined,
  amount: whole(row.balanceMinor, row.currency),
  invoiceAmount: whole(row.invoiceMinor, row.currency),
  paidAmount: whole(row.appliedMinor, row.currency),
  currency: row.currency,
  promisedDate: row.promisedDate,
  reason: row.reason,
  waitsForOther: row.decisionMode === "OWN_REQUEST" || row.decisionMode === "SESSION_REFUSED",
  approvalBlocked: row.approvalAvailable ? undefined : true,
});

type NoCosts = FunctionReturnType<typeof api.cashDealCloseout.listPendingNoCostConfirmations>["page"][number];
const noCostsOf = (row: NoCosts): Request => ({
  kind: "NO_COSTS",
  id: row.applicationId,
  applicationId: row.applicationId,
  declarationVersion: row.confirmVersion,
  subject: row.dealReference,
  // This list does not say who declared it or when; <AskedBy> leaves the line out.
  askedAt: 0,
  askedByName: undefined,
  waitsForOther: false,
});

type Props = Readonly<{
  page: Page;
  /** What the page already shows, or what was decided: not repeated here. */
  known: ReadonlySet<string>;
  /** The dialog has to find these requests as well. */
  onRows: (kind: ListedKind, rows: readonly Request[]) => void;
}>;
type List = Readonly<{
  rows: readonly Request[];
  status: "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";
  loadMore: (count: number) => void;
}>;

function Rows({ page, known, onRows, kind, list: { rows, status, loadMore } }: Props & { kind: ListedKind; list: List }) {
  const { t } = page.say;
  useEffect(() => {
    onRows(kind, rows);
    return () => onRows(kind, []);
  }, [kind, rows, onRows]);
  const later = rows.filter((item) => !known.has(keyOf(item)));
  const loading = status === "LoadingFirstPage" || status === "LoadingMore";
  return (
    <section data-testid={`approvals-more-${kind}`} aria-labelledby={`approvals-more-${kind}`} className="space-y-3">
      <h2 id={`approvals-more-${kind}`} className="text-xl font-extrabold">
        {interpolate(t("ApvMoreTitle"), { kind: t(`ApvKind_${kind}`) })}
      </h2>
      {later.length > 0 && (
        <ul className="border-t">
          {later.map((item) => (
            <RequestRow key={keyOf(item)} page={page} item={item} />
          ))}
        </ul>
      )}
      {loading && <p role="status">{t("ApvLoading")}</p>}
      {status === "CanLoadMore" && (
        <button type="button" onClick={() => loadMore(PAGE[kind])} className={outlineButton}>
          {t("ApvMoreLoad")}
        </button>
      )}
      {status === "Exhausted" && later.length === 0 && <p className="text-muted-foreground">{t("ApvMoreNone")}</p>}
    </section>
  );
}

const PAGE: Readonly<Record<ListedKind, number>> = { REFUND: 25, CASH_BALANCE: 25, NO_COSTS: 10 };

// One component for each list: the contract check reads every query where it is asked.
function Refunds({ orgId, ...props }: Props & { orgId: OrgId }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.retainedCreditRefunds.listRetainedCreditRefundApprovalQueue,
    { orgId },
    { initialNumItems: PAGE.REFUND },
  );
  const rows = useMemo(() => results.map(refundOf), [results]);
  return <Rows {...props} kind="REFUND" list={{ rows, status, loadMore }} />;
}

function Balances({ orgId, ...props }: Props & { orgId: OrgId }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.cashBalanceViews.listCashBalancePendingApprovals,
    { orgId },
    { initialNumItems: PAGE.CASH_BALANCE },
  );
  const rows = useMemo(() => results.map(balanceOf), [results]);
  return <Rows {...props} kind="CASH_BALANCE" list={{ rows, status, loadMore }} />;
}

function Declarations({ orgId, ...props }: Props & { orgId: OrgId }) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.cashDealCloseout.listPendingNoCostConfirmations,
    { orgId },
    { initialNumItems: PAGE.NO_COSTS },
  );
  const rows = useMemo(() => results.map(noCostsOf), [results]);
  return <Rows {...props} kind="NO_COSTS" list={{ rows, status, loadMore }} />;
}
const LISTS = { REFUND: Refunds, CASH_BALANCE: Balances, NO_COSTS: Declarations } satisfies Record<ListedKind, unknown>;

/** The requests of one kind that the feed cut, from the kind's own list. It is read only once asked for. */
export function MoreRequests({ kind, ...props }: Props & { kind: ListedKind }) {
  const { orgId, say } = props.page;
  const { t } = say;
  // Each attempt is a new boundary; 0 is before the first.
  const [attempt, setAttempt] = useState(0);
  const again = () => setAttempt((count) => count + 1);
  if (attempt === 0)
    return (
      <button type="button" onClick={again} className={outlineButton}>
        {interpolate(t("ApvMore"), { kind: t(`ApvKind_${kind}`) })}
      </button>
    );
  const List = LISTS[kind];
  return (
    <MoneySurfaceErrorBoundary
      key={attempt}
      fallback={
        <div role="alert" className="space-y-3">
          <p className="font-bold">
            {t(`ApvKind_${kind}`)}: {t("ApvFailedPart")}
          </p>
          <button type="button" onClick={again} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        </div>
      }
    >
      <List {...props} orgId={orgId} />
    </MoneySurfaceErrorBoundary>
  );
}
