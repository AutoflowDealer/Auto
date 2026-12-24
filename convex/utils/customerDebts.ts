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
import { sameOrgOrNull } from "./tenancy";
import { hasReadHeadroom, readBoundedStream } from "./transactionReadHeadroom";

/** An invoice with more allocations than this gives no balance. */
const ALLOCATIONS_PER_INVOICE = 200;
/** Documents read for one sale. More than this gives no invoice amount. */
const DOCUMENTS_PER_SALE = 20;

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

/** An open customer invoice of a sale. Mirrors of collections rows and lender invoices are not one. */
function isOpenSaleInvoice(doc: Doc<"receivableDocuments">): boolean {
  return (
    doc.sourceType === "sales" && doc.payerType === "CUSTOMER" && doc.documentType === "INVOICE" &&
    (doc.status === "OPEN" || doc.status === "PARTIALLY_PAID")
  );
}

/** Which debt an open invoice or a collections row is: the customer and the sale, apart from any amount. */
const debtKey = (customerId: Id<"customers">, saleId: string) => `${customerId}:${saleId}`;

/**
 * What one invoice still shows. `complete: false` means there is a balance here that is not in the
 * answer: another currency, or allocations that could not all be read.
 */
async function invoiceDebt(
  ctx: QueryCtx,
  doc: Doc<"receivableDocuments">,
  customerId: Id<"customers">,
  currency: string,
  vehicleId: Id<"vehicles">
): Promise<{ debt?: Debt; complete: boolean }> {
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
    customerId,
    amount: fromMinorUnits(outstandingMinor, doc.currency),
    dueDate: doc.dueDate,
    title: doc.documentNumber,
    vehicleId,
    saleId: doc.sourceId,
    receivableDocumentId: doc._id,
  };
  return { debt, complete: true };
}

/** `claimed` names every debt an open invoice stands for, whether or not its amount is in `debts`. */
type InvoiceRead = Read & { claimed: string[] };

/** Whether the document a sale points to is that sale's own customer invoice, and paid. */
async function isPaidByOwnInvoice(ctx: QueryCtx, sale: Doc<"sales">, id: Id<"receivableDocuments">): Promise<boolean> {
  if (!(await hasReadHeadroom(ctx))) return false;
  const doc = sameOrgOrNull(await ctx.db.get(id), sale.orgId);
  return (
    doc?.sourceType === "sales" && doc.sourceId === sale._id && doc.customerId === sale.customerId &&
    doc.payerType === "CUSTOMER" && doc.documentType === "INVOICE" && doc.status === "PAID"
  );
}

/**
 * The one check of what a sale's invoice is, for every query. `docs` are the open invoices naming one
 * sale; `sale` is that sale if it is this organisation's. A document that does not carry the sale's own
 * customer is not added. A sale that points to a document is owed by that one only, whatever else is
 * open: paid means nothing is owed. With no pointer the only open invoice counts, and of several none.
 */
async function saleInvoice(
  ctx: QueryCtx,
  sale: Doc<"sales"> | null,
  docs: Doc<"receivableDocuments">[],
  currency: string
): Promise<{ claimed?: string; debt?: Debt; complete: boolean }> {
  const theirs = sale ? docs.filter((doc) => doc.customerId === sale.customerId) : [];
  const complete = theirs.length === docs.length;
  if (!sale || theirs.length === 0) return { complete };
  const claimed = debtKey(sale.customerId, sale._id);
  const pointer = sale.canonicalReceivableDocumentId;
  const chosen = pointer ? theirs.find((doc) => doc._id === pointer) : theirs.length === 1 ? theirs[0] : undefined;
  if (!chosen) {
    return { claimed, complete: complete && pointer !== undefined && (await isPaidByOwnInvoice(ctx, sale, pointer)) };
  }
  const read = await invoiceDebt(ctx, chosen, sale.customerId, currency, sale.vehicleId);
  return { claimed, debt: read.debt, complete: complete && read.complete };
}

/** The open invoices of one customer's sales, found by the identity the invoice writer uses. */
export async function readCustomerInvoiceDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  sales: Doc<"sales">[],
  currency: string
): Promise<InvoiceRead> {
  const debts: Debt[] = [];
  const claimed: string[] = [];
  let complete = true;
  for (const sale of sales) {
    if (!(await hasReadHeadroom(ctx))) return { debts, claimed, complete: false };
    const source = ctx.db
      .query("receivableDocuments")
      .withIndex("by_org_source", (q) => q.eq("orgId", orgId).eq("sourceType", "sales").eq("sourceId", sale._id));
    const read = await readBoundedStream(ctx, source, DOCUMENTS_PER_SALE);
    const open = read.docs.filter(isOpenSaleInvoice);
    if (read.outOfHeadroom || read.docs.length > DOCUMENTS_PER_SALE) {
      if (open.some((doc) => doc.customerId === sale.customerId)) claimed.push(debtKey(sale.customerId, sale._id));
      complete = false;
      continue;
    }
    const one = await saleInvoice(ctx, sale, open, currency);
    if (one.claimed) claimed.push(one.claimed);
    if (one.debt) debts.push(one.debt);
    complete &&= one.complete;
  }
  return { debts, claimed, complete };
}

/** The organisation's open invoices, at most `limit` open documents of any kind. */
export async function readOrgInvoiceDebts(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  limit: number,
  currency: string
): Promise<InvoiceRead> {
  const bySale = new Map<string, Doc<"receivableDocuments">[]>();
  let complete = true;
  let seen = 0;
  for (const status of ["PARTIALLY_PAID", "OPEN"] as const) {
    const source = ctx.db
      .query("receivableDocuments")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status));
    const read = await readBoundedStream(ctx, source, limit - seen);
    for (const doc of read.docs.slice(0, limit - seen).filter(isOpenSaleInvoice)) {
      const docs = bySale.get(doc.sourceId);
      if (docs) docs.push(doc);
      else bySale.set(doc.sourceId, [doc]);
    }
    seen += read.docs.length;
    if (read.outOfHeadroom || seen > limit) {
      complete = false;
      break;
    }
  }

  const debts: Debt[] = [];
  const claimed: string[] = [];
  for (const [sourceId, docs] of bySale) {
    if (!(await hasReadHeadroom(ctx))) {
      // No room to read the sale: the document's own identity still hides the rows it replaces.
      for (const doc of docs) if (doc.customerId) claimed.push(debtKey(doc.customerId, sourceId));
      complete = false;
      continue;
    }
    const saleId = ctx.db.normalizeId("sales", sourceId);
    const sale = saleId ? sameOrgOrNull(await ctx.db.get(saleId), orgId) : null;
    const one = await saleInvoice(ctx, sale, docs, currency);
    if (one.claimed) claimed.push(one.claimed);
    if (one.debt) debts.push(one.debt);
    complete &&= one.complete;
  }
  return { debts, claimed, complete };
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
  const invoices = await readCustomerInvoiceDebts(ctx, orgId, sales.sales, currency);
  const { debts, agreed } = oncePerDebt(rows.debts, invoices, currency);
  return { debts, complete: agreed && rows.complete && invoices.complete && sales.complete };
}

/**
 * A sale's debt is counted once, and the open invoice is the authority: a collections row of the same
 * customer that names the sale is left out, even when the invoice's amount is withheld. `agreed` is
 * false when such rows and the invoice differ. A row naming another customer's sale is that other
 * customer's row, and hides nothing.
 */
export function oncePerDebt(collections: Debt[], invoices: { debts: Debt[]; claimed: string[] }, currency: string) {
  const invoiced = new Map(invoices.claimed.map((key) => [key, 0]));
  for (const debt of invoices.debts) invoiced.set(debtKey(debt.customerId, debt.saleId!), debt.amount);
  const replaced = new Map<string, number>();
  const kept: Debt[] = [];
  for (const debt of collections) {
    const key = debt.saleId && debtKey(debt.customerId, debt.saleId);
    if (key && invoiced.has(key)) replaced.set(key, (replaced.get(key) ?? 0) + debt.amount);
    else kept.push(debt);
  }
  const agreed = [...replaced].every(
    ([key, amount]) => roundMoney(amount, currency) === roundMoney(invoiced.get(key)!, currency)
  );
  return { debts: [...kept, ...invoices.debts], agreed };
}
