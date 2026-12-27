import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { planActiveInvoiceReceiptReversal } from "../accounting/invoiceReceiptActivation";
import {
  RECEIPT_APPLICATION_EVENT_TYPE, RECEIPT_APPLICATION_SOURCE_TYPE,
  receiptApplicationIdempotencyKey, receiptApplicationSourceId, type ReceiptRevocationPlan,
} from "../accounting/receiptMovement";
import { occurrenceIdempotencyKey, rehydrateReceiptOccurrence, RECEIPT_EVENT_TYPE, RECEIPT_SOURCE_TYPE } from "../accounting/receiptOccurrence";
import { paidCommissionBlocksInvoiceReopen } from "../utils/commissionBalanceHold";
import { AppErrorCode, throwAppError } from "../utils/errors";
import { FC_RETURN_MESSAGES } from "../utils/fcCheque";
import { findLegacyLedgerRow } from "../utils/receiptVoidEligibility";
import { toMinorUnits } from "../utils/money";
import { ruleCollectionPayment, ruleReceiptCreditApplied } from "../accounting/postingRules";
import { ALLOCATION_HISTORY_PROBE_LIMIT } from "./canonicalReceivables";

type Cheque = Doc<"postDatedCheques">;
type Invoices = Awaited<ReturnType<typeof planActiveInvoiceReceiptReversal>>;

function refuseLineage(): never {
  throwAppError(AppErrorCode.CHEQUE_RETURN_NO_RECEIPT_LINEAGE, FC_RETURN_MESSAGES.CHEQUE_RETURN_NO_RECEIPT_LINEAGE);
}

/** Match the clearing writer, including a receipt that went entirely to customer credit. */
export async function readChequeReceipt(ctx: MutationCtx, cheque: Cheque, currency: string) {
  const rows = await ctx.db.query("collectionPayments")
    .withIndex("by_cheque", q => q.eq("chequeId", cheque._id))
    .take(ALLOCATION_HISTORY_PROBE_LIMIT + 1);
  const posted = rows.filter(row => row.status === "POSTED");
  if (rows.length > ALLOCATION_HISTORY_PROBE_LIMIT || posted.length !== 1 || posted[0].orgId !== cheque.orgId) {
    throwAppError(AppErrorCode.CHEQUE_RETURN_NO_PAYMENT_TO_REVERSE, FC_RETURN_MESSAGES.CHEQUE_RETURN_NO_PAYMENT_TO_REVERSE);
  }
  const payment = posted[0];
  const amount = toMinorUnits(cheque.amount, currency);
  if (!payment.canonicalPaymentId || payment.method !== "CHEQUE" || payment.direction !== "IN" ||
    payment.customerId !== cheque.customerId || payment.receivableId !== cheque.receivableId ||
    !cheque.idempotencyKey || cheque.idempotencyKey !== payment.idempotencyKey ||
    cheque.clearedAt !== payment.paymentDate || payment.vehicleId !== cheque.vehicleId ||
    payment.amount !== cheque.amount || !Number.isSafeInteger(amount) || amount <= 0) refuseLineage();

  const canonical = await ctx.db.get(payment.canonicalPaymentId);
  if (!canonical || canonical.orgId !== cheque.orgId || canonical.customerId !== cheque.customerId ||
    canonical.payerType !== "CUSTOMER" || canonical.direction !== "IN" || canonical.method !== "CHEQUE" ||
    canonical.receivedAt !== cheque.clearedAt || canonical.createdBy !== payment.cashierId ||
    canonical.status !== "SETTLED" || canonical.amountMinor !== amount || canonical.currency !== currency ||
    canonical.idempotencyKey !== `collection_payment_${payment._id}`) refuseLineage();

  const movements = await ctx.db.query("receiptMovements")
    .withIndex("by_org_payment", q => q.eq("orgId", cheque.orgId).eq("collectionPaymentId", payment._id))
    .take(2);
  const movement = movements[0];
  if (movements.length !== 1 || movement.canonicalPaymentId !== canonical._id ||
    movement.customerId !== cheque.customerId || movement.currency !== currency ||
    movement.actorId !== payment.cashierId || movement.receivedMinor !== amount || movement.occurrence.sourceId !== payment._id ||
    movement.occurrence.eventType !== RECEIPT_EVENT_TYPE || movement.occurrence.sourceType !== RECEIPT_SOURCE_TYPE ||
    movement.occurrence.eventVersion !== 1 ||
    !Number.isSafeInteger(movement.initialAppliedMinor) || movement.initialAppliedMinor < 0 ||
    !Number.isSafeInteger(movement.initialUnappliedMinor) || movement.initialUnappliedMinor < 0 ||
    movement.initialAppliedMinor + movement.initialUnappliedMinor !== amount) refuseLineage();
  const ledger = await findLegacyLedgerRow(ctx, cheque.orgId, payment);
  if (!ledger || ledger.vehicleId !== payment.vehicleId || ledger.userId !== payment.cashierId) refuseLineage();
  return { clearedPayment: payment, movement, ledger };
}

/** Check the allocation's two debt projections before either can be reopened. */
async function checkDebt(
  ctx: MutationCtx, movement: Doc<"receiptMovements">, debtId: Id<"receivables">,
  documentId: Id<"receivableDocuments">, reopening: number,
) {
  const debt = await ctx.db.get(debtId);
  const doc = await ctx.db.get(documentId);
  if (!debt || debt.orgId !== movement.orgId || debt.customerId !== movement.customerId || debt.isDeleted ||
    debt.status === "CANCELLED" || debt.status === "REFUNDED" ||
    !doc || doc.orgId !== movement.orgId || doc.customerId !== movement.customerId ||
    doc.payerType !== "CUSTOMER" || doc.currency !== movement.currency ||
    doc.sourceType !== "legacy_receivable" || doc.sourceId !== debt._id ||
    (debt.canonicalReceivableDocumentId && debt.canonicalReceivableDocumentId !== doc._id) ||
    doc.status === "CANCELLED" || doc.status === "REVERSED" || doc.status === "WRITTEN_OFF" ||
    doc.originalAmountMinor !== toMinorUnits(debt.originalAmount, movement.currency)) refuseLineage();

  const balance = await currentBalance(ctx, doc);
  if (balance !== toMinorUnits(debt.outstandingAmount, movement.currency) ||
    balance + reopening > doc.originalAmountMinor) refuseLineage();
}

async function currentBalance(ctx: MutationCtx, doc: Doc<"receivableDocuments">) {
  if (doc.status !== "OPEN" && doc.status !== "PARTIALLY_PAID" && doc.status !== "PAID") refuseLineage();
  const rows = await ctx.db.query("paymentAllocations")
    .withIndex("by_receivable", q => q.eq("receivableDocumentId", doc._id))
    .take(ALLOCATION_HISTORY_PROBE_LIMIT + 1);
  if (rows.length > ALLOCATION_HISTORY_PROBE_LIMIT || !Number.isSafeInteger(doc.originalAmountMinor)) refuseLineage();
  // A display balance clamps overpayment to zero. Here a negative residual must refuse.
  let balance = doc.originalAmountMinor;
  for (const row of rows) {
    if (row.orgId !== doc.orgId || row.currency !== doc.currency) refuseLineage();
    if (row.status !== "ACTIVE") continue;
    if (!Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0 || row.amountMinor > balance) refuseLineage();
    balance -= row.amountMinor;
  }
  return balance;
}

type Application = Doc<"receiptApplications"> | Doc<"invoiceReceiptApplications">;

async function verifyJournal(
  ctx: MutationCtx, movement: Doc<"receiptMovements">, event: Doc<"accountingEvents">,
  app: Application | undefined, bankAccountId: string | undefined,
) {
  if (event.status !== "POSTED" || event.currency !== movement.currency || !event.journalEntryId) refuseLineage();
  const journal = await ctx.db.get(event.journalEntryId);
  if (!journal || journal.orgId !== movement.orgId || journal.accountingEventId !== event._id ||
    journal.sourceId !== event.sourceId || journal.sourceType !== event.sourceType ||
    journal.currency !== movement.currency || journal.status !== "POSTED" || journal.reversedByJournalEntryId) refuseLineage();

  // Derive each expected leg from the same posting rules, using the sealed movement amounts.
  const common = { currency: movement.currency, customerId: movement.customerId };
  const { lines: expected } = app
    ? ruleReceiptCreditApplied({
        ...common, amountMinor: app.amountMinor, receiptMovementId: movement._id, applicationId: app._id,
        sequence: "sequence" in app ? app.sequence : 1, receivableDocumentId: app.receivableDocumentId,
      })
    : ruleCollectionPayment({
        ...common, paymentId: movement.collectionPaymentId, paymentMethod: "BANK_TRANSFER", bankAccountId,
        receivedMinor: movement.receivedMinor, appliedMinor: movement.initialAppliedMinor,
        unappliedMinor: movement.initialUnappliedMinor,
      });
  const actual = await ctx.db.query("journalLines")
    .withIndex("by_journal_entry", q => q.eq("journalEntryId", journal._id)).take(expected.length + 1);
  if (actual.length !== expected.length) refuseLineage();
  for (const line of actual) {
    const account = await ctx.db.get(line.accountId);
    if (!account || account.orgId !== movement.orgId || line.orgId !== movement.orgId ||
      line.currency !== movement.currency || line.customerId !== movement.customerId) refuseLineage();
    const index = expected.findIndex(leg => leg.accountSystemKey === account.systemKey &&
      leg.debitMinor === line.debitMinor && leg.creditMinor === line.creditMinor && leg.bankAccountId === line.bankAccountId);
    if (index < 0) refuseLineage();
    expected.splice(index, 1);
  }
}

function forwardIdentity(movement: Doc<"receiptMovements">, app?: Application) {
  if (!app) {
    const tuple = movement.occurrence;
    const key = occurrenceIdempotencyKey(rehydrateReceiptOccurrence({ orgId: movement.orgId, snapshot: tuple }));
    return { tuple, key };
  }
  if ("occurrence" in app) return { tuple: app.occurrence, key: app.eventIdempotencyKey };
  return {
    tuple: {
      eventType: "RECEIPT_CREDIT_APPLIED", sourceType: "invoiceReceiptApplications", sourceId: app._id, eventVersion: 1,
    },
    key: `invoice_receipt_applied_${app._id}`,
  };
}

async function readForward(ctx: MutationCtx, movement: Doc<"receiptMovements">, app?: Application) {
  const { orgId, currency } = movement;
  const { tuple, key } = forwardIdentity(movement, app);
  const siblings = await ctx.db.query("pendingAccountingEvents")
    .withIndex("by_org_source", q => q.eq("orgId", orgId).eq("sourceType", tuple.sourceType)
      .eq("sourceId", tuple.sourceId)).take(3);
  if (siblings.length > 2 || siblings.some(row => row.kind === "POST" && row.status !== "POSTED" &&
    (row.idempotencyKey !== key || tuple.sourceType === "invoiceReceiptApplications"))) refuseLineage();
  const posted = await ctx.db.query("accountingEvents")
    .withIndex("by_org_event_source_version", q => q.eq("orgId", orgId).eq("eventType", tuple.eventType)
      .eq("sourceType", tuple.sourceType).eq("sourceId", tuple.sourceId).eq("eventVersion", tuple.eventVersion))
    .take(2);
  const queued = await ctx.db.query("pendingAccountingEvents")
    .withIndex("by_org_idempotency", q => q.eq("orgId", orgId).eq("idempotencyKey", key)).take(2);
  if (posted.length > 1 || queued.length > 1) refuseLineage();
  const event = posted[0];
  const pending = queued[0];
  if (!event && (!pending || pending.status === "POSTED")) refuseLineage();
  if (pending && (pending.kind !== "POST" || pending.eventType !== tuple.eventType ||
    pending.sourceId !== tuple.sourceId || pending.sourceType !== tuple.sourceType ||
    pending.eventVersion !== tuple.eventVersion || pending.currency !== currency)) refuseLineage();
  return { event, pending };
}

/** A return reverses a posted journal, cancels a queued forward, or does both.
 * An absent forward cannot justify retiring either the payment or the debt. */
async function proveForward(
  ctx: MutationCtx, movement: Doc<"receiptMovements">, app?: Application,
) {
  const { orgId, currency } = movement;
  const { event, pending } = await readForward(ctx, movement, app);

  function verifyPayload(data: unknown) {
    if (!data || typeof data !== "object" || !("customerId" in data) ||
      data.customerId !== movement.customerId || !("currency" in data) || data.currency !== currency) refuseLineage();
    if (app) {
      if (!("applicationId" in data) || data.applicationId !== app._id ||
        !("receiptMovementId" in data) || data.receiptMovementId !== movement._id ||
        !("amountMinor" in data) || data.amountMinor !== app.amountMinor ||
        !("receivableDocumentId" in data) || data.receivableDocumentId !== app.receivableDocumentId) refuseLineage();
      return;
    }
    if (!("paymentId" in data) || data.paymentId !== movement.collectionPaymentId ||
      !("receivedMinor" in data) || data.receivedMinor !== movement.receivedMinor ||
      !("appliedMinor" in data) || data.appliedMinor !== movement.initialAppliedMinor ||
      !("unappliedMinor" in data) || data.unappliedMinor !== movement.initialUnappliedMinor ||
      !("bankAccountId" in data) || typeof data.bankAccountId !== "string" || !data.bankAccountId) refuseLineage();
    return data.bankAccountId;
  }

  const pendingBank = pending && verifyPayload(pending.payload);
  const bank = event && verifyPayload(event.payload);
  if (pendingBank && bank && pendingBank !== bank) refuseLineage();
  if (bank || pendingBank) {
    const bankId = ctx.db.normalizeId("bankAccounts", bank ?? pendingBank!);
    const account = bankId && await ctx.db.get(bankId);
    if (!account || account.orgId !== orgId || account.currency !== currency) refuseLineage();
  }
  if (app && "activationEventId" in app && event?._id !== app.activationEventId) refuseLineage();
  if (event) await verifyJournal(ctx, movement, event, app, bank);
}

function verifyRetainedCredit(cheque: Cheque, plan: ReceiptRevocationPlan, invoices: Invoices) {
  const { movement, position } = plan;
  const retained = movement.initialUnappliedMinor;
  if (retained > 0) {
    if (!position || position.customerId !== cheque.customerId || position.currency !== movement.currency ||
      (position.sourceChequeId && position.sourceChequeId !== cheque._id) ||
      position.initialUnappliedMinor !== retained || movement.liabilityTreatment !== "UNAPPLIED_CUSTOMER_RECEIPTS" ||
      position.remainingUnappliedMinor !== retained - plan.totalApplicationMinor - invoices.totalMinor) refuseLineage();
  } else if (position || movement.liabilityTreatment !== "NONE") refuseLineage();
}

async function verifyInvoiceReopenings(
  ctx: MutationCtx, cheque: Cheque, movement: Doc<"receiptMovements">, invoices: Invoices,
  takeAllocation: (id: Id<"paymentAllocations">) => Doc<"paymentAllocations">,
) {
  const sales = new Set<Id<"sales">>();
  for (const { application, allocationId } of invoices.applications) {
    const row = takeAllocation(allocationId);
    if (row.receivableDocumentId !== application.receivableDocumentId || row.amountMinor !== application.amountMinor) {
      refuseLineage();
    }
    await proveForward(ctx, movement, application);
    if (sales.has(application.saleId)) continue;
    const invoice = await ctx.db.get(application.receivableDocumentId);
    if (!invoice || invoice.orgId !== cheque.orgId || invoice.sourceType !== "sales" ||
      invoice.sourceId !== application.saleId || invoice.customerId !== cheque.customerId) refuseLineage();
    await currentBalance(ctx, invoice);
    const sale = await ctx.db.get(application.saleId);
    if (!sale || sale.orgId !== cheque.orgId || sale.status !== "COMPLETED" || await paidCommissionBlocksInvoiceReopen(ctx, sale)) refuseLineage();
    sales.add(application.saleId);
  }
}

/** Compare the complete active payment allocation set with both reversal plans. */
export async function proveChequeReopenings(
  ctx: MutationCtx, cheque: Cheque, plan: ReceiptRevocationPlan, invoices: Invoices,
) {
  const { movement, applications, initialAllocationIds, initialAppliedMinor } = plan;
  verifyRetainedCredit(cheque, plan, invoices);
  await proveForward(ctx, movement);
  const history = await ctx.db.query("paymentAllocations")
    .withIndex("by_payment", q => q.eq("paymentId", movement.canonicalPaymentId))
    .take(ALLOCATION_HISTORY_PROBE_LIMIT + 1);
  if (history.length > ALLOCATION_HISTORY_PROBE_LIMIT) refuseLineage();
  const active = new Map(history.filter(row => row.status === "ACTIVE").map(row => [row._id, row]));
  const takeAllocation = (id: Id<"paymentAllocations">) => {
    const row = active.get(id);
    if (!row || row.orgId !== cheque.orgId || row.currency !== movement.currency ||
      !Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0) refuseLineage();
    active.delete(id);
    return row;
  };
  const debts = new Map<Id<"receivables">, { documentId: Id<"receivableDocuments">; amount: number }>();
  function include(debt: Id<"receivables">, allocation: Doc<"paymentAllocations">) {
    const prior = debts.get(debt);
    const documentId = allocation.receivableDocumentId;
    if (prior && prior.documentId !== documentId) refuseLineage();
    debts.set(debt, { documentId, amount: (prior?.amount ?? 0) + allocation.amountMinor });
  }

  if (initialAppliedMinor > 0) {
    if (!cheque.receivableId) refuseLineage();
    for (const id of initialAllocationIds) include(cheque.receivableId, takeAllocation(id));
    if (debts.get(cheque.receivableId)?.amount !== initialAppliedMinor) refuseLineage();
  } else if (initialAllocationIds.length || cheque.receivableId) refuseLineage();

  const sequences = new Set<number>();
  for (const { application: app } of applications) {
    const row = takeAllocation(app.allocationId);
    if (app.customerId !== cheque.customerId || app.currency !== movement.currency ||
      app.receivableDocumentId !== row.receivableDocumentId || app.amountMinor !== row.amountMinor ||
      sequences.has(app.sequence) || !Number.isSafeInteger(app.sequence) || app.sequence < 1 ||
      app.occurrence.eventVersion !== 1 || app.occurrence.sourceType !== RECEIPT_APPLICATION_SOURCE_TYPE ||
      app.occurrence.eventType !== RECEIPT_APPLICATION_EVENT_TYPE ||
      app.occurrence.sourceId !== receiptApplicationSourceId(movement._id, app.sequence) ||
      app.eventIdempotencyKey !== receiptApplicationIdempotencyKey(movement._id, app.sequence)) refuseLineage();
    await proveForward(ctx, movement, app);
    sequences.add(app.sequence);
    include(app.receivableId, row);
  }

  await verifyInvoiceReopenings(ctx, cheque, movement, invoices, takeAllocation);
  if (active.size) refuseLineage();
  for (const [id, debt] of debts) await checkDebt(ctx, movement, id, debt.documentId, debt.amount);
}
