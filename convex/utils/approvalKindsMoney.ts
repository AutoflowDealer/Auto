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
  asked: (row) => ({ id: row._id, askedAt: row.createdAt, askedBy: row.requestedBy }),
  gate: (env, row) => ({ waitsForOther: row.requestedBy === env.userId }),
  details: async (env, row) => ({
    amount: fromMinorUnits(row.amountMinor, row.currency),
    currency: row.currency,
    reason: row.reason,
    ...(await env.customer(row.customerId)),
    approvalBlocked: isCustomerCreditPayoutDisabled() ? true : undefined,
  }),
  history: {
    rows: (env, before) => env.ctx.db.query("retainedCreditRefundRequests")
      .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
      .order("desc"),
    at: (row) => row.decidedAt,
    // EXECUTED and CANCELLED come after an approval and leave it standing.
    answer: (row) => ({ decidedBy: row.decidedBy, refused: row.status === "REJECTED", note: row.decisionNotes }),
  },
});

const collection = tableKind<Doc<"collectionApprovalRequests">>({
  kind: "COLLECTION",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("collectionApprovalRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  asked: (row) => ({ id: row._id, askedAt: row.createdAt, askedBy: row.requestedBy }),
  gate: async (env, row) => {
    // `respondToApproval` needs the receivable before it takes either answer.
    const receivable = await env.ctx.db.get(row.receivableId);
    return receivable?.orgId === env.orgId ? { waitsForOther: row.requestedBy === env.userId } : null;
  },
  details: async (env, row) => ({
    requestType: row.requestType,
    amount: row.requestedAmount,
    currency: row.requestedAmount === undefined ? undefined : await env.currency(),
    newDueDate: row.requestedDueDate,
    reason: row.reason,
    ...(await env.customer(row.customerId)),
    approvalBlocked: row.requestType === "REFUND" && isLegacyCollectionRefundDisabled() ? true : undefined,
  }),
  history: {
    rows: (env, before) => env.ctx.db.query("collectionApprovalRequests")
      .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
      .order("desc"),
    at: (row) => row.decidedAt,
    answer: (row) => ({ decidedBy: row.decidedBy, refused: row.status === "REJECTED", note: row.decisionNotes }),
  },
});

const cashDrawer = tableKind<Doc<"cashierReconciliations">>({
  kind: "CASH_DRAWER",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("cashierReconciliations")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "SUBMITTED")).take(take),
  asked: (row) => ({ id: row._id, askedAt: row.createdAt, askedBy: row.cashierId }),
  gate: (env, row) => ({ waitsForOther: row.cashierId === env.userId }),
  // The count figures and the note are read today only with view:finance.
  details: async (env, row) => env.has(PERMISSIONS.VIEW_FINANCE)
    ? {
        businessDate: row.businessDate,
        expectedCash: row.expectedCash,
        countedCash: row.countedCash,
        difference: row.difference,
        currency: await env.currency(),
        reason: row.notes,
      }
    : { businessDate: row.businessDate, withheld: ["FIGURES" as const] },
  history: {
    rows: (env, before) => env.ctx.db.query("cashierReconciliations")
      .withIndex("by_org_reviewedAt", (q) => q.eq("orgId", env.orgId).gt("reviewedAt", 0).lt("reviewedAt", before))
      .order("desc"),
    at: (row) => row.reviewedAt,
    // The reviewer's note replaces the cashier's on the row, so there is no separate decision note.
    answer: (row) => ({ decidedBy: row.reviewedBy, refused: row.status === "REJECTED" }),
  },
});

const manualJournal = tableKind<Doc<"manualJournalDrafts">>({
  kind: "MANUAL_JOURNAL",
  permission: PERMISSIONS.MANAGE_FINANCE,
  personOnly: true,
  plan: "accounting",
  waitingRows: (env, take) => env.ctx.db.query("manualJournalDrafts")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING_APPROVAL")).take(take),
  asked: (row) => ({ id: row._id, askedAt: row.createdAt, askedBy: row.createdBy }),
  gate: (env, row) => ({ waitsForOther: row.createdBy === env.userId }),
  details: async (_env, row) => {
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
  history: {
    rows: (env, before) => env.ctx.db.query("manualJournalDrafts")
      .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
      .order("desc"),
    at: (row) => row.decidedAt,
    answer: (row) => ({ decidedBy: row.reviewedBy, refused: row.status === "REJECTED", note: row.rejectionReason }),
  },
});

const payrollRows = (env: ApprovalEnv, status: "DRAFT" | "NEEDS_REAPPROVAL", take: number) =>
  env.ctx.db.query("payrollRuns")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", status)).take(take);

const payrollSubject = (row: Doc<"payrollRuns">) => `${row.periodMonth}/${row.periodYear}`;

const payroll = tableKind<Doc<"payrollRuns">>({
  kind: "PAYROLL",
  permission: PERMISSIONS.MANAGE_PAYROLL,
  waitingRows: async (env, take) =>
    (await Promise.all([payrollRows(env, "DRAFT", take), payrollRows(env, "NEEDS_REAPPROVAL", take)]))
      .flat().sort((a, b) => a.createdAt - b.createdAt).slice(0, take),
  asked: (row) => ({ id: row._id, askedAt: row.createdAt, askedBy: row.createdBy }),
  gate: async (env, row) => {
    // Approval refuses a non-owner the run pays.
    const paidByIt = !env.isOwner && (await env.ctx.db.query("payrollItems")
      .withIndex("by_org_user_run", (q) => q.eq("orgId", env.orgId).eq("userId", env.userId).eq("runId", row._id))
      .first()) !== null;
    return { waitsForOther: paidByIt };
  },
  // No total for anyone: approval recalculates the run, so the saved total may not be what is approved.
  details: async (env, row) => ({
    subject: payrollSubject(row),
    requestType: row.status,
    ...(env.has(PERMISSIONS.VIEW_PAYROLL)
      ? { reason: row.reapprovalReason }
      : { withheld: ["FIGURES" as const] }),
  }),
  history: {
    rows: (env, before) => env.ctx.db.query("payrollRuns")
      .withIndex("by_org_approvedAt", (q) => q.eq("orgId", env.orgId).gt("approvedAt", 0).lt("approvedAt", before))
      .order("desc"),
    at: (row) => row.approvedAt,
    answer: (row) => ({ decidedBy: row.approvedBy, refused: false }),
    // The total frozen at approval. A run approved before it was kept shows none.
    details: async (env, row) => {
      const subject = payrollSubject(row);
      if (!env.has(PERMISSIONS.VIEW_PAYROLL)) return { subject, withheld: ["FIGURES" as const] };
      return row.approvedNetMinor === undefined
        ? { subject }
        : { subject, amount: fromMinorUnits(row.approvedNetMinor, row.currency), currency: row.currency };
    },
  },
});

export const MONEY_KINDS: ApprovalKindSpec[] = [refund, collection, cashDrawer, manualJournal, payroll];
