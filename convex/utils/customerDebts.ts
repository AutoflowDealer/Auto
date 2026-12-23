/**
 * The reads behind what is owed. Every read is capped, asks the transaction for room first
 * (`transactionReadHeadroom`), and says `complete: false` when it stopped. Reads run one at a time so
 * each sees what the one before it spent.
 */
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { outstandingFromReceivableDoc } from "../subledger";
import { fromMinorUnits } from "./money";
import { OPEN_RECEIVABLE_STATUSES, type DebtSource } from "./receivableOwed";
import { hasReadHeadroom, readBoundedStream } from "./transactionReadHeadroom";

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
    const table = ctx.db.query("receivables");
    const source = customerId
      ? table.withIndex("by_org_customer_status", (q) =>
          q.eq("orgId", orgId).eq("customerId", customerId).eq("status", status)
        )
      : table.withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status));
    const read = await readBoundedStream(ctx, source, limit - rows.length);
    rows.push(...read.docs);
    outOfRoom = read.outOfHeadroom;
  }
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
  return { debts, complete: !outOfRoom && rows.length <= limit };
}

/** A sale's invoice the customer still owes on. Mirrors of collections rows and lender invoices are not one. */
async function invoiceDebt(
  ctx: QueryCtx,
  doc: Doc<"receivableDocuments">,
  vehicleId?: Id<"vehicles">
): Promise<Debt | null> {
  if (doc.sourceType !== "sales" || doc.payerType !== "CUSTOMER" || doc.documentType !== "INVOICE") return null;
  if (!doc.customerId || (doc.status !== "OPEN" && doc.status !== "PARTIALLY_PAID")) return null;
  const outstandingMinor = await outstandingFromReceivableDoc(ctx, doc);
  if (outstandingMinor <= 0) return null;
  return {
    source: "INVOICE",
    customerId: doc.customerId,
    amount: fromMinorUnits(outstandingMinor, doc.currency),
    dueDate: doc.dueDate,
    title: doc.documentNumber,
    vehicleId,
    saleId: doc.sourceId,
    receivableDocumentId: doc._id,
  };
}

/** The open invoices of one customer's sales, found by the identity the invoice writer uses. */
export async function readCustomerInvoiceDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  customerId: Id<"customers">,
  sales: Doc<"sales">[]
): Promise<Read> {
  const debts: Debt[] = [];
  for (const sale of sales) {
    if (!(await hasReadHeadroom(ctx))) return { debts, complete: false };
    const doc = await ctx.db
      .query("receivableDocuments")
      .withIndex("by_org_source", (q) => q.eq("orgId", orgId).eq("sourceType", "sales").eq("sourceId", sale._id))
      .first();
    const debt = doc?.customerId === customerId ? await invoiceDebt(ctx, doc, sale.vehicleId) : null;
    if (debt) debts.push(debt);
  }
  return { debts, complete: true };
}

/** The organisation's open invoices, at most `limit` open documents of any kind. */
export async function readOrgInvoiceDebts(ctx: QueryCtx, orgId: Id<"organizations">, limit: number): Promise<Read> {
  const debts: Debt[] = [];
  let seen = 0;
  for (const status of ["PARTIALLY_PAID", "OPEN"] as const) {
    const source = ctx.db
      .query("receivableDocuments")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status));
    const read = await readBoundedStream(ctx, source, limit - seen);
    for (const doc of read.docs.slice(0, limit - seen)) {
      if (!(await hasReadHeadroom(ctx))) return { debts, complete: false };
      const debt = await invoiceDebt(ctx, doc);
      if (debt) debts.push(debt);
    }
    seen += read.docs.length;
    if (read.outOfHeadroom || seen > limit) return { debts, complete: false };
  }
  return { debts, complete: true };
}

/** A sale's debt is counted once: a collections row that names the sale stands for its invoice. */
export function oncePerDebt(collections: Debt[], invoices: Debt[]): Debt[] {
  const named = new Set(collections.map((debt) => debt.saleId));
  return [...collections, ...invoices.filter((debt) => !named.has(debt.saleId))];
}
