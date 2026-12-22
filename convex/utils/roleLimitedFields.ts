/**
 * What of a stored row a caller may be handed (SCRUM-728, SCRUM-31). See
 * docs/adr/2026-12-22-scrum526-role-limited-reads.md.
 */
import type { Doc } from "../_generated/dataModel";
import type { NotificationType } from "../../lib/notifications/types";
import { PERMISSIONS, isSystemOwnerRole, type Permission } from "./permissions";

/** "AUDIENCE": the writer already chooses recipients for the figure. A list: any one of these reads it. */
type AmountReaders = "AUDIENCE" | readonly Permission[];

const FINANCE: readonly Permission[] = [PERMISSIONS.VIEW_FINANCE];
// listApprovals shows the request, amount included, to its approver.
const FINANCE_OR_APPROVER: readonly Permission[] = [PERMISSIONS.VIEW_FINANCE, PERMISSIONS.APPROVE_REQUESTS];
const DEPOSIT: readonly Permission[] = [PERMISSIONS.VIEW_SALES, PERMISSIONS.VIEW_VEHICLES];

/**
 * Who may be handed `data.amount`, by notification type. A type that is not listed loses the amount, so a
 * new one cannot disclose by omission.
 */
export const NOTIFICATION_AMOUNT_READERS: Partial<Record<NotificationType, AmountReaders>> = {
  // SCRUM-31: the disbursement notice reuses this type, and its sentence never prints an amount.
  "application.created": [],
  "collection.approval_requested": FINANCE_OR_APPROVER,
  "collection.reconciliation_submitted": FINANCE,
  "collection.cheque_returned": FINANCE,
  "collection.payment_recorded": FINANCE,
  "collection.receivable_created": FINANCE,
  "collection.plan_created": FINANCE,
  "transaction.recorded": FINANCE,
  "deposit.created": DEPOSIT,
  "deposit.released": DEPOSIT,
  "deposit.expired": DEPOSIT,
  "expense.created": [PERMISSIONS.VIEW_EXPENSES],
  "collection.approval_responded": "AUDIENCE",
  "depositRequest.created": "AUDIENCE",
  "depositRequest.confirmed": "AUDIENCE",
  "depositRequest.rejected": "AUDIENCE",
  "accounting.prepaidCorrectionRequested": "AUDIENCE",
  "accounting.supplierObligationDue": "AUDIENCE",
  "accounting.supplierObligationOverdue": "AUDIENCE",
};

/** Notification `data` as a holder of `role` may be handed it: the same object, or a copy without `amount`. */
export function notificationDataForRole<T extends Record<string, unknown> | undefined>(
  type: string | undefined,
  data: T,
  role: Doc<"roles"> | null
): T {
  if (data?.amount === undefined) return data;
  const readers = NOTIFICATION_AMOUNT_READERS[type as NotificationType];
  if (readers === "AUDIENCE") return data;
  if (role && readers?.some((permission) => isSystemOwnerRole(role) || role.permissions.includes(permission))) return data;
  const rest: Record<string, unknown> = { ...data };
  delete rest.amount;
  return rest as T;
}

/** The fields `accountingOutbox.listPending` serves. Named one by one: a new column is not served by default. */
export function outboxListRow(row: Doc<"pendingAccountingEvents">) {
  return {
    _id: row._id,
    _creationTime: row._creationTime,
    kind: row.kind,
    status: row.status,
    eventType: row.eventType,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    accountingDate: row.accountingDate,
    attempts: row.attempts,
    createdAt: row.createdAt,
    idempotencyKey: row.idempotencyKey,
    reason: row.reason,
    lastError: row.lastError,
    payload: row.payload,
  };
}
