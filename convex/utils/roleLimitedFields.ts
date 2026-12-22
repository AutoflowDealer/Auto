/**
 * What of a stored row a caller may be handed (SCRUM-728, SCRUM-31). See
 * docs/adr/2026-12-22-scrum526-role-limited-reads.md.
 */
import type { Doc } from "../_generated/dataModel";
import type { NotificationType } from "../../lib/notifications/types";
import { PERMISSIONS, isSystemOwnerRole, type Permission } from "./permissions";

/**
 * "AUDIENCE": the writer already chooses recipients for the figure. `anyOf`: holding one of them reads it.
 * `allOf`: every one is needed.
 */
type AmountReaders = "AUDIENCE" | { anyOf: readonly Permission[] } | { allOf: readonly Permission[] };

const FINANCE: AmountReaders = { anyOf: [PERMISSIONS.VIEW_FINANCE] };
// An approver is served the amount. With no requested amount it is the receivable's outstanding balance, which
// listApprovals does not show an approver: unchanged behaviour, so they know the size of what they are asked to
// cancel or reschedule, awaiting an owner ruling.
const FINANCE_OR_APPROVER: AmountReaders = { anyOf: [PERMISSIONS.VIEW_FINANCE, PERMISSIONS.APPROVE_REQUESTS] };
const DEPOSIT: AmountReaders = { anyOf: [PERMISSIONS.VIEW_SALES, PERMISSIONS.VIEW_VEHICLES] };
// expenses.list hides vehicle-linked rows from a reader without cost access.
const EXPENSE: AmountReaders = { allOf: [PERMISSIONS.VIEW_EXPENSES, PERMISSIONS.VIEW_COST_PRICE] };

/**
 * Who may be handed `data.amount`, by notification type. A type that is not listed loses the amount, so a
 * new one cannot disclose by omission.
 */
export const NOTIFICATION_AMOUNT_READERS: Partial<Record<NotificationType, AmountReaders>> = {
  // SCRUM-31: the disbursement notice reuses this type, and its sentence never prints an amount.
  "application.created": { anyOf: [] },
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
  "expense.created": EXPENSE,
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
  if (role && readers) {
    const holds = (permission: Permission) => isSystemOwnerRole(role) || role.permissions.includes(permission);
    if ("anyOf" in readers ? readers.anyOf.some(holds) : readers.allOf.every(holds)) return data;
  }
  return withoutAmount(data);
}

/** A copy of `data` with no `amount`. */
export function withoutAmount<T extends Record<string, unknown> | undefined>(data: T): T {
  if (data?.amount === undefined) return data;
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
