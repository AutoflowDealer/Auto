/**
 * SCRUM-1207 approvals feed: the requests that move or recognise money. Each spec mirrors the permission of its
 * approve mutation; see the table in docs/adr/2026-12-23-scrum1207-approval-feed.md.
 */
import type { Doc } from "../_generated/dataModel";
import { tableKind, type ApprovalEnv, type ApprovalKindSpec } from "./approvalShared";
import { isCustomerCreditPayoutDisabled } from "./customerCreditPayoutContainment";
import { isLegacyCollectionRefundDisabled } from "./legacyCollectionRefundContainment";
import { recordedCurrencyOf } from "./manualJournalSnapshot";
import { fromMinorUnits } from "./money";
import { PERMISSIONS } from "./permissions";

const refund = tableKind<Doc<"retainedCreditRefundRequests">>({
  kind: "REFUND",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("retainedCreditRefundRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
    waitsForOther: row.requestedBy === env.userId,
    details: async () => ({
      amount: fromMinorUnits(row.amountMinor, row.currency),
      currency: row.currency,
      reason: row.reason,
      ...(await env.customer(row.customerId)),
      approvalBlocked: isCustomerCreditPayoutDisabled() ? true : undefined,
    }),
  }),
});

const collection = tableKind<Doc<"collectionApprovalRequests">>({
  kind: "COLLECTION",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("collectionApprovalRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  entry: async (env, row) => {
    // `respondToApproval` needs the receivable before it takes either answer.
    const receivable = await env.ctx.db.get(row.receivableId);
    if (receivable?.orgId !== env.orgId) return null;
    return {
      id: row._id,
      askedAt: row.createdAt,
      askedBy: row.requestedBy,
      waitsForOther: row.requestedBy === env.userId,
      details: async () => ({
        requestType: row.requestType,
        amount: row.requestedAmount,
        currency: row.requestedAmount === undefined ? undefined : await env.currency(),
        newDueDate: row.requestedDueDate,
        reason: row.reason,
        ...(await env.customer(row.customerId)),
        approvalBlocked: row.requestType === "REFUND" && isLegacyCollectionRefundDisabled() ? true : undefined,
      }),
    };
  },
});

const cashDrawer = tableKind<Doc<"cashierReconciliations">>({
  kind: "CASH_DRAWER",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("cashierReconciliations")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "SUBMITTED")).take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.cashierId,
    waitsForOther: row.cashierId === env.userId,
    // The count figures and the cashier's note are read today only with view:finance.
    details: async () => env.has(PERMISSIONS.VIEW_FINANCE)
      ? {
          businessDate: row.businessDate,
          expectedCash: row.expectedCash,
          countedCash: row.countedCash,
          difference: row.difference,
          currency: await env.currency(),
          reason: row.notes,
        }
      : { businessDate: row.businessDate, withheld: ["FIGURES" as const] },
  }),
});

const manualJournal = tableKind<Doc<"manualJournalDrafts">>({
  kind: "MANUAL_JOURNAL",
  permission: PERMISSIONS.MANAGE_FINANCE,
  personOnly: true,
  plan: "accounting",
  waitingRows: (env, take) => env.ctx.db.query("manualJournalDrafts")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING_APPROVAL")).take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.createdBy,
    waitsForOther: row.createdBy === env.userId,
    details: async () => {
      // Without its own saved currency the amounts mean nothing, and approval refuses the draft.
      const currency = recordedCurrencyOf(row);
      return currency === null
        ? { reason: row.memo, approvalBlocked: true, withheld: ["FIGURES" as const] }
        : {
            amount: fromMinorUnits(row.lines.reduce((sum, line) => sum + line.debitMinor, 0), currency),
            currency,
            reason: row.memo,
          };
    },
  }),
});

const payrollRows = (env: ApprovalEnv, status: "DRAFT" | "NEEDS_REAPPROVAL", take: number) =>
  env.ctx.db.query("payrollRuns")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", status)).take(take);

const payroll = tableKind<Doc<"payrollRuns">>({
  kind: "PAYROLL",
  permission: PERMISSIONS.MANAGE_PAYROLL,
  waitingRows: async (env, take) =>
    (await Promise.all([payrollRows(env, "DRAFT", take), payrollRows(env, "NEEDS_REAPPROVAL", take)]))
      .flat().sort((a, b) => a.createdAt - b.createdAt).slice(0, take),
  entry: async (env, row) => {
    // Approval refuses a non-owner the run pays. The read is bounded by that person's own payslips.
    const paidByIt = !env.isOwner && (await env.ctx.db.query("payrollItems")
      .withIndex("by_org_user", (q) => q.eq("orgId", env.orgId).eq("userId", env.userId))
      .order("desc")
      .filter((q) => q.eq(q.field("runId"), row._id))
      .first()) !== null;
    return {
      id: row._id,
      askedAt: row.createdAt,
      askedBy: row.createdBy,
      waitsForOther: paidByIt,
      details: async () => ({
        subject: `${row.periodMonth}/${row.periodYear}`,
        ...(env.has(PERMISSIONS.VIEW_PAYROLL)
          ? { amount: fromMinorUnits(row.totalNetMinor, row.currency), currency: row.currency, reason: row.reapprovalReason }
          : { withheld: ["FIGURES" as const] }),
      }),
    };
  },
});

export const MONEY_KINDS: ApprovalKindSpec[] = [refund, collection, cashDrawer, manualJournal, payroll];
