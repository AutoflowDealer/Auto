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
import { isSystemOwnerRole, PERMISSIONS } from "./utils/permissions";
import { refuseCashDealOnSourcedVehicle } from "./utils/quoteIntakeRefusals";
import { isCashQuote, isDeadApplication, isLiveSale, quoteState, type QuoteState } from "./utils/quoteStep";
import { requireTenantAuth, sameOrgOrNull } from "./utils/tenancy";
import { hasReadHeadroom, readBoundedStream } from "./utils/transactionReadHeadroom";
import { assertQuotableVehicle } from "./utils/vehicleLiveness";

/** Newest quotes the board reads. */
const BOARD_QUOTES = 200;
const OLDER_PAGE = 50;
/** What one page of older quotes may read while finding the quotes themselves. */
const OLDER_PAGE_ROWS = 100;
const OLDER_PAGE_BYTES = 4 * 1024 * 1024;

const cardFields = {
  quoteId: v.id("quotes"),
  /** Absent when the customer is deleted or the stored reference is not this organisation's. */
  customerId: v.optional(v.id("customers")),
  customerName: v.union(v.string(), v.null()),
  /** Null, with no count of further cars, for a person who may not see vehicles. */
  vehicle: v.union(v.string(), v.null()),
  moreVehicles: v.optional(v.number()),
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
    v.literal("DIRECT_SALE"),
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

/**
 * Rows up to and with the first one that settles the question, or all of them. Undefined when the
 * read budget ended first, so that a half-read history is never classified.
 */
async function readUntil<Row>(ctx: QueryCtx, source: AsyncIterable<Row>, settles: (row: Row) => boolean) {
  const iterator = source[Symbol.asyncIterator]();
  const rows: Row[] = [];
  try {
    while (await hasReadHeadroom(ctx)) {
      const next = await iterator.next();
      if (next.done) return rows;
      rows.push(next.value);
      if (settles(next.value)) return rows;
    }
    return undefined;
  } finally {
    await iterator.return?.();
  }
}

/** The sales and applications that decide whether a quote ended. Undefined when they could not be read. */
async function linksOf(ctx: QueryCtx, quote: Doc<"quotes">) {
  if (quote.supersededAt !== undefined) return { applications: [], sales: [] };
  const own = (row: { orgId: Id<"organizations"> }) => row.orgId === quote.orgId;
  const rows = await readUntil(
    ctx,
    ctx.db.query("sales").withIndex("by_quote", (q) => q.eq("quoteId", quote._id)),
    (sale) => own(sale) && isLiveSale(sale)
  );
  if (!rows) return undefined;
  const sales = rows.filter(own);
  if (sales.some(isLiveSale)) return { applications: [], sales };
  const applications = await readUntil(
    ctx,
    ctx.db
      .query("financeApplications")
      .withIndex("by_org_quote", (q) => q.eq("orgId", quote.orgId).eq("quoteId", quote._id))
      .order("desc"),
    (application) => !isDeadApplication(application)
  );
  return applications && { applications, sales };
}

/** When the quote's longest-waiting deposit request was made. Undefined when it could not be read. */
async function depositRequestOf(ctx: QueryCtx, quote: Doc<"quotes">) {
  const own = (row: Doc<"depositRequests">) => row.orgId === quote.orgId;
  const rows = await readUntil(
    ctx,
    ctx.db
      .query("depositRequests")
      .withIndex("by_quote_status", (q) => q.eq("quoteId", quote._id).eq("status", "PENDING"))
      .order("asc"),
    own
  );
  return rows && { depositRequestedAt: rows.find(own)?.requestedAt };
}

/** Asks a write path's own guard, so the board keeps no second copy of its rule. */
function refuses(guard: () => void) {
  try {
    guard();
    return false;
  } catch (error) {
    if (error instanceof ConvexError) return true;
    throw error;
  }
}

/**
 * Whether every car of the quote can still be offered, and whether a cash deal refuses the quote for
 * its lines or cars. Undefined when a car could not be read. That a car is consigned, or that there is
 * more than one, is used only for a person who may see vehicles, because the step would tell it.
 */
async function carsOf(ctx: QueryCtx, quote: Doc<"quotes">, showCar: boolean) {
  const ids = new Set([quote.vehicleId, ...(quote.vehicleItems ?? []).map((item) => item.vehicleId)]);
  // A cash deal is opened for exactly one line (`quoteIntake`).
  let cashDealRefused = showCar && quote.vehicleItems !== undefined && quote.vehicleItems.length !== 1;
  for (const id of ids) {
    if (!(await hasReadHeadroom(ctx))) return undefined;
    const car = sameOrgOrNull(await ctx.db.get(id), quote.orgId);
    if (!car || refuses(() => assertQuotableVehicle(car))) return { carsLive: false, cashDealRefused };
    cashDealRefused ||= showCar && refuses(() => refuseCashDealOnSourcedVehicle(true, [car]));
  }
  return { carsLive: true, cashDealRefused };
}

/**
 * The parts of a row both lists share. The car is read only for a person who may see vehicles.
 * `read` is false when there was no room left to look up names.
 */
async function card(ctx: QueryCtx, quote: Doc<"quotes">, userId: Id<"users">, showCar: boolean) {
  const stored = (await hasReadHeadroom(ctx))
    ? sameOrgOrNull(await ctx.db.get(quote.customerId), quote.orgId)
    : undefined;
  const customer = stored?.isDeleted ? null : stored;
  let vehicle: Doc<"vehicles"> | null | undefined = null;
  if (showCar) {
    vehicle = (await hasReadHeadroom(ctx)) ? sameOrgOrNull(await ctx.db.get(quote.vehicleId), quote.orgId) : undefined;
  }
  const fields = {
    quoteId: quote._id,
    ...(customer && { customerId: customer._id }),
    customerName: customer ? `${customer.firstName} ${customer.lastName}` : null,
    vehicle: vehicle ? `${vehicle.year} ${vehicle.make} ${vehicle.model}` : null,
    ...(showCar && { moreVehicles: Math.max((quote.vehicleItems?.length ?? 1) - 1, 0) }),
    price: quote.vehiclePrice,
    financed: !isCashQuote(quote),
    mine: quote.createdBy === userId,
    createdAt: quote.createdAt,
  };
  return { fields, read: customer !== undefined && vehicle !== undefined };
}

const seesVehicles = (role: Doc<"roles">) =>
  isSystemOwnerRole(role) || role.permissions.includes(PERMISSIONS.VIEW_VEHICLES);

/** The quote's row when it is open, null when it has ended, undefined when it could not be read. */
async function openRowOf(ctx: QueryCtx, quote: Doc<"quotes">, userId: Id<"users">, showCar: boolean) {
  const links = await linksOf(ctx, quote);
  if (!links) return undefined;
  if (quoteState(quote, links).state !== "OPEN") return null;
  const request = await depositRequestOf(ctx, quote);
  const cars = await carsOf(ctx, quote, showCar);
  if (!request || !cars) return undefined;
  const state = quoteState(quote, { ...links, ...request, ...cars });
  if (state.state !== "OPEN") return null;
  const { fields, read } = await card(ctx, quote, userId, showCar);
  const { state: _open, ...step } = state;
  return { row: { ...fields, ...step }, read };
}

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
      const { user, role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES, PERMISSIONS.VIEW_CUSTOMERS]);
      const showCar = seesVehicles(role);
      const currency = await getOrgCurrency(ctx, args.orgId);
      const read = await readBoundedStream(ctx, quotesOf(ctx, args.orgId, args.mine ? user._id : undefined), BOARD_QUOTES);
      let complete = !read.outOfHeadroom && read.docs.length <= BOARD_QUOTES;

      const rows: Infer<typeof openRow>[] = [];
      // One quote at a time: the read budget is one for the whole call.
      for (const quote of read.docs.slice(0, BOARD_QUOTES)) {
        const open = await openRowOf(ctx, quote, user._id, showCar);
        // A quote that could not be read is left out rather than shown with a guessed step.
        if (open === undefined) complete = false;
        if (!open) continue;
        complete &&= open.read;
        rows.push(open.row);
      }
      const ours = rows.filter((row) => row.waitingOn === "US").length;
      return { currency, rows, counts: { open: rows.length, ours }, complete };
    } catch (error) {
      failGenerically("quoteBoard.open", error);
    }
  },
});

/**
 * Every quote that has ended, newest first, a page at a time. A page holds fewer when some are still
 * open. Of the pagination options only the cursor and the page size are used.
 *
 * When the read budget ends before a quote of the page is classified, or Convex marks the page
 * `SplitRequired`, the answer holds the rows classified so far, `complete: false`, `isDone: false` and
 * the caller's own cursor: ask again from it with a smaller page and replace these rows.
 * `usePaginatedQuery` cannot do that, so the screen pages with `useQuery`.
 */
export const older = query({
  args: { orgId: v.id("organizations"), mine: v.optional(v.boolean()), paginationOpts: paginationOptsValidator },
  returns: v.object({
    currency: v.string(),
    page: v.array(olderRow),
    isDone: v.boolean(),
    continueCursor: v.union(v.string(), v.null()),
    complete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    try {
      const { user, role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES, PERMISSIONS.VIEW_CUSTOMERS]);
      const showCar = seesVehicles(role);
      const currency = await getOrgCurrency(ctx, args.orgId);
      const { cursor, numItems } = args.paginationOpts;
      const result = await quotesOf(ctx, args.orgId, args.mine ? user._id : undefined).paginate({
        cursor,
        numItems: Math.max(1, Math.min(Math.floor(numItems) || 1, OLDER_PAGE)),
        maximumRowsRead: OLDER_PAGE_ROWS,
        maximumBytesRead: OLDER_PAGE_BYTES,
      });
      const page: Infer<typeof olderRow>[] = [];
      for (const quote of result.page) {
        const links = await linksOf(ctx, quote);
        const state: QuoteState | undefined = links && quoteState(quote, links);
        if (state && state.state !== "ENDED") continue;
        const described = state && (await card(ctx, quote, user._id, showCar));
        // Ending the page here, with the same cursor, is what keeps this quote from being skipped.
        if (!state || !described?.read) {
          return { currency, page, isDone: false, continueCursor: cursor, complete: false };
        }
        const { state: _ended, ...ending } = state;
        page.push({ ...described.fields, ...ending });
      }
      // Such a page "might be incomplete", and nothing promises that its `continueCursor` skips nothing:
      // https://docs.convex.dev/api/interfaces/server.PaginationResult
      if (result.pageStatus === "SplitRequired") {
        return { currency, page, isDone: false, continueCursor: cursor, complete: false };
      }
      return { currency, page, isDone: result.isDone, continueCursor: result.continueCursor, complete: true };
    } catch (error) {
      failGenerically("quoteBoard.older", error);
    }
  },
});
