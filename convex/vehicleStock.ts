/**
 * SCRUM-1207 row 1.6: stock facts for the Cars page. Read only, and separate from `vehicles.list`
 * so today's answers do not change. No cost, profit or commission leaves this module.
 * "Held by a deal" is not repeated here: `vehicleAvailability.pickerAvailability` answers it.
 * Invariant and role table: docs/adr/2026-12-23-vehicle-stock-facts.md.
 */
import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { vehicleCreatedAt } from "./aggregates";
import { AGED_STOCK_DAYS } from "./dashboardShowroom";
import { calendarDateInTimeZone, getOrgTimeZone } from "./utils/orgBusinessDay";
import { isSystemOwnerRole, PERMISSIONS } from "./utils/permissions";
import { createOrgUserReader, requireTenantAuth, type TenantAuthContext } from "./utils/tenancy";

/** The largest page the vehicles screen loads at once. */
export const ROW_IDS_CAP = 100;
/** Cars read for the counts, soft-deleted ones included. */
export const STOCK_VEHICLES_CAP = 2000;
/** Waiting requests read from each request table, oldest first. */
export const PENDING_REQUESTS_CAP = 200;

const DAY_MS = 24 * 60 * 60 * 1000;
/** Every status a car in stock can have; SOLD and ARCHIVED only grow and are never read. */
const STOCK_STATUSES = ["AVAILABLE", "RESERVED", "IN_INSPECTION", "IN_REPAIR", "SOURCING"] as const;

/** A sourced car that has not arrived is on order, whatever hold it carries. */
function isInStock(car: Doc<"vehicles">) {
  if (car.isDeleted || car.status === "SOLD" || car.status === "ARCHIVED") return false;
  return car.arrivedAt !== undefined || (car.status !== "SOURCING" && car.preHoldStatus !== "SOURCING");
}

async function daysInStockReader(ctx: QueryCtx, orgId: Id<"organizations">) {
  const timeZone = await getOrgTimeZone(ctx, orgId);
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

async function pendingRequests(ctx: QueryCtx, orgId: Id<"organizations">) {
  const [statuses, edits] = await Promise.all([
    ctx.db
      .query("vehicleStatusRequests")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "PENDING"))
      .take(PENDING_REQUESTS_CAP + 1),
    ctx.db
      .query("vehicleEdits")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "PENDING"))
      .take(PENDING_REQUESTS_CAP + 1),
  ]);
  return {
    statuses: statuses.slice(0, PENDING_REQUESTS_CAP),
    edits: edits.slice(0, PENDING_REQUESTS_CAP),
    complete: statuses.length <= PENDING_REQUESTS_CAP && edits.length <= PENDING_REQUESTS_CAP,
  };
}

/** The permission `vehicleEdits.listPending` and `vehicleRequests.listPending` require. */
const isApprover = (role: Doc<"roles">) =>
  isSystemOwnerRole(role) || role.permissions.includes(PERMISSIONS.EDIT_VEHICLES);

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
  const readOrgUser = createOrgUserReader(ctx, orgId);
  const approver = isApprover(caller.role);
  const who = async (request: { requestedBy: Id<"users">; createdAt: number }) => {
    const mine = request.requestedBy === caller.user._id;
    if (!approver && !mine) return { mine };
    const user = await readOrgUser(request.requestedBy);
    return { mine, requestedAt: request.createdAt, requestedByName: user?.name ?? null };
  };
  return async (vehicleId: Id<"vehicles">, pending: Awaited<ReturnType<typeof pendingRequests>>) => {
    const statuses = pending.statuses
      .filter((request) => request.vehicleId === vehicleId)
      // `vehicles.list` already shows the requested status to every viewer.
      .map(async (request) => ({
        kind: "STATUS" as const,
        requestedStatus: request.requestedStatus,
        ...(await who(request)),
      }));
    const edits = pending.edits
      .filter((request) => request.vehicleId === vehicleId)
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
        lastPriceChange: v.union(v.object({ at: v.number(), from: v.number(), to: v.number() }), v.null()),
        waiting: v.array(waitingValidator),
      }),
    ),
    waitingComplete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const caller = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_VEHICLES]);
    if (args.vehicleIds.length > ROW_IDS_CAP) throw new ConvexError("Too many vehicles in one request.");
    const stockOf = await daysInStockReader(ctx, args.orgId);
    const pending = await pendingRequests(ctx, args.orgId);
    const waitingOn = waitingReader(ctx, args.orgId, caller);
    const cars = await Promise.all(
      [...new Set(args.vehicleIds)].map(async (vehicleId) => {
        const car = await ctx.db.get(vehicleId);
        // The same cars `vehicles.list` shows: this organisation's, not deleted.
        if (!car || car.orgId !== args.orgId || car.isDeleted) return null;
        const change = await ctx.db
          .query("vehiclePriceHistory")
          .withIndex("by_org_vehicle", (q) => q.eq("orgId", args.orgId).eq("vehicleId", vehicleId))
          .order("desc")
          .first();
        return {
          vehicleId,
          stock: stockOf(car),
          lastPriceChange: change ? { at: change.changedAt, from: change.oldPrice, to: change.newPrice } : null,
          waiting: await waitingOn(vehicleId, pending),
        };
      }),
    );
    return { cars: cars.filter((car) => car !== null), waitingComplete: pending.complete };
  },
});

/** The stock across all statuses, one bounded read. */
async function readStock(ctx: QueryCtx, orgId: Id<"organizations">) {
  const read: Doc<"vehicles">[] = [];
  let complete = true;
  for (const status of STOCK_STATUSES) {
    const remaining = STOCK_VEHICLES_CAP - read.length;
    const batch = await ctx.db
      .query("vehicles")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status))
      .take(remaining + 1);
    read.push(...batch.slice(0, remaining));
    if (batch.length > remaining) {
      complete = false;
      break;
    }
  }
  return { cars: read.filter(isInStock), complete };
}

export const counts = query({
  args: { orgId: v.id("organizations"), refreshKey: v.optional(v.number()) },
  returns: v.object({
    inStock: v.number(),
    reserved: v.number(),
    longInStock: v.number(),
    longInStockDays: v.number(),
    /** Cars in stock with at least one waiting request. */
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
    const stockOf = await daysInStockReader(ctx, args.orgId);
    const stock = await readStock(ctx, args.orgId);
    const pending = await pendingRequests(ctx, args.orgId);
    const waiting = new Set([...pending.statuses, ...pending.edits].map((request) => request.vehicleId));
    return {
      inStock: stock.cars.length,
      reserved: stock.cars.filter((car) => car.status === "RESERVED").length,
      longInStock: stock.cars.filter((car) => (stockOf(car)?.days ?? 0) >= AGED_STOCK_DAYS).length,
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
