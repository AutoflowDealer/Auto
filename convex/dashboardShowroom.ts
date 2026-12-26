/**
 * Read-only data for the showroom dashboard (SCRUM-1191): cars sold this calendar month beside last
 * month's, and what needs attention. Four queries so each has its own permission and re-runs alone.
 *
 * No per-deal prices, revenue, cost or profit. The one figure is the asking total of the ageing
 * stock. Monthly revenue comes from `reports.getSalesAndProfitReport` with the bounds `soldCars`
 * returns, and per-deal prices from `dealListRow.figures`.
 *
 * Every read is bounded (https://docs.convex.dev/understanding/best-practices/#only-use-collect-with-a-small-number-of-results).
 * Past a cap the result says `complete: false`; a prefix is never presented as the whole.
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { LEAD_STAGES } from "./constants";
import { pendingDepositResolution } from "./domains/deal";
import { toThousandths } from "./utils/dashboardExpenseSummary";
import { financierDisplay } from "./utils/financierDisplay";
import { ACTIVE_LEADS_CAP } from "./utils/leadStageHelpers";
import { calendarDateInTimeZone, getOrgTimeZone, resolveOrgTimeZone, startOfCalendarDateInZone } from "./utils/orgBusinessDay";
import { PERMISSIONS } from "./utils/permissions";
import { createOrgUserReader, requireTenantAuth } from "./utils/tenancy";
import { AGED_STOCK_DAYS, daysInStockReader } from "./utils/vehicleAgingRead";
import { applicationReason, type DealReason } from "../lib/deals/applicationReason";
import { leadWork } from "./utils/leadActivity";
import { daysSinceLeadActivity, isStaleLead, quietAt } from "../lib/leads/staleLead";

export const SOLD_CARS_PER_MONTH_CAP = 200;
/**
 * Per application status; whole documents on a live query. CLOSED only ever grows, so this is the
 * cap an org reaches first.
 */
export const WAITING_APPLICATIONS_CAP = 500;
/**
 * Served per list. Each item costs several `db.get`/`db.query` calls, and one query may make 4,096
 * (https://docs.convex.dev/production/state/limits, "Index ranges read").
 */
export const WAITING_ITEMS_CAP = 100;
/** AVAILABLE rows read, soft-deleted ones included. */
export const AVAILABLE_VEHICLES_CAP = 1000;
export const AGING_LOOKAHEAD_DAYS = 21;

const ACTIVE_LEAD_STAGES = LEAD_STAGES.filter((stage) => stage !== "WON" && stage !== "LOST");

const nullableString = v.union(v.string(), v.null());
const nullableNumber = v.union(v.number(), v.null());

const vehicleFields = {
  make: v.string(),
  model: v.string(),
  year: v.number(),
};
const vehicleValidator = v.union(v.object(vehicleFields), v.null());

async function ownVehicle(ctx: QueryCtx, orgId: Id<"organizations">, vehicleId: Id<"vehicles">) {
  const vehicle = await ctx.db.get(vehicleId);
  if (!vehicle || vehicle.orgId !== orgId) return null;
  return { make: vehicle.make, model: vehicle.model, year: vehicle.year };
}

async function ownApplication(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  applicationId: Id<"financeApplications"> | undefined
) {
  const app = applicationId ? await ctx.db.get(applicationId) : null;
  return app && app.orgId === orgId ? app : null;
}

/** The Deals page's rule, fed the same facts `sales.list` feeds it. */
async function queueReason(ctx: QueryCtx, app: Doc<"financeApplications">) {
  const hasPendingDepositResolution = await pendingDepositResolution(ctx, app);
  return applicationReason({
    status: app.status,
    companyId: app.companyId,
    disbursedAt: app.disbursedAt,
    supplierSettlementRoute: app.supplierSettlementRoute,
    hasPendingDepositResolution,
  }).reason;
}

async function soldCar(ctx: QueryCtx, sale: Doc<"sales">) {
  const app = await ownApplication(ctx, sale.orgId, sale.applicationId);
  return {
    saleId: sale._id,
    applicationId: app?._id ?? null,
    vehicle: await ownVehicle(ctx, sale.orgId, sale.vehicleId),
    saleDate: sale.saleDate,
    dealNumber: sale.dealNumber ?? null,
    // Only a CLOSED deal can await a receipt, so other statuses skip the reads.
    payoutPending: app?.status === "CLOSED" && (await queueReason(ctx, app)) === "AWAITING_RECEIPT",
  };
}

/** One calendar month of completed sales, oldest first. Month 0 rolls back to December. */
async function soldMonth(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  timeZone: string,
  calendarMonth: { year: number; month: number }
) {
  const firstOf = (offset: number) => {
    const date = new Date(Date.UTC(calendarMonth.year, calendarMonth.month - 1 + offset, 1));
    return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: 1 };
  };
  const first = firstOf(0);
  const start = startOfCalendarDateInZone(timeZone, first);
  const end = startOfCalendarDateInZone(timeZone, firstOf(1)) - 1;
  // A live sale never stores `isDeleted: false`, so the `undefined` range is every live sale.
  const sales = await ctx.db
    .query("sales")
    .withIndex("by_org_status_live_saleDate", (q) =>
      q.eq("orgId", orgId).eq("status", "COMPLETED").eq("isDeleted", undefined)
        .gte("saleDate", start).lte("saleDate", end)
    )
    .take(SOLD_CARS_PER_MONTH_CAP + 1);
  return {
    year: first.year,
    month: first.month,
    start,
    end,
    cars: await Promise.all(sales.slice(0, SOLD_CARS_PER_MONTH_CAP).map((sale) => soldCar(ctx, sale))),
    complete: sales.length <= SOLD_CARS_PER_MONTH_CAP,
  };
}

const soldMonthValidator = v.object({
  year: v.number(),
  month: v.number(),
  start: v.number(),
  end: v.number(),
  cars: v.array(
    v.object({
      saleId: v.id("sales"),
      applicationId: v.union(v.id("financeApplications"), v.null()),
      vehicle: vehicleValidator,
      saleDate: v.number(),
      dealNumber: nullableNumber,
      payoutPending: v.boolean(),
    })
  ),
  complete: v.boolean(),
});

/**
 * A subscription does not re-run when time passes, so the client changes `refreshKey` hourly and at
 * the month boundary. It is never read: the server clock alone decides every date.
 * https://docs.convex.dev/understanding/best-practices/#dont-use-datenow-in-queries
 */
const clockedArgs = { orgId: v.id("organizations"), refreshKey: v.optional(v.number()) };

export const soldCars = query({
  args: clockedArgs,
  returns: v.object({
    current: soldMonthValidator,
    previous: soldMonthValidator,
    today: v.number(),
    daysLeft: v.number(),
  }),
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES]);
    const timeZone = await getOrgTimeZone(ctx, args.orgId);
    const { year, month, day } = calendarDateInTimeZone(timeZone, Date.now());
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return {
      current: await soldMonth(ctx, args.orgId, timeZone, { year, month }),
      previous: await soldMonth(ctx, args.orgId, timeZone, { year, month: month - 1 }),
      today: day,
      daysLeft: daysInMonth - day,
    };
  },
});

async function applicationsInStatus(ctx: QueryCtx, orgId: Id<"organizations">, status: "APPROVED" | "CLOSED") {
  const rows = await ctx.db
    .query("financeApplications")
    .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status))
    .order("desc")
    .take(WAITING_APPLICATIONS_CAP + 1);
  return {
    rows: rows.slice(0, WAITING_APPLICATIONS_CAP),
    complete: rows.length <= WAITING_APPLICATIONS_CAP,
  };
}

async function waitingItem(ctx: QueryCtx, app: Doc<"financeApplications">) {
  const [company, quote] = await Promise.all([
    app.companyId ? ctx.db.get(app.companyId) : null,
    ctx.db.get(app.quoteId),
  ]);
  const ownCompany = company && company.orgId === app.orgId ? company : null;
  const ownQuote = quote && quote.orgId === app.orgId ? quote : null;
  return {
    applicationId: app._id,
    dealNumber: app.dealNumber ?? null,
    vehicle: await ownVehicle(ctx, app.orgId, app.vehicleId),
    ...financierDisplay(app, ownCompany, ownQuote),
  };
}

/** The deal's sale, only while it is this org's live completed one. */
async function completedSale(ctx: QueryCtx, app: Doc<"financeApplications">) {
  const sale = app.finalizedSaleId ? await ctx.db.get(app.finalizedSaleId) : null;
  return sale && sale.orgId === app.orgId && !sale.isDeleted && sale.status === "COMPLETED" ? sale : null;
}

async function payoutItem(ctx: QueryCtx, app: Doc<"financeApplications">) {
  const sale = await completedSale(ctx, app);
  return { ...(await waitingItem(ctx, app)), saleId: sale?._id ?? null, since: sale?.saleDate ?? null };
}

async function deliveryItem(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
  readOrgUser: ReturnType<typeof createOrgUserReader>
) {
  const salesperson = await readOrgUser(app.salespersonId);
  return {
    ...(await waitingItem(ctx, app)),
    saleId: (await completedSale(ctx, app))?._id ?? null,
    // `approvedAt` is stamped by the move to APPROVED, which is what makes a deal ready here.
    // `updatedAt` moves on any later edit, so an unstamped deal reports no date instead.
    since: app.approvedAt ?? null,
    salespersonName: salesperson?.name ?? null,
    // The fact `registerVehicleHandover` writes and refuses on. The deal stays queued until it closes.
    handedOver: Boolean(app.vehicleHandoverAt),
  };
}

const waitingFields = {
  applicationId: v.id("financeApplications"),
  saleId: v.union(v.id("sales"), v.null()),
  dealNumber: nullableNumber,
  vehicle: vehicleValidator,
  companyName: v.string(),
  companyLabelKey: nullableString,
  since: nullableNumber,
};

/** The oldest matches of a newest-first scan, still newest first. They have waited longest. */
async function oldestMatching(
  ctx: QueryCtx,
  scan: Awaited<ReturnType<typeof applicationsInStatus>>,
  reason: DealReason
) {
  const reasons = await Promise.all(scan.rows.map((app) => queueReason(ctx, app)));
  const matches = scan.rows.filter((_, index) => reasons[index] === reason);
  return {
    apps: matches.slice(-WAITING_ITEMS_CAP),
    complete: scan.complete && matches.length <= WAITING_ITEMS_CAP,
  };
}

export const waitingDeals = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    payouts: v.object({ items: v.array(v.object(waitingFields)), complete: v.boolean() }),
    deliveries: v.object({
      items: v.array(v.object({ ...waitingFields, salespersonName: nullableString, handedOver: v.boolean() })),
      complete: v.boolean(),
    }),
  }),
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES]);
    const closed = await applicationsInStatus(ctx, args.orgId, "CLOSED");
    const approved = await applicationsInStatus(ctx, args.orgId, "APPROVED");
    const unpaid = await oldestMatching(ctx, closed, "AWAITING_RECEIPT");
    const ready = await oldestMatching(ctx, approved, "READY_FOR_HANDOVER");
    const readOrgUser = createOrgUserReader(ctx, args.orgId);
    return {
      payouts: {
        items: await Promise.all(unpaid.apps.map((app) => payoutItem(ctx, app))),
        complete: unpaid.complete,
      },
      deliveries: {
        items: await Promise.all(ready.apps.map((app) => deliveryItem(ctx, app, readOrgUser))),
        complete: ready.complete,
      },
    };
  },
});

async function activeLeads(ctx: QueryCtx, orgId: Id<"organizations">) {
  const rows: Doc<"leads">[] = [];
  let complete = true;
  for (const stage of ACTIVE_LEAD_STAGES) {
    const remaining = ACTIVE_LEADS_CAP - rows.length;
    const read = await ctx.db
      .query("leads")
      .withIndex("by_org_stage", (q) => q.eq("orgId", orgId).eq("stage", stage))
      .take(remaining + 1);
    rows.push(...read.slice(0, remaining));
    if (read.length > remaining) {
      complete = false;
      break;
    }
  }
  return { rows: rows.filter((lead) => !lead.isDeleted), complete };
}

export const quietLeads = query({
  args: clockedArgs,
  returns: v.object({
    activeCount: v.number(),
    quietCount: v.number(),
    unassignedQuietCount: v.number(),
    longestQuietDays: nullableNumber,
    nextQuietAt: v.optional(v.number()),
    complete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_LEADS]);
    const { rows, complete } = await activeLeads(ctx, args.orgId);
    const now = Date.now();
    let quietCount = 0;
    let unassignedQuietCount = 0;
    let longestQuietDays = 0;
    let nextQuietAt: number | undefined;
    for (const lead of rows) {
      const { workedAt } = leadWork(lead);
      if (isStaleLead({ stage: lead.stage, workedAt }, now)) {
        quietCount++;
        if (!lead.assignedUserId) unassignedQuietCount++;
        longestQuietDays = Math.max(longestQuietDays, daysSinceLeadActivity(workedAt, now));
      } else {
        const at = quietAt(workedAt);
        if (nextQuietAt === undefined || at < nextQuietAt) nextQuietAt = at;
      }
    }
    return {
      activeCount: rows.length, quietCount, unassignedQuietCount,
      longestQuietDays: quietCount ? longestQuietDays : null,
      ...(nextQuietAt !== undefined ? { nextQuietAt } : {}),
      complete,
    };
  },
});

/** Null unless every price and the returned total are exact in thousandths. */
function exactTotal(amounts: number[]): number | null {
  let thousandths = 0;
  for (const amount of amounts) {
    const next = toThousandths(amount);
    if (next === null) return null;
    thousandths += next;
    if (!Number.isSafeInteger(thousandths)) return null;
  }
  const total = thousandths / 1000;
  return toThousandths(total) === thousandths ? total : null;
}

export const agingStock = query({
  args: clockedArgs,
  returns: v.object({
    availableCount: v.number(),
    cars: v.array(v.object({ vehicleId: v.id("vehicles"), ...vehicleFields, ageDays: v.number() })),
    agedCount: v.number(),
    thresholdDateUtc: nullableNumber,
    askingTotal: nullableNumber,
    pricedCount: v.number(),
    currency: v.string(),
    complete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);
    const read = await ctx.db
      .query("vehicles")
      .withIndex("by_org_status", (q) => q.eq("orgId", args.orgId).eq("status", "AVAILABLE"))
      .take(AVAILABLE_VEHICLES_CAP + 1);
    const complete = read.length <= AVAILABLE_VEHICLES_CAP;
    const available = read.slice(0, AVAILABLE_VEHICLES_CAP).filter((vehicle) => !vehicle.isDeleted);
    const settings = await ctx.db
      .query("orgSettings")
      .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
      .unique();
    const timeZone = resolveOrgTimeZone(settings?.timezone);
    const stockOf = daysInStockReader(timeZone);
    const listed = available
      .flatMap((vehicle) => {
        const stock = stockOf(vehicle);
        if (!stock || stock.days + AGING_LOOKAHEAD_DAYS < AGED_STOCK_DAYS) return [];
        return [{ vehicle, ageDays: stock.days }];
      })
      .sort((a, b) => b.ageDays - a.ageDays);

    // A date for display, not an instant. Calendar days can be 23 or 25 hours long.
    const youngest = listed.at(-1)?.ageDays;
    const { year, month, day } = calendarDateInTimeZone(timeZone, Date.now());
    const thresholdDateUtc = complete && youngest !== undefined && youngest < AGED_STOCK_DAYS
      ? Date.UTC(year, month - 1, day + AGED_STOCK_DAYS - youngest)
      : null;

    // The schema requires a number, so "no asking price" is stored as zero or less.
    const prices = listed.map(({ vehicle }) => vehicle.sellingPrice).filter((price) => price > 0);

    return {
      availableCount: available.length,
      cars: listed.map(({ vehicle, ageDays }) => ({
        vehicleId: vehicle._id,
        make: vehicle.make,
        model: vehicle.model,
        year: vehicle.year,
        ageDays,
      })),
      agedCount: listed.filter(({ ageDays }) => ageDays >= AGED_STOCK_DAYS).length,
      thresholdDateUtc,
      askingTotal: complete && prices.length === listed.length ? exactTotal(prices) : null,
      pricedCount: prices.length,
      currency: settings?.currency ?? "JOD",
      complete,
    };
  },
});
