/**
 * SCRUM-1207 approvals feed: the requests that move or recognise money. Each spec mirrors the permission of its
 * approve mutation; see the table in docs/adr/2026-12-23-scrum1207-approval-feed.md.
 */
import type { Doc } from "../_generated/dataModel";
import { tableKind, type ApprovalKindSpec } from "./approvalShared";
import { isCustomerCreditPayoutDisabled } from "./customerCreditPayoutContainment";
import { isLegacyCollectionRefundDisabled } from "./legacyCollectionRefundContainment";
import { fromMinorUnits } from "./money";
import { PERMISSIONS } from "./permissions";

const refund = tableKind<Doc<"retainedCreditRefundRequests">>({
  kind: "REFUND",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("retainedCreditRefundRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("retainedCreditRefundRequests")
    .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
    waitsForOther: row.requestedBy === env.userId,
    decidedAt: row.decidedAt,
    decidedBy: row.decidedBy,
    refused: row.status === "REJECTED",
    details: async () => ({
      amount: fromMinorUnits(row.amountMinor, row.currency),
      currency: row.currency,
      reason: row.reason,
      decisionNote: row.decisionNotes,
      customerId: row.customerId,
      customerName: await env.customerName(row.customerId),
      approvalBlocked: row.status === "PENDING" && isCustomerCreditPayoutDisabled() ? true : undefined,
    }),
  }),
});

const collection = tableKind<Doc<"collectionApprovalRequests">>({
  kind: "COLLECTION",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("collectionApprovalRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "PENDING")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("collectionApprovalRequests")
    .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.requestedBy,
    waitsForOther: row.requestedBy === env.userId,
    decidedAt: row.decidedAt,
    decidedBy: row.decidedBy,
    refused: row.status === "REJECTED",
    details: async () => ({
      requestType: row.requestType,
      amount: row.requestedAmount,
      currency: row.requestedAmount === undefined ? undefined : await env.currency(),
      newDueDate: row.requestedDueDate,
      reason: row.reason,
      decisionNote: row.decisionNotes,
      customerId: row.customerId,
      customerName: await env.customerName(row.customerId),
      approvalBlocked: row.status === "PENDING" && row.requestType === "REFUND" && isLegacyCollectionRefundDisabled()
        ? true : undefined,
    }),
  }),
});

const cashDrawer = tableKind<Doc<"cashierReconciliations">>({
  kind: "CASH_DRAWER",
  permission: PERMISSIONS.APPROVE_REQUESTS,
  waitingRows: (env, take) => env.ctx.db.query("cashierReconciliations")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", "SUBMITTED")).take(take),
  decidedRows: (env, before, take) => env.ctx.db.query("cashierReconciliations")
    .withIndex("by_org_reviewedAt", (q) => q.eq("orgId", env.orgId).gt("reviewedAt", 0).lt("reviewedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.cashierId,
    waitsForOther: row.cashierId === env.userId,
    decidedAt: row.reviewedAt,
    decidedBy: row.reviewedBy,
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
  decidedRows: (env, before, take) => env.ctx.db.query("manualJournalDrafts")
    .withIndex("by_org_decidedAt", (q) => q.eq("orgId", env.orgId).gt("decidedAt", 0).lt("decidedAt", before))
    .order("desc").take(take),
  entry: (env, row) => ({
    id: row._id,
    askedAt: row.createdAt,
    askedBy: row.createdBy,
    waitsForOther: row.createdBy === env.userId,
    decidedAt: row.decidedAt,
    decidedBy: row.reviewedBy,
    refused: row.status === "REJECTED",
    details: async () => {
      const currency = row.currency ?? (await env.currency());
      return {
        amount: fromMinorUnits(row.lines.reduce((sum, line) => sum + line.debitMinor, 0), currency),
        currency,
        reason: row.memo,
        decisionNote: row.rejectionReason,
      };
    },
  }),
});

/** A run's lines read to find whether the person is paid by it. */
const RUN_LINES = 500;

const payrollWaiting = (status: "DRAFT" | "NEEDS_REAPPROVAL") =>
  (env: Parameters<ApprovalKindSpec["waiting"]>[0], take: number) => env.ctx.db.query("payrollRuns")
    .withIndex("by_org_status", (q) => q.eq("orgId", env.orgId).eq("status", status)).take(take);

const payroll = tableKind<Doc<"payrollRuns">>({
  kind: "PAYROLL",
  permission: PERMISSIONS.MANAGE_PAYROLL,
  waitingRows: async (env, take) =>
    (await Promise.all([payrollWaiting("DRAFT")(env, take), payrollWaiting("NEEDS_REAPPROVAL")(env, take)]))
      .flat().sort((a, b) => a.createdAt - b.createdAt).slice(0, take),
  decidedRows: (env, before, take) => env.ctx.db.query("payrollRuns")
    .withIndex("by_org_approvedAt", (q) => q.eq("orgId", env.orgId).gt("approvedAt", 0).lt("approvedAt", before))
    .order("desc").take(take),
  entry: async (env, row) => {
    const pending = row.status === "DRAFT" || row.status === "NEEDS_REAPPROVAL";
    const paidByIt = pending && !env.isOwner && (await env.ctx.db.query("payrollItems")
      .withIndex("by_run", (q) => q.eq("runId", row._id)).take(RUN_LINES))
      .some((item) => item.userId === env.userId);
    return {
      id: row._id,
      askedAt: row.createdAt,
      askedBy: row.createdBy,
      waitsForOther: paidByIt,
      decidedAt: row.approvedAt,
      decidedBy: row.approvedBy,
      refused: false,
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
