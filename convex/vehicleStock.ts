/**
 * SCRUM-1207 row 1.6: stock facts for the Cars page. Read only, and separate from `vehicles.list`
 * so today's answers do not change. No cost, profit or commission leaves this module.
 * "Held by a deal" is not repeated here: `vehicleAvailability.pickerAvailability` answers it.
 * Every read is one at a time against the transaction's headroom; a partial answer says so.
 * Invariant and role table: docs/adr/2026-12-23-vehicle-stock-facts.md.
 */
import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { vehicleCreatedAt } from "./aggregates";
import { calendarDateInTimeZone, getOrgTimeZone } from "./utils/orgBusinessDay";
import { isSystemOwnerRole, PERMISSIONS } from "./utils/permissions";
import { requireTenantAuth, type TenantAuthContext } from "./utils/tenancy";
import { hasReadHeadroom, inTurn, readBoundedStream } from "./utils/transactionReadHeadroom";
import { AGED_STOCK_DAYS } from "./utils/vehicleAgingRead";

/** The largest page the vehicles screen loads at once. */
export const ROW_IDS_CAP = 100;
/** Cars read for the counts, soft-deleted ones included. */
export const STOCK_VEHICLES_CAP = 2000;
/** Waiting requests read from each request table, newest first. */
export const PENDING_REQUESTS_CAP = 200;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Every status a car in stock or on order can have; SOLD and ARCHIVED only grow and are never read. */
const STOCK_STATUSES = ["AVAILABLE", "RESERVED", "IN_INSPECTION", "IN_REPAIR", "SOURCING"] as const;

/** A sourced car not yet arrived. `preHoldStatus` is stale on a car that was since bought outright. */
function isOnOrder(car: Doc<"vehicles">) {
  if (car.sourceType !== "SOURCED" || car.arrivedAt !== undefined) return false;
  return car.status === "SOURCING" || car.preHoldStatus === "SOURCING";
}

function isInStock(car: Doc<"vehicles">) {
  if (car.isDeleted || car.status === "SOLD" || car.status === "ARCHIVED") return false;
  return !isOnOrder(car);
}

/** The Cars page and the dashboard count local dates from arrival, or entry if arrival is unknown. */
export function daysInStockReader(timeZone: string) {
  const dayOf = (at: number) => {
    const { year, month, day } = calendarDateInTimeZone(timeZone, at);
    return Date.UTC(year, month - 1, day) / DAY_MS;
  };
  const today = dayOf(Date.now());
  return (car: Doc<"vehicles">) => {
    if (!isInStock(car)) return null;
    const since = car.arrivedAt ?? vehicleCreatedAt(car);
    const basis = car.arrivedAt === undefined ? ("ADDED" as const) : ("ARRIVED" as const);
    return { since, basis, days: Math.max(0, today - dayOf(since)) };
  };
}

/** Newest first, so a cap never replaces a car's newest status request with an older one. */
async function pendingRequests(ctx: QueryCtx, orgId: Id<"organizations">) {
  const statuses = await readBoundedStream(
    ctx,
    ctx.db
      .query("vehicleStatusRequests")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "PENDING"))
      .order("desc"),
    PENDING_REQUESTS_CAP,
  );
  const edits = await readBoundedStream(
    ctx,
    ctx.db
      .query("vehicleEdits")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "PENDING"))
      .order("desc"),
    PENDING_REQUESTS_CAP,
  );
  return {
    statuses: statuses.docs.slice(0, PENDING_REQUESTS_CAP),
    edits: edits.docs.slice(0, PENDING_REQUESTS_CAP),
    complete: [statuses, edits].every((read) => !read.outOfHeadroom && read.docs.length <= PENDING_REQUESTS_CAP),
  };
}

/** The permission `vehicleEdits.listPending` and `vehicleRequests.listPending` require. */
const isApprover = (role: Doc<"roles">) =>
  isSystemOwnerRole(role) || role.permissions.includes(PERMISSIONS.EDIT_VEHICLES);

/** A name only for an active member here: `createOrgUserReader` also names one being removed. */
function activeMemberNameReader(ctx: QueryCtx, orgId: Id<"organizations">) {
  const cache = new Map<Id<"users">, Promise<string | null>>();
  const read = async (userId: Id<"users">) => {
    const membership = await ctx.db
      .query("memberships")
      .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
      .unique();
    if (!membership || membership.offboardingStatus) return null;
    return (await ctx.db.get(userId))?.name ?? null;
  };
  return (userId: Id<"users">) => {
    const name = cache.get(userId) ?? read(userId);
    cache.set(userId, name);
    return name;
  };
}

const waitingValidator = v.object({
  kind: v.union(v.literal("STATUS"), v.literal("EDIT")),
  mine: v.boolean(),
  requestedStatus: v.optional(v.string()),
  requestedPrice: v.optional(v.number()),
  // Only for an approver, or for the caller's own request.
  requestedAt: v.optional(v.number()),
  requestedByName: v.optional(v.union(v.string(), v.null())),
});

function waitingReader(ctx: QueryCtx, orgId: Id<"organizations">, caller: TenantAuthContext) {
  const readName = activeMemberNameReader(ctx, orgId);
  const approver = isApprover(caller.role);
  const isMine = (request: { requestedBy: Id<"users"> }) => request.requestedBy === caller.user._id;
  const who = async (request: { requestedBy: Id<"users">; createdAt: number }) => {
    const mine = isMine(request);
    if (!approver && !mine) return { mine };
    return { mine, requestedAt: request.createdAt, requestedByName: await readName(request.requestedBy) };
  };
  return async (vehicleId: Id<"vehicles">, pending: Awaited<ReturnType<typeof pendingRequests>>) => {
    const statuses = pending.statuses
      .filter((request) => request.vehicleId === vehicleId)
      // A viewer gets the newest one, which `vehicles.list` shows, and their own.
      .filter((request, index) => approver || index === 0 || isMine(request))
      .reverse()
      .map(async (request) => ({
        kind: "STATUS" as const,
        requestedStatus: request.requestedStatus,
        ...(await who(request)),
      }));
    const edits = pending.edits
      .filter((request) => request.vehicleId === vehicleId)
      .reverse()
      .map(async (request) => {
        const person = await who(request);
        const { sellingPrice, status } = request.payload;
        const shown = approver || person.mine;
        return {
          kind: "EDIT" as const,
          ...(shown && sellingPrice !== undefined ? { requestedPrice: sellingPrice } : {}),
          ...(shown && status !== undefined ? { requestedStatus: status } : {}),
          ...person,
        };
      });
    return Promise.all([...statuses, ...edits]);
  };
}

/** `UNKNOWN`: the price was since changed by a path that records no history. */
function lastPriceChange(car: Doc<"vehicles">, newest: Doc<"vehiclePriceHistory"> | null) {
  if (!newest) return null;
  if (newest.newPrice !== car.sellingPrice) return "UNKNOWN" as const;
  return { at: newest.changedAt, from: newest.oldPrice, to: newest.newPrice };
}

/** The asked cars this caller may see, and the ids there was no headroom left to read. */
async function readRowCars(ctx: QueryCtx, orgId: Id<"organizations">, vehicleIds: Id<"vehicles">[]) {
  const found: { car: Doc<"vehicles">; change: Doc<"vehiclePriceHistory"> | null }[] = [];
  const notRead: Id<"vehicles">[] = [];
  await inTurn(vehicleIds, async (vehicleId) => {
    if (notRead.length > 0 || !(await hasReadHeadroom(ctx))) {
      notRead.push(vehicleId);
      return;
    }
    const car = await ctx.db.get(vehicleId);
    // The same cars `vehicles.list` shows: this organisation's, not deleted.
    if (!car || car.orgId !== orgId || car.isDeleted) return;
    const change = await ctx.db
      .query("vehiclePriceHistory")
      .withIndex("by_org_vehicle", (q) => q.eq("orgId", orgId).eq("vehicleId", vehicleId))
      .order("desc")
      .first();
    found.push({ car, change });
  });
  return { found, notRead };
}

export const rows = query({
  args: {
    orgId: v.id("organizations"),
    vehicleIds: v.array(v.id("vehicles")),
    // Never read: a client changes it to re-run the query on a new day.
    refreshKey: v.optional(v.number()),
  },
  returns: v.object({
    cars: v.array(
      v.object({
        vehicleId: v.id("vehicles"),
        stock: v.union(
          v.object({ since: v.number(), basis: v.union(v.literal("ARRIVED"), v.literal("ADDED")), days: v.number() }),
          v.null(),
        ),
        lastPriceChange: v.union(
          v.object({ at: v.number(), from: v.number(), to: v.number() }),
          v.literal("UNKNOWN"),
          v.null(),
        ),
        waiting: v.array(waitingValidator),
      }),
    ),
    /** Asked ids the read budget did not reach. They are not deleted: ask for them again. */
    notRead: v.array(v.id("vehicles")),
    waitingComplete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const caller = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);
    if (args.vehicleIds.length > ROW_IDS_CAP) throw new ConvexError("Too many vehicles in one request.");
    const stockOf = daysInStockReader(await getOrgTimeZone(ctx, args.orgId));
    const { found, notRead } = await readRowCars(ctx, args.orgId, [...new Set(args.vehicleIds)]);
    const pending = await pendingRequests(ctx, args.orgId);
    const waitingOn = waitingReader(ctx, args.orgId, caller);
    const cars = await Promise.all(
      found.map(async ({ car, change }) => ({
        vehicleId: car._id,
        stock: stockOf(car),
        lastPriceChange: lastPriceChange(car, change),
        waiting: await waitingOn(car._id, pending),
      })),
    );
    return { cars, notRead, waitingComplete: pending.complete };
  },
});

/** Every non-deleted car in stock or on order, one bounded read. */
async function readStock(ctx: QueryCtx, orgId: Id<"organizations">) {
  const read: Doc<"vehicles">[] = [];
  let complete = true;
  for (const status of STOCK_STATUSES) {
    const remaining = STOCK_VEHICLES_CAP - read.length;
    const batch = await readBoundedStream(
      ctx,
      ctx.db.query("vehicles").withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status)),
      remaining,
    );
    read.push(...batch.docs.slice(0, remaining));
    if (batch.outOfHeadroom || batch.docs.length > remaining) {
      complete = false;
      break;
    }
  }
  return { cars: read.filter((car) => !car.isDeleted), complete };
}

export const counts = query({
  args: { orgId: v.id("organizations"), refreshKey: v.optional(v.number()) },
  returns: v.object({
    inStock: v.number(),
    /** Status RESERVED, on order or not, like the list's filter. */
    reserved: v.number(),
    longInStock: v.number(),
    longInStockDays: v.number(),
    /** Cars in stock or on order with at least one waiting request. */
    waitingCars: v.number(),
    /** Approvers only: requests to add a car, which have no car yet. */
    newCarRequests: v.optional(v.number()),
    /** False: the three stock counts are "at least". */
    complete: v.boolean(),
    /** False: `waitingCars` and `newCarRequests` are "at least". */
    waitingComplete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);
    const stockOf = daysInStockReader(await getOrgTimeZone(ctx, args.orgId));
    const stock = await readStock(ctx, args.orgId);
    const pending = await pendingRequests(ctx, args.orgId);
    const waiting = new Set([...pending.statuses, ...pending.edits].map((request) => request.vehicleId));
    const inStock = stock.cars.filter(isInStock);
    return {
      inStock: inStock.length,
      reserved: stock.cars.filter((car) => car.status === "RESERVED").length,
      longInStock: inStock.filter((car) => (stockOf(car)?.days ?? 0) >= AGED_STOCK_DAYS).length,
      longInStockDays: AGED_STOCK_DAYS,
      waitingCars: stock.cars.filter((car) => waiting.has(car._id)).length,
      ...(isApprover(role)
        ? { newCarRequests: pending.edits.filter((edit) => edit.type === "CREATE").length }
        : {}),
      complete: stock.complete,
      waitingComplete: stock.complete && pending.complete,
    };
  },
});
