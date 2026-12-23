/**
 * The facts the Customers list and one customer's page show beside the contact details: what the
 * customer owes and which deals are theirs. Every read is for named customers or capped, and a figure
 * that could not be read in full says `complete: false`. A person without the permission for a fact
 * gets no field for it, never a zero.
 *
 * `asOf` says which of the dealership's days is asked about. A screen passes a value that stays the
 * same all day (not `Date.now()` on each render) and moves it on at the dealership's midnight.
 */
import { v, ConvexError } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { customersByOrg } from "./aggregates";
import { describeDeal, readCustomerDeals, readCustomerSales, readVehicleName } from "./utils/customerDeals";
import {
  oncePerDebt, readCollectionDebts, readCustomerDebts, readOrgInvoiceDebts, type Debt,
} from "./utils/customerDebts";
import { getOrgTimeZone, orgDayCalendarKeyRange } from "./utils/orgBusinessDay";
import { PERMISSIONS, type Permission, isSystemOwnerRole } from "./utils/permissions";
import { isLate, sumOwed, type Today } from "./utils/receivableOwed";
import { requireTenantAuth, sameOrgOrNull } from "./utils/tenancy";
import { hasReadHeadroom } from "./utils/transactionReadHeadroom";

/** Customers one list call answers for: a screen page. */
const LIST_LIMIT = 50;
/** Open collections rows read for one customer. */
const CUSTOMER_DEBTS = 100;
/** Open collections rows, and apart from them open invoice documents, read for the totals. */
const ORG_DEBTS = 2000;
/** Applications and sales read for one customer, on the list and on the page. */
const LIST_DEALS = 25;
const PAGE_DEALS = 100;
const TOP_OWING = 50;

const owedFields = {
  amount: v.number(),
  late: v.number(),
  count: v.number(),
  /** The two parts of `amount`. */
  collections: v.number(),
  invoices: v.number(),
  complete: v.boolean(),
};

const dealRow = v.object({
  kind: v.union(v.literal("APPLICATION"), v.literal("SALE")),
  id: v.union(v.id("financeApplications"), v.id("sales")),
  status: v.string(),
  open: v.boolean(),
  vehicle: v.union(v.string(), v.null()),
  /** Cars in the same deal beyond the one named. */
  moreVehicles: v.number(),
  dealNumber: v.optional(v.number()),
});

const may = (role: Doc<"roles">, permission: Permission) =>
  isSystemOwnerRole(role) || role.permissions.includes(permission);

function failGenerically(name: string, error: unknown): never {
  if (error instanceof ConvexError) throw error;
  console.error(name, error);
  throw new ConvexError("An unexpected error occurred. Please try again later.");
}

async function orgToday(ctx: QueryCtx, orgId: Id<"organizations">, asOf: number): Promise<Today> {
  const timeZone = await getOrgTimeZone(ctx, orgId);
  return { timeZone, start: orgDayCalendarKeyRange(timeZone, asOf).start };
}

async function liveCustomer(ctx: QueryCtx, orgId: Id<"organizations">, customerId: Id<"customers">) {
  const customer = sameOrgOrNull(await ctx.db.get(customerId), orgId);
  return customer && !customer.isDeleted ? customer : null;
}

/** A customer there was no room to look up: nothing of theirs was read. */
function unread(customerId: Id<"customers">, mayOwed: boolean, mayDeals: boolean) {
  const owed = { amount: 0, late: 0, count: 0, collections: 0, invoices: 0, complete: false };
  const deal = { open: null, more: 0, complete: false };
  return { customerId, ...(mayOwed && { owed }), ...(mayDeals && { deal }) };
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
      const today = await orgToday(ctx, args.orgId, args.asOf);
      const mayOwed = may(role, PERMISSIONS.VIEW_FINANCE);
      const mayDeals = may(role, PERMISSIONS.VIEW_SALES);

      const rows = [];
      // One customer at a time: the read budget is one for the whole call.
      for (const customerId of new Set(args.customerIds)) {
        if (!(await hasReadHeadroom(ctx))) {
          rows.push(unread(customerId, mayOwed, mayDeals));
          continue;
        }
        if (!(await liveCustomer(ctx, args.orgId, customerId))) continue;
        const sales =
          mayOwed || mayDeals
            ? await readCustomerSales(ctx, args.orgId, customerId, LIST_DEALS)
            : { sales: [], complete: true };
        let owed;
        if (mayOwed) {
          const budget = { limit: CUSTOMER_DEBTS, currency };
          const read = await readCustomerDebts(ctx, args.orgId, customerId, sales, budget);
          owed ={ ...sumOwed(read.debts, today, currency), complete: read.complete };
        }
        let deal;
        if (mayDeals) {
          const { deals, complete } = await readCustomerDeals(ctx, args.orgId, customerId, LIST_DEALS, sales);
          const open = deals.filter((one) => one.open);
          const newest = open.length ? await describeDeal(ctx, args.orgId, open[0]) : null;
          const more = Math.max(open.length - 1, 0);
          deal = { open: newest?.shown ?? null, more, complete: complete && newest?.read !== false };
        }
        rows.push({ customerId, ...(owed && { owed }), ...(deal && { deal }) });
      }
      return { currency, rows };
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
            source: v.union(v.literal("COLLECTIONS"), v.literal("INVOICE")),
            receivableId: v.optional(v.id("receivables")),
            receivableDocumentId: v.optional(v.id("receivableDocuments")),
            title: v.string(),
            dueDate: v.number(),
            outstandingAmount: v.number(),
            late: v.boolean(),
            installmentNumber: v.optional(v.number()),
            totalInstallments: v.optional(v.number()),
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
      const mayOwed = may(role, PERMISSIONS.VIEW_FINANCE);
      const mayDeals = may(role, PERMISSIONS.VIEW_SALES);
      const sales =
        mayOwed || mayDeals
          ? await readCustomerSales(ctx, args.orgId, args.customerId, PAGE_DEALS)
          : { sales: [], complete: true };

      let owed;
      if (mayOwed) {
        const today = await orgToday(ctx, args.orgId, args.asOf);
        const budget = { limit: CUSTOMER_DEBTS, currency };
        const read = await readCustomerDebts(ctx, args.orgId, args.customerId, sales, budget);
        let { complete } = read;
        const items = [];
        for (const debt of [...read.debts].sort((a, b) => a.dueDate - b.dueDate)) {
          const { customerId: _customerId, saleId: _saleId, vehicleId, amount, ...shown } = debt;
          const car = await readVehicleName(ctx, args.orgId, vehicleId);
          complete &&= car.read;
          items.push({ ...shown, outstandingAmount: amount, late: isLate(debt.dueDate, today), vehicle: car.vehicle });
        }
        owed = { ...sumOwed(read.debts, today, currency), complete, items };
      }

      let deals;
      if (mayDeals) {
        const read = await readCustomerDeals(ctx, args.orgId, args.customerId, PAGE_DEALS, sales);
        const rows = [];
        let { complete } = read;
        for (const deal of read.deals) {
          const described = await describeDeal(ctx, args.orgId, deal);
          complete &&= described.read;
          rows.push(described.shown);
        }
        deals = { rows, complete };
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
        ...owedFields,
        customers: v.number(),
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

      const today = await orgToday(ctx, args.orgId, args.asOf);
      const rows = await readCollectionDebts(ctx, args.orgId, ORG_DEBTS);
      const invoices = await readOrgInvoiceDebts(ctx, args.orgId, ORG_DEBTS, currency);
      const { debts, agreed } = oncePerDebt(rows.debts, invoices.debts, currency);

      const byCustomer = new Map<Id<"customers">, Debt[]>();
      for (const debt of debts) {
        const theirs = byCustomer.get(debt.customerId);
        if (theirs) theirs.push(debt);
        else byCustomer.set(debt.customerId, [debt]);
      }
      const ranked = [...byCustomer]
        .map(([customerId, theirs]) => ({ customerId, ...sumOwed(theirs, today, currency) }))
        .sort((a, b) => b.late - a.late || b.amount - a.amount);
      const top = [];
      let named = true;
      for (const { customerId, amount, late } of ranked) {
        if (top.length === TOP_OWING) break;
        named = await hasReadHeadroom(ctx);
        if (!named) break;
        // Another organisation's customer is neither named nor identified. A deleted one of ours still owes.
        const customer = sameOrgOrNull(await ctx.db.get(customerId), args.orgId);
        if (customer) top.push({ customerId, name: `${customer.firstName} ${customer.lastName}`, amount, late });
      }
      const owing = {
        ...sumOwed(debts, today, currency),
        complete: named && agreed && rows.complete && invoices.complete,
        customers: ranked.length,
        top,
      };
      return { currency, customers, owing };
    } catch (error) {
      failGenerically("customerFacts.totals", error);
    }
  },
});
