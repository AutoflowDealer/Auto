/**
 * The open quotes board of "New sale and quotes": what is still open and whose step it is, and the
 * older quotes with how each ended. Read only. Both queries need the sales and the customers
 * permission, and return no cost, profit or commission to anyone.
 */
import { v, ConvexError, type Infer } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { PERMISSIONS } from "./utils/permissions";
import { isCashQuote, quoteState, type QuoteState } from "./utils/quoteStep";
import { requireTenantAuth, sameOrgOrNull } from "./utils/tenancy";
import { hasReadHeadroom, readBoundedStream } from "./utils/transactionReadHeadroom";

/** Newest quotes the board reads. */
const BOARD_QUOTES = 200;
const PENDING_REQUESTS = 200;
/** Sales, and apart from them applications, read for one quote. */
const QUOTE_LINKS = 10;
const OLDER_PAGE = 50;

const cardFields = {
  quoteId: v.id("quotes"),
  /** Absent when the stored reference is not this organisation's. */
  customerId: v.optional(v.id("customers")),
  customerName: v.union(v.string(), v.null()),
  vehicle: v.union(v.string(), v.null()),
  moreVehicles: v.number(),
  price: v.number(),
  financed: v.boolean(),
  mine: v.boolean(),
  createdAt: v.number(),
};

const openRow = v.object({
  ...cardFields,
  step: v.union(
    v.literal("SEND"),
    v.literal("CUSTOMER_ANSWER"),
    v.literal("START_APPLICATION"),
    v.literal("MAKE_DEAL"),
    v.literal("CONFIRM_DEPOSIT"),
    v.literal("CLOSE")
  ),
  waitingOn: v.union(v.literal("US"), v.literal("CUSTOMER"), v.literal("ACCOUNTANT")),
  since: v.optional(v.number()),
});

const olderRow = v.object({
  ...cardFields,
  outcome: v.union(v.literal("REPLACED"), v.literal("DEAL"), v.literal("CLOSED"), v.literal("APPLICATION_ENDED")),
  applicationId: v.optional(v.id("financeApplications")),
  saleId: v.optional(v.id("sales")),
});

function failGenerically(name: string, error: unknown): never {
  if (error instanceof ConvexError) throw error;
  console.error(name, error);
  throw new ConvexError("An unexpected error occurred. Please try again later.");
}

function quotesOf(ctx: QueryCtx, orgId: Id<"organizations">, createdBy?: Id<"users">) {
  const table = ctx.db.query("quotes");
  const source = createdBy
    ? table.withIndex("by_org_createdBy", (q) => q.eq("orgId", orgId).eq("createdBy", createdBy))
    : table.withIndex("by_org", (q) => q.eq("orgId", orgId));
  return source.order("desc");
}

async function linksOf(ctx: QueryCtx, quote: Doc<"quotes">) {
  const applications = await readBoundedStream(
    ctx,
    ctx.db
      .query("financeApplications")
      .withIndex("by_org_quote", (q) => q.eq("orgId", quote.orgId).eq("quoteId", quote._id))
      .order("desc"),
    QUOTE_LINKS
  );
  const sales = await readBoundedStream(
    ctx,
    ctx.db.query("sales").withIndex("by_quote", (q) => q.eq("quoteId", quote._id)),
    QUOTE_LINKS
  );
  const complete = [applications, sales].every((read) => !read.outOfHeadroom && read.docs.length <= QUOTE_LINKS);
  return { applications: applications.docs, sales: sales.docs.filter((sale) => sale.orgId === quote.orgId), complete };
}

/** The parts of a row both lists share. `read` is false when there was no room left to look up names. */
async function card(ctx: QueryCtx, quote: Doc<"quotes">, userId: Id<"users">) {
  const customer = (await hasReadHeadroom(ctx))
    ? sameOrgOrNull(await ctx.db.get(quote.customerId), quote.orgId)
    : undefined;
  const vehicle = (await hasReadHeadroom(ctx))
    ? sameOrgOrNull(await ctx.db.get(quote.vehicleId), quote.orgId)
    : undefined;
  const fields = {
    quoteId: quote._id,
    ...(customer && { customerId: customer._id }),
    customerName: customer ? `${customer.firstName} ${customer.lastName}` : null,
    vehicle: vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : null,
    moreVehicles: Math.max((quote.vehicleItems?.length ?? 1) - 1, 0),
    price: quote.vehiclePrice,
    financed: !isCashQuote(quote),
    mine: quote.createdBy === userId,
    createdAt: quote.createdAt,
  };
  return { fields, read: customer !== undefined && vehicle !== undefined };
}

async function pendingDepositRequests(ctx: QueryCtx, orgId: Id<"organizations">) {
  const source = ctx.db
    .query("depositRequests")
    .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "PENDING"))
    .order("desc");
  const read = await readBoundedStream(ctx, source, PENDING_REQUESTS);
  const askedAt = new Map(read.docs.map((request) => [request.quoteId, request.requestedAt]));
  return { askedAt, complete: !read.outOfHeadroom && read.docs.length <= PENDING_REQUESTS };
}

const BOARD_PERMISSIONS = [PERMISSIONS.VIEW_SALES, PERMISSIONS.VIEW_CUSTOMERS];

/** The open quotes among the newest, each with its next step. */
export const open = query({
  args: { orgId: v.id("organizations"), mine: v.optional(v.boolean()) },
  returns: v.object({
    currency: v.string(),
    rows: v.array(openRow),
    counts: v.object({ open: v.number(), ours: v.number() }),
    complete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    try {
      const { user } = await requireTenantAuth(ctx, args.orgId, BOARD_PERMISSIONS);
      const currency = await getOrgCurrency(ctx, args.orgId);
      const requests = await pendingDepositRequests(ctx, args.orgId);
      const read = await readBoundedStream(ctx, quotesOf(ctx, args.orgId, args.mine ? user._id : undefined), BOARD_QUOTES);
      let complete = requests.complete && !read.outOfHeadroom && read.docs.length <= BOARD_QUOTES;

      const rows: Infer<typeof openRow>[] = [];
      // One quote at a time: the read budget is one for the whole call.
      for (const quote of read.docs.slice(0, BOARD_QUOTES)) {
        const links = await linksOf(ctx, quote);
        // A quote whose deal could not be read is left out rather than shown as open.
        if (!links.complete) {
          complete = false;
          continue;
        }
        const state = quoteState(quote, { ...links, depositRequestedAt: requests.askedAt.get(quote._id) });
        if (state.state !== "OPEN") continue;
        const { fields, read: named } = await card(ctx, quote, user._id);
        complete &&= named;
        const { state: _open, ...step } = state;
        rows.push({ ...fields, ...step });
      }
      const ours = rows.filter((row) => row.waitingOn === "US").length;
      return { currency, rows, counts: { open: rows.length, ours }, complete };
    } catch (error) {
      failGenerically("quoteBoard.open", error);
    }
  },
});

/** Every quote that has ended, newest first, a page at a time. A page holds fewer when some are still open. */
export const older = query({
  args: { orgId: v.id("organizations"), mine: v.optional(v.boolean()), paginationOpts: paginationOptsValidator },
  returns: v.object({
    currency: v.string(),
    page: v.array(olderRow),
    isDone: v.boolean(),
    continueCursor: v.string(),
    complete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    try {
      const { user } = await requireTenantAuth(ctx, args.orgId, BOARD_PERMISSIONS);
      const currency = await getOrgCurrency(ctx, args.orgId);
      const numItems = Math.min(args.paginationOpts.numItems, OLDER_PAGE);
      const result = await quotesOf(ctx, args.orgId, args.mine ? user._id : undefined).paginate({
        ...args.paginationOpts,
        numItems,
      });
      let complete = true;
      const page: Infer<typeof olderRow>[] = [];
      for (const quote of result.page) {
        const links = await linksOf(ctx, quote);
        if (!links.complete) {
          complete = false;
          continue;
        }
        const state: QuoteState = quoteState(quote, links);
        if (state.state !== "ENDED") continue;
        const { fields, read: named } = await card(ctx, quote, user._id);
        complete &&= named;
        const { state: _ended, ...ending } = state;
        page.push({ ...fields, ...ending });
      }
      return { currency, page, isDone: result.isDone, continueCursor: result.continueCursor, complete };
    } catch (error) {
      failGenerically("quoteBoard.older", error);
    }
  },
});
