/**
 * The reads behind what is owed. Every read is capped, asks the transaction for room first
 * (`transactionReadHeadroom`), and says `complete: false` when it stopped or found something it cannot
 * add honestly. Reads run one at a time so each sees what the one before it spent.
 */
import { roundMoney } from "../collections/amounts";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { fromMinorUnits } from "./money";
import { OPEN_RECEIVABLE_STATUSES, type DebtSource } from "./receivableOwed";
import { receivableOutstandingFromRows } from "./subledgerAllocations";
import { hasReadHeadroom, readBoundedStream } from "./transactionReadHeadroom";

/** An invoice with more allocations than this gives no balance. */
const ALLOCATIONS_PER_INVOICE = 200;

export type Debt = {
  source: DebtSource;
  customerId: Id<"customers">;
  amount: number;
  dueDate: number;
  title: string;
  vehicleId?: Id<"vehicles">;
  /** Used to count a debt once; never returned, since a stored reference may be another organisation's. */
  saleId?: string;
  receivableId?: Id<"receivables">;
  receivableDocumentId?: Id<"receivableDocuments">;
  installmentNumber?: number;
  totalInstallments?: number;
};

type Read = { debts: Debt[]; complete: boolean };

function collectionRows(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  status: Doc<"receivables">["status"],
  customerId?: Id<"customers">
) {
  const table = ctx.db.query("receivables");
  return customerId
    ? table.withIndex("by_org_customer_status", (q) =>
        q.eq("orgId", orgId).eq("customerId", customerId).eq("status", status)
      )
    : table.withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status));
}

/**
 * An older refund could put money back on a row and mark it `REFUNDED`. Whether that is still owed
 * cannot be told from the row, so it is not added and the figure is not complete.
 */
async function noRefundedMoneyOpen(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  limit: number,
  customerId?: Id<"customers">
): Promise<boolean> {
  const read = await readBoundedStream(ctx, collectionRows(ctx, orgId, "REFUNDED", customerId), limit);
  return (
    !read.outOfHeadroom &&
    read.docs.length <= limit &&
    !read.docs.some((row) => !row.isDeleted && row.outstandingAmount > 0)
  );
}

/** Open `receivables` rows, of one customer or of the organisation, sharing one allowance. */
export async function readCollectionDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  limit: number,
  customerId?: Id<"customers">
): Promise<Read> {
  const rows: Doc<"receivables">[] = [];
  let outOfRoom = false;
  for (const status of OPEN_RECEIVABLE_STATUSES) {
    if (outOfRoom || rows.length > limit) break;
    const read = await readBoundedStream(ctx, collectionRows(ctx, orgId, status, customerId), limit - rows.length);
    rows.push(...read.docs);
    outOfRoom = read.outOfHeadroom;
  }
  const refunded = await noRefundedMoneyOpen(ctx, orgId, limit, customerId);
  const debts = rows
    .slice(0, limit)
    .filter((row) => !row.isDeleted)
    .map((row) => ({
      source: "COLLECTIONS" as const,
      customerId: row.customerId,
      amount: row.outstandingAmount,
      dueDate: row.dueDate,
      title: row.title,
      vehicleId: row.vehicleId,
      saleId: row.saleId,
      receivableId: row._id,
      installmentNumber: row.installmentNumber,
      totalInstallments: row.totalInstallments,
    }));
  return { debts, complete: refunded && !outOfRoom && rows.length <= limit };
}

/**
 * A sale's invoice the customer still owes on. Mirrors of collections rows and lender invoices are not
 * one. `complete: false` means there is a balance here that is not in the answer: another currency, or
 * allocations that could not all be read.
 */
async function invoiceDebt(
  ctx: QueryCtx,
  doc: Doc<"receivableDocuments">,
  currency: string,
  vehicleId?: Id<"vehicles">
): Promise<{ debt?: Debt; complete: boolean }> {
  if (doc.sourceType !== "sales" || doc.payerType !== "CUSTOMER" || doc.documentType !== "INVOICE") {
    return { complete: true };
  }
  if (!doc.customerId || (doc.status !== "OPEN" && doc.status !== "PARTIALLY_PAID")) return { complete: true };
  if (doc.currency !== currency) return { complete: false };
  const source = ctx.db
    .query("paymentAllocations")
    .withIndex("by_receivable", (q) => q.eq("receivableDocumentId", doc._id));
  const read = await readBoundedStream(ctx, source, ALLOCATIONS_PER_INVOICE);
  if (read.outOfHeadroom || read.docs.length > ALLOCATIONS_PER_INVOICE) return { complete: false };
  const ours = read.docs.filter((row) => row.orgId === doc.orgId && row.currency === doc.currency);
  const outstandingMinor = receivableOutstandingFromRows(doc, ours);
  if (outstandingMinor <= 0) return { complete: true };
  const debt: Debt = {
    source: "INVOICE",
    customerId: doc.customerId,
    amount: fromMinorUnits(outstandingMinor, doc.currency),
    dueDate: doc.dueDate,
    title: doc.documentNumber,
    vehicleId,
    saleId: doc.sourceId,
    receivableDocumentId: doc._id,
  };
  return { debt, complete: true };
}

/** The open invoices of one customer's sales, found by the identity the invoice writer uses. */
export async function readCustomerInvoiceDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  customerId: Id<"customers">,
  sales: Doc<"sales">[],
  currency: string
): Promise<Read> {
  const debts: Debt[] = [];
  let complete = true;
  for (const sale of sales) {
    if (!(await hasReadHeadroom(ctx))) return { debts, complete: false };
    const doc = await ctx.db
      .query("receivableDocuments")
      .withIndex("by_org_source", (q) => q.eq("orgId", orgId).eq("sourceType", "sales").eq("sourceId", sale._id))
      .first();
    if (doc?.customerId !== customerId) continue;
    const read = await invoiceDebt(ctx, doc, currency, sale.vehicleId);
    if (read.debt) debts.push(read.debt);
    complete &&= read.complete;
  }
  return { debts, complete };
}

/** The organisation's open invoices, at most `limit` open documents of any kind. */
export async function readOrgInvoiceDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  limit: number,
  currency: string
): Promise<Read> {
  const debts: Debt[] = [];
  let complete = true;
  let seen = 0;
  for (const status of ["PARTIALLY_PAID", "OPEN"] as const) {
    const source = ctx.db
      .query("receivableDocuments")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status));
    const read = await readBoundedStream(ctx, source, limit - seen);
    for (const doc of read.docs.slice(0, limit - seen)) {
      const one = await invoiceDebt(ctx, doc, currency);
      if (one.debt) debts.push(one.debt);
      complete &&= one.complete;
    }
    seen += read.docs.length;
    if (read.outOfHeadroom || seen > limit) return { debts, complete: false };
  }
  return { debts, complete };
}

/** One customer's debts from both sources, each counted once. `sales` is the capped read of theirs. */
export async function readCustomerDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  customerId: Id<"customers">,
  sales: { sales: Doc<"sales">[]; complete: boolean },
  { limit, currency }: { limit: number; currency: string }
): Promise<Read> {
  const rows = await readCollectionDebts(ctx, orgId, limit, customerId);
  const invoices = await readCustomerInvoiceDebts(ctx, orgId, customerId, sales.sales, currency);
  const { debts, agreed } = oncePerDebt(rows.debts, invoices.debts, currency);
  return { debts, complete: agreed && rows.complete && invoices.complete && sales.complete };
}

/**
 * A sale's debt is counted once, and the open invoice is the authority: a collections row of the same
 * customer that names the sale is left out. `agreed` is false when such rows and the invoice differ. A
 * row naming another customer's sale is that other customer's row, and hides nothing.
 */
export function oncePerDebt(collections: Debt[], invoices: Debt[], currency: string) {
  const key = (debt: Debt) => `${debt.customerId}:${debt.saleId}`;
  const invoiced = new Map(invoices.map((debt) => [key(debt), debt.amount]));
  const replaced = new Map<string, number>();
  const kept: Debt[] = [];
  for (const debt of collections) {
    if (debt.saleId && invoiced.has(key(debt))) {
      replaced.set(key(debt), (replaced.get(key(debt)) ?? 0) + debt.amount);
    } else {
      kept.push(debt);
    }
  }
  const agreed = [...replaced].every(
    ([sale, amount]) => roundMoney(amount, currency) === roundMoney(invoiced.get(sale)!, currency)
  );
  return { debts: [...kept, ...invoices], agreed };
}
