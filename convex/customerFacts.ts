/**
 * The facts the Customers list and one customer's page show beside the contact details: what the
 * customer owes and which deals are theirs. Every read is for named customers or capped, and a figure
 * that could not be read in full says `complete: false`. A person without the permission for a fact
 * gets no field for it, never a zero.
 */
import { v, ConvexError, type Infer } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { customersByOrg } from "./aggregates";
import { getOrgTimeZone, orgDayCalendarKeyRange } from "./utils/orgBusinessDay";
import { PERMISSIONS, type Permission, isSystemOwnerRole } from "./utils/permissions";
import { isLate, isOwed, OPEN_RECEIVABLE_STATUSES, sumOwed } from "./utils/receivableOwed";
import { requireTenantAuth, sameOrgOrNull } from "./utils/tenancy";

/** Customers one list call answers for: a screen page. */
const LIST_LIMIT = 50;
/** Open debts read for one customer. */
const CUSTOMER_DEBTS = 100;
/** Open debts read for the organisation's totals, shared by the four statuses. */
const ORG_DEBTS = 2000;
/** Applications and sales read for one customer, on the list and on the page. */
const LIST_DEALS = 25;
const PAGE_DEALS = 100;
const TOP_OWING = 50;

const owedFields = { amount: v.number(), late: v.number(), count: v.number(), complete: v.boolean() };

const dealRow = v.object({
  kind: v.union(v.literal("APPLICATION"), v.literal("SALE")),
  id: v.union(v.id("financeApplications"), v.id("sales")),
  status: v.string(),
  open: v.boolean(),
  vehicle: v.union(v.string(), v.null()),
  dealNumber: v.optional(v.number()),
});

const may = (role: Doc<"roles">, permission: Permission) =>
  isSystemOwnerRole(role) || role.permissions.includes(permission);

const fullName = (customer: Doc<"customers">) => `${customer.firstName} ${customer.lastName}`;

function failGenerically(name: string, error: unknown): never {
  if (error instanceof ConvexError) throw error;
  console.error(name, error);
  throw new ConvexError("An unexpected error occurred. Please try again later.");
}

async function todayKey(ctx: QueryCtx, orgId: Id<"organizations">, asOf: number) {
  return orgDayCalendarKeyRange(await getOrgTimeZone(ctx, orgId), asOf).start;
}

async function liveCustomer(ctx: QueryCtx, orgId: Id<"organizations">, customerId: Id<"customers">) {
  const customer = sameOrgOrNull(await ctx.db.get(customerId), orgId);
  return customer && !customer.isDeleted ? customer : null;
}

async function vehicleName(ctx: QueryCtx, orgId: Id<"organizations">, vehicleId: Id<"vehicles"> | undefined) {
  const vehicle = vehicleId ? sameOrgOrNull(await ctx.db.get(vehicleId), orgId) : null;
  return vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : null;
}

/** One customer's open debts, at most `CUSTOMER_DEBTS` rows across the statuses. */
async function customerDebts(ctx: QueryCtx, orgId: Id<"organizations">, customerId: Id<"customers">) {
  const rows: Doc<"receivables">[] = [];
  for (const status of OPEN_RECEIVABLE_STATUSES) {
    const left = CUSTOMER_DEBTS + 1 - rows.length;
    if (left <= 0) break;
    rows.push(
      ...(await ctx.db
        .query("receivables")
        .withIndex("by_org_customer_status", (q) =>
          q.eq("orgId", orgId).eq("customerId", customerId).eq("status", status)
        )
        .take(left))
    );
  }
  return { rows: rows.slice(0, CUSTOMER_DEBTS), complete: rows.length <= CUSTOMER_DEBTS };
}

/**
 * One customer's deals, newest first. A financed deal is its application: the sale written when it
 * is finalised is the same deal and is not listed twice. `open` is a deal that has not ended.
 */
async function customerDeals(ctx: QueryCtx, orgId: Id<"organizations">, customerId: Id<"customers">, limit: number) {
  const applications = await ctx.db
    .query("financeApplications")
    .withIndex("by_customer", (q) => q.eq("customerId", customerId))
    .order("desc")
    .take(limit + 1);
  const sales = await ctx.db
    .query("sales")
    .withIndex("by_org_customer", (q) => q.eq("orgId", orgId).eq("customerId", customerId))
    .order("desc")
    .take(limit + 1);
  const ours = applications.slice(0, limit).filter((application) => application.orgId === orgId);
  const listed = new Set(ours.map((application) => application._id));
  const deals = [
    ...ours.map((row) => ({
      kind: "APPLICATION" as const,
      row,
      open: !["REJECTED", "CLOSED", "CANCELLED"].includes(row.status),
    })),
    ...sales
      .slice(0, limit)
      .filter((sale) => !sale.isDeleted && !(sale.applicationId && listed.has(sale.applicationId)))
      .map((row) => ({ kind: "SALE" as const, row, open: row.status === "PENDING" })),
  ].sort((a, b) => b.row._creationTime - a.row._creationTime);
  return { deals, complete: applications.length <= limit && sales.length <= limit };
}

async function describeDeal(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  { kind, row, open }: Awaited<ReturnType<typeof customerDeals>>["deals"][number],
): Promise<Infer<typeof dealRow>> {
  const vehicle = await vehicleName(ctx, orgId, row.vehicleId);
  return { kind, id: row._id, status: row.status, open, vehicle, dealNumber: row.dealNumber };
}

/** For a page of the list: what each customer owes and their newest open deal. */
export const forList = query({
  args: { orgId: v.id("organizations"), customerIds: v.array(v.id("customers")), asOf: v.number() },
  returns: v.object({
    currency: v.string(),
    rows: v.array(
      v.object({
        customerId: v.id("customers"),
        owed: v.optional(v.object(owedFields)),
        deal: v.optional(
          v.object({ open: v.union(dealRow, v.null()), more: v.number(), complete: v.boolean() })
        ),
      })
    ),
  }),
  handler: async (ctx, args) => {
    try {
      const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_CUSTOMERS]);
      if (args.customerIds.length > LIST_LIMIT) throw new ConvexError(`Ask for at most ${LIST_LIMIT} customers.`);
      const currency = await getOrgCurrency(ctx, args.orgId);
      const today = await todayKey(ctx, args.orgId, args.asOf);

      const rows = await Promise.all(
        [...new Set(args.customerIds)].map(async (customerId) => {
          if (!(await liveCustomer(ctx, args.orgId, customerId))) return null;
          let owed;
          if (may(role, PERMISSIONS.VIEW_FINANCE)) {
            const debts = await customerDebts(ctx, args.orgId, customerId);
            owed = { ...sumOwed(debts.rows, today, currency), complete: debts.complete };
          }
          let deal;
          if (may(role, PERMISSIONS.VIEW_SALES)) {
            const { deals, complete } = await customerDeals(ctx, args.orgId, customerId, LIST_DEALS);
            const open = deals.filter((one) => one.open);
            const newest = open.length ? await describeDeal(ctx, args.orgId, open[0]) : null;
            deal = { open: newest, more: Math.max(open.length - 1, 0), complete };
          }
          return { customerId, ...(owed && { owed }), ...(deal && { deal }) };
        })
      );
      return { currency, rows: rows.filter((row) => row !== null) };
    } catch (error) {
      failGenerically("customerFacts.forList", error);
    }
  },
});

/** For one customer's page: the open debts behind the figure and every deal. */
export const forCustomer = query({
  args: { orgId: v.id("organizations"), customerId: v.id("customers"), asOf: v.number() },
  returns: v.object({
    currency: v.string(),
    owed: v.optional(
      v.object({
        ...owedFields,
        items: v.array(
          v.object({
            receivableId: v.id("receivables"),
            title: v.string(),
            dueDate: v.number(),
            outstandingAmount: v.number(),
            late: v.boolean(),
            installmentNumber: v.optional(v.number()),
            totalInstallments: v.optional(v.number()),
            saleId: v.optional(v.id("sales")),
            vehicle: v.union(v.string(), v.null()),
          })
        ),
      })
    ),
    deals: v.optional(v.object({ rows: v.array(dealRow), complete: v.boolean() })),
  }),
  handler: async (ctx, args) => {
    try {
      const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_CUSTOMERS]);
      if (!(await liveCustomer(ctx, args.orgId, args.customerId))) {
        throw new ConvexError("Customer not found in this organization.");
      }
      const currency = await getOrgCurrency(ctx, args.orgId);

      let owed;
      if (may(role, PERMISSIONS.VIEW_FINANCE)) {
        const today = await todayKey(ctx, args.orgId, args.asOf);
        const debts = await customerDebts(ctx, args.orgId, args.customerId);
        const open = debts.rows.filter(isOwed).sort((a, b) => a.dueDate - b.dueDate);
        const items = await Promise.all(
          open.map(async (row) => ({
            receivableId: row._id,
            title: row.title,
            dueDate: row.dueDate,
            outstandingAmount: row.outstandingAmount,
            late: isLate(row, today),
            installmentNumber: row.installmentNumber,
            totalInstallments: row.totalInstallments,
            saleId: row.saleId,
            vehicle: await vehicleName(ctx, args.orgId, row.vehicleId),
          }))
        );
        owed = { ...sumOwed(open, today, currency), complete: debts.complete, items };
      }

      let deals;
      if (may(role, PERMISSIONS.VIEW_SALES)) {
        const read = await customerDeals(ctx, args.orgId, args.customerId, PAGE_DEALS);
        const rows = await Promise.all(read.deals.map((deal) => describeDeal(ctx, args.orgId, deal)));
        deals = { rows, complete: read.complete };
      }
      return { currency, ...(owed && { owed }), ...(deals && { deals }) };
    } catch (error) {
      failGenerically("customerFacts.forCustomer", error);
    }
  },
});

/** For the top of the list: how many customers there are, and who owes what. */
export const totals = query({
  args: { orgId: v.id("organizations"), asOf: v.number() },
  returns: v.object({
    currency: v.string(),
    customers: v.number(),
    owing: v.optional(
      v.object({
        amount: v.number(),
        late: v.number(),
        customers: v.number(),
        complete: v.boolean(),
        /** Those with the most late, then the most owed: the people the screen draws. */
        top: v.array(
          v.object({ customerId: v.id("customers"), name: v.string(), amount: v.number(), late: v.number() })
        ),
      })
    ),
  }),
  handler: async (ctx, args) => {
    try {
      const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_CUSTOMERS]);
      const currency = await getOrgCurrency(ctx, args.orgId);
      // Key prefix [0]: rows that are not deleted.
      const customers = await customersByOrg.count(ctx, { namespace: args.orgId, bounds: { prefix: [0] } });
      if (!may(role, PERMISSIONS.VIEW_FINANCE)) return { currency, customers };

      const today = await todayKey(ctx, args.orgId, args.asOf);
      const rows: Doc<"receivables">[] = [];
      for (const status of OPEN_RECEIVABLE_STATUSES) {
        const left = ORG_DEBTS + 1 - rows.length;
        if (left <= 0) break;
        rows.push(
          ...(await ctx.db
            .query("receivables")
            .withIndex("by_org_status", (q) => q.eq("orgId", args.orgId).eq("status", status))
            .take(left))
        );
      }
      const read = rows.slice(0, ORG_DEBTS).filter(isOwed);
      const byCustomer = new Map<Id<"customers">, Doc<"receivables">[]>();
      for (const row of read) byCustomer.set(row.customerId, [...(byCustomer.get(row.customerId) ?? []), row]);
      const ranked = [...byCustomer]
        .map(([customerId, debts]) => ({ customerId, ...sumOwed(debts, today, currency) }))
        .sort((a, b) => b.late - a.late || b.amount - a.amount);
      const top = await Promise.all(
        ranked.slice(0, TOP_OWING).map(async ({ customerId, amount, late }) => {
          // A deleted customer's debt is still owed, so it keeps its name here.
          const customer = sameOrgOrNull(await ctx.db.get(customerId), args.orgId);
          return { customerId, name: customer ? fullName(customer) : "Unknown customer", amount, late };
        })
      );
      const { amount, late } = sumOwed(read, today, currency);
      const owing = { amount, late, customers: ranked.length, complete: rows.length <= ORG_DEBTS, top };
      return { currency, customers, owing };
    } catch (error) {
      failGenerically("customerFacts.totals", error);
    }
  },
});
