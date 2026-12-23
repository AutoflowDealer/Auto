/**
 * SCRUM-1207 row 1.6, slice 1: the stock facts the redesigned Cars page shows
 * (docs/adr/2026-12-23-vehicle-stock-facts.md).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import schema from "./schema";
import { PENDING_REQUESTS_CAP, ROW_IDS_CAP, STOCK_VEHICLES_CAP } from "./vehicleStock";

// 00:30 on 11 March in Amman (UTC+3), still 10 March in UTC.
const NOW = Date.parse("2026-03-10T21:30:00Z");
const DAY_MS = 24 * 60 * 60 * 1000;

const APPROVER = ["view:vehicles", "edit:vehicles"];
const VIEWER = ["view:vehicles", "edit:vehicles:request"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

async function setup(options: { transactionLimits?: boolean } = {}) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"), options);
  async function org(name: string) {
    return t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name, createdAt: 0 });
      await ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: 0, updatedAt: 0 });
      return orgId;
    });
  }
  async function member(orgId: Id<"organizations">, clerkId: string, name: string, permissions: string[]) {
    const userId = await t.run(async (ctx) => {
      const userId = await ctx.db.insert("users", { clerkId, email: `${clerkId}@test.com`, name });
      const roleId = await ctx.db.insert("roles", { orgId, name: clerkId, permissions, isSystemOwnerRole: false });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return userId;
    });
    return { userId, as: t.withIdentity({ subject: clerkId }) };
  }
  async function car(orgId: Id<"organizations">, extra: Partial<Doc<"vehicles">> = {}) {
    return t.run((ctx) =>
      ctx.db.insert("vehicles", {
        orgId, make: "Kia", model: "Rio", year: 2020, mileage: 1, color: "White", fuelType: "Petrol",
        transmission: "Automatic", sellingPrice: 100, purchasePrice: 77, status: "AVAILABLE", createdAt: NOW, ...extra,
      }),
    );
  }
  const orgId = await org("Dealer");
  const boss = await member(orgId, "boss", "Boss", APPROVER);
  const seller = await member(orgId, "seller", "Seller", VIEWER);
  /** Many AVAILABLE cars in one transaction. */
  async function fill(count: number) {
    await t.run(async (ctx) => {
      for (let i = 0; i < count; i += 1) {
        await ctx.db.insert("vehicles", {
          orgId, make: "Kia", model: "Rio", year: 2020, mileage: 1, color: "White", fuelType: "Petrol",
          transmission: "Automatic", sellingPrice: 100, status: "AVAILABLE", createdAt: NOW,
        });
      }
    });
  }
  return { t, org, member, car, fill, orgId, boss, seller };
}

type World = Awaited<ReturnType<typeof setup>>;

const statusRequest = (
  w: World,
  vehicleId: Id<"vehicles">,
  requestedBy: Id<"users">,
  orgId = w.orgId,
  requestedStatus: "IN_REPAIR" | "IN_INSPECTION" | "RESERVED" = "IN_REPAIR",
) =>
  w.t.run((ctx) =>
    ctx.db.insert("vehicleStatusRequests", {
      orgId, vehicleId, requestedBy, requestedStatus, status: "PENDING", createdAt: NOW - DAY_MS,
    }),
  );

const editRequest = (
  w: World,
  vehicleId: Id<"vehicles"> | undefined,
  requestedBy: Id<"users">,
  status: "PENDING" | "APPROVED" = "PENDING",
) =>
  w.t.run((ctx) =>
    ctx.db.insert("vehicleEdits", {
      orgId: w.orgId, vehicleId, requestedBy, type: vehicleId ? "UPDATE" : "CREATE",
      payload: { sellingPrice: 90, purchasePrice: 55, minimumProfit: 5 }, status, createdAt: NOW - 2 * DAY_MS,
    }),
  );

describe("vehicleStock.rows", () => {
  test("counts days by the dealership's calendar, from arrival when the car has one", async () => {
    const w = await setup();
    const added = await w.car(w.orgId, { createdAt: NOW - 60 * 60 * 1000 }); // 23:30 the day before, in Amman
    const arrived = await w.car(w.orgId, { sourceType: "SOURCED", createdAt: NOW - 30 * DAY_MS, arrivedAt: NOW - 2 * DAY_MS });
    const old = await w.car(w.orgId, { createdAt: undefined });
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [added, arrived, old] });
    expect(cars.map((c) => c.stock)).toEqual([
      { since: NOW - 60 * 60 * 1000, basis: "ADDED", days: 1 },
      { since: NOW - 2 * DAY_MS, basis: "ARRIVED", days: 2 },
      // No `createdAt` on the row: its `_creationTime`, which carries a fraction.
      { since: expect.closeTo(NOW, 0), basis: "ADDED", days: 0 },
    ]);
  });

  test("gives no stock age to a car that is not in stock", async () => {
    const w = await setup();
    const ids = [
      await w.car(w.orgId, { status: "SOLD" }),
      await w.car(w.orgId, { status: "ARCHIVED" }),
      await w.car(w.orgId, { sourceType: "SOURCED", status: "SOURCING" }),
      await w.car(w.orgId, { sourceType: "SOURCED", status: "RESERVED", preHoldStatus: "SOURCING" }),
    ];
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: ids });
    expect(cars.map((c) => c.stock)).toEqual([null, null, null, null]);
  });

  test("gives the newest recorded price change, or null when none was recorded", async () => {
    const w = await setup();
    const changed = await w.car(w.orgId);
    const never = await w.car(w.orgId);
    await w.t.run(async (ctx) => {
      for (const [oldPrice, newPrice, changedAt] of [[120, 110, 1], [110, 100, 2]]) {
        await ctx.db.insert("vehiclePriceHistory", {
          orgId: w.orgId, vehicleId: changed, oldPrice, newPrice, changedAt, changedBy: w.boss.userId,
        });
      }
    });
    const { cars } = await w.seller.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [changed, never] });
    expect(cars.map((c) => c.lastPriceChange)).toEqual([{ at: 2, from: 110, to: 100 }, null]);
  });

  test("tells an approver who asked for what, and never a cost field", async () => {
    const w = await setup();
    const id = await w.car(w.orgId);
    await statusRequest(w, id, w.seller.userId);
    await editRequest(w, id, w.seller.userId);
    await editRequest(w, id, w.seller.userId, "APPROVED");
    const result = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(result.cars[0].waiting).toEqual([
      { kind: "STATUS", mine: false, requestedStatus: "IN_REPAIR", requestedAt: NOW - DAY_MS, requestedByName: "Seller" },
      { kind: "EDIT", mine: false, requestedPrice: 90, requestedAt: NOW - 2 * DAY_MS, requestedByName: "Seller" },
    ]);
    expect(JSON.stringify(result)).not.toMatch(/purchasePrice|minimumProfit/);
  });

  test("tells a non-approver only that something waits, except for their own request", async () => {
    const w = await setup();
    const other = await w.member(w.orgId, "other", "Other", VIEWER);
    const id = await w.car(w.orgId);
    await statusRequest(w, id, other.userId);
    await editRequest(w, id, w.seller.userId);
    const result = await w.seller.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(result.cars[0].waiting).toEqual([
      // The list already shows the requested status to every viewer.
      { kind: "STATUS", mine: false, requestedStatus: "IN_REPAIR" },
      { kind: "EDIT", mine: true, requestedPrice: 90, requestedAt: NOW - 2 * DAY_MS, requestedByName: "Seller" },
    ]);
  });

  test("names no requester who has no membership in this organisation", async () => {
    const w = await setup();
    const outsider = await w.member(await w.org("Elsewhere"), "outsider", "Outsider", APPROVER);
    const id = await w.car(w.orgId);
    await statusRequest(w, id, outsider.userId);
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].waiting[0]).toMatchObject({ requestedByName: null });
  });

  test("names no requester whose membership is being removed", async () => {
    const w = await setup();
    const leaving = await w.member(w.orgId, "leaving", "Leaving", VIEWER);
    await w.t.run(async (ctx) => {
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_org_user", (q) => q.eq("orgId", w.orgId).eq("userId", leaving.userId))
        .unique();
      await ctx.db.patch(membership!._id, { offboardingStatus: "PENDING_EXTERNAL_REMOVAL" });
    });
    const id = await w.car(w.orgId);
    await statusRequest(w, id, leaving.userId);
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].waiting[0]).toMatchObject({ requestedByName: null });
  });

  test("shows a viewer the list's one requested status and their own requests, no more", async () => {
    const w = await setup();
    const first = await w.member(w.orgId, "first", "First", VIEWER);
    const second = await w.member(w.orgId, "second", "Second", VIEWER);
    const id = await w.car(w.orgId);
    await statusRequest(w, id, w.seller.userId, w.orgId, "RESERVED");
    await statusRequest(w, id, first.userId, w.orgId, "IN_REPAIR");
    await statusRequest(w, id, second.userId, w.orgId, "IN_INSPECTION");
    const { cars } = await w.seller.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].waiting).toEqual([
      { kind: "STATUS", mine: true, requestedStatus: "RESERVED", requestedAt: NOW - DAY_MS, requestedByName: "Seller" },
      { kind: "STATUS", mine: false, requestedStatus: "IN_INSPECTION" },
    ]);
    const list = await w.seller.as.query(api.vehicles.list, {
      orgId: w.orgId, paginationOpts: { numItems: 10, cursor: null },
    });
    expect(list.page[0].pendingStatusRequest).toBe("IN_INSPECTION");
  });

  test("says unknown when the price no longer matches the last recorded change", async () => {
    const w = await setup();
    const id = await w.car(w.orgId, { sellingPrice: 80 });
    await w.t.run((ctx) =>
      ctx.db.insert("vehiclePriceHistory", {
        orgId: w.orgId, vehicleId: id, oldPrice: 110, newPrice: 90, changedAt: 1, changedBy: w.boss.userId,
      }),
    );
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].lastPriceChange).toBe("UNKNOWN");
  });

  test("gives an owned car a stock age whatever a sourcing hold left on it", async () => {
    const w = await setup();
    const ids = [
      await w.car(w.orgId, { sourceType: "STOCK", status: "SOURCING" }),
      await w.car(w.orgId, { sourceType: "STOCK", status: "RESERVED", preHoldStatus: "SOURCING" }),
    ];
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: ids });
    expect(cars.map((c) => c.stock?.days)).toEqual([0, 0]);
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toMatchObject({ inStock: 2 });
  });

  test("counts days in the dealership's own time zone across a 23-hour day", async () => {
    const w = await setup();
    vi.setSystemTime(Date.parse("2026-03-09T04:30:00Z")); // 00:30 on 9 March in New York
    await w.t.run((ctx) =>
      ctx.db.insert("orgSettings", {
        orgId: w.orgId, currency: "USD", currencySymbol: "$", enabledPaymentTypes: ["CASH"],
        timezone: "America/New_York",
      }),
    );
    // 23:30 on 7 March there; the clocks moved forward on the 8th.
    const id = await w.car(w.orgId, { createdAt: Date.parse("2026-03-08T04:30:00Z") });
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].stock?.days).toBe(2);
  });

  test("shows the system owner who asked", async () => {
    const w = await setup();
    const owner = await w.member(w.orgId, "owner", "Owner", []);
    await w.t.run(async (ctx) => {
      const membership = await ctx.db
        .query("memberships")
        .withIndex("by_org_user", (q) => q.eq("orgId", w.orgId).eq("userId", owner.userId))
        .unique();
      await ctx.db.patch(membership!.roleId, { isSystemOwnerRole: true });
    });
    const id = await w.car(w.orgId);
    await statusRequest(w, id, w.seller.userId);
    const { cars } = await owner.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].waiting[0]).toMatchObject({ mine: false, requestedByName: "Seller" });
  });

  test("ignores another organisation's request planted on this car", async () => {
    const w = await setup();
    const id = await w.car(w.orgId);
    await statusRequest(w, id, w.seller.userId, await w.org("Elsewhere"));
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].waiting).toEqual([]);
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toMatchObject({ waitingCars: 0 });
  });

  test("hides another person's asked price and name from a viewer", async () => {
    const w = await setup();
    const other = await w.member(w.orgId, "other", "Other", VIEWER);
    const id = await w.car(w.orgId);
    await editRequest(w, id, other.userId);
    const { cars } = await w.seller.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(cars[0].waiting).toEqual([{ kind: "EDIT", mine: false }]);
  });

  test("omits another organisation's car and a deleted car", async () => {
    const w = await setup();
    const foreign = await w.car(await w.org("Elsewhere"));
    const deleted = await w.car(w.orgId, { isDeleted: true });
    const own = await w.car(w.orgId);
    const { cars } = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [foreign, deleted, own] });
    expect(cars.map((c) => c.vehicleId)).toEqual([own]);
  });

  test("answers up to the limit and refuses above it", async () => {
    const w = await setup();
    const ids: Id<"vehicles">[] = [];
    for (let i = 0; i <= ROW_IDS_CAP; i += 1) ids.push(await w.car(w.orgId));
    const atLimit = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: ids.slice(0, ROW_IDS_CAP) });
    expect(atLimit.cars).toHaveLength(ROW_IDS_CAP);
    await expect(w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: ids })).rejects.toThrow(
      "Too many vehicles",
    );
  });
});

describe("vehicleStock.counts", () => {
  test("counts the whole stock and what waits on it", async () => {
    const w = await setup();
    const longAgo = NOW - 60 * DAY_MS;
    const waiting = await w.car(w.orgId, { createdAt: longAgo });
    await w.car(w.orgId, { status: "RESERVED", createdAt: NOW - 59 * DAY_MS });
    await w.car(w.orgId, { status: "IN_REPAIR" });
    await w.car(w.orgId, { status: "IN_INSPECTION" });
    await w.car(w.orgId, { status: "SOLD", createdAt: longAgo });
    const onOrder = await w.car(w.orgId, { sourceType: "SOURCED", status: "SOURCING", createdAt: longAgo });
    // A deposit on a special-order car: reserved on the live list, not yet in stock.
    await w.car(w.orgId, { sourceType: "SOURCED", status: "RESERVED", preHoldStatus: "SOURCING", createdAt: longAgo });
    await w.car(w.orgId, { createdAt: longAgo, isDeleted: true });
    await w.car(await w.org("Elsewhere"), { createdAt: longAgo });
    await statusRequest(w, onOrder, w.seller.userId);
    await statusRequest(w, waiting, w.seller.userId);
    await editRequest(w, waiting, w.seller.userId);
    await editRequest(w, undefined, w.seller.userId);

    const counts = { inStock: 4, reserved: 2, longInStock: 1, longInStockDays: 60, waitingCars: 2, complete: true, waitingComplete: true };
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toEqual({ ...counts, newCarRequests: 1 });
    // Creation requests are only listed to approvers today.
    expect(await w.seller.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toEqual(counts);
  });

  test("answers zeros for an empty dealership", async () => {
    const w = await setup();
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toMatchObject({
      inStock: 0, reserved: 0, longInStock: 0, waitingCars: 0, newCarRequests: 0, complete: true, waitingComplete: true,
    });
  });

  test("says when a cap was reached", async () => {
    const w = await setup();
    await w.fill(STOCK_VEHICLES_CAP);
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toMatchObject({
      inStock: STOCK_VEHICLES_CAP, complete: true, waitingComplete: true,
    });
    const last = await w.car(w.orgId, { status: "RESERVED" });
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toMatchObject({
      inStock: STOCK_VEHICLES_CAP, reserved: 0, complete: false, waitingComplete: false,
    });
    for (let i = 0; i < PENDING_REQUESTS_CAP; i += 1) await statusRequest(w, last, w.seller.userId);
    // The newest one is past the cap when read oldest first; it is the one the live list shows.
    await statusRequest(w, last, w.boss.userId, w.orgId, "IN_INSPECTION");
    const viewer = await w.member(w.orgId, "viewer", "Viewer", VIEWER);
    const capped = await viewer.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [last] });
    expect(capped.waitingComplete).toBe(false);
    expect(capped.cars[0].waiting).toEqual([{ kind: "STATUS", mine: false, requestedStatus: "IN_INSPECTION" }]);
  }, 60_000); // It fills two caps with rows, which takes a coverage run in CI longer than the default limit.

  // Convex allows one function 16 MiB of reads; these rows pass it well under the row caps.
  const LARGE = "n".repeat(900 * 1024);

  test("stops before the read limit on large cars and says which ids it did not reach", async () => {
    const w = await setup({ transactionLimits: true });
    const ids: Id<"vehicles">[] = [];
    for (let i = 0; i < 20; i += 1) ids.push(await w.car(w.orgId, { notes: LARGE }));
    const counts = await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId });
    expect(counts.complete).toBe(false);
    expect(counts.waitingComplete).toBe(false);
    const result = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: ids });
    expect(result.notRead.length).toBeGreaterThan(0);
    expect([...result.cars.map((c) => c.vehicleId), ...result.notRead]).toEqual(ids);
  });

  test("stops before the read limit on large waiting requests", async () => {
    const w = await setup({ transactionLimits: true });
    const id = await w.car(w.orgId);
    for (let i = 0; i < 20; i += 1) {
      await w.t.run((ctx) =>
        ctx.db.insert("vehicleStatusRequests", {
          orgId: w.orgId, vehicleId: id, requestedBy: w.seller.userId, requestedStatus: "IN_REPAIR",
          status: "PENDING", createdAt: NOW, notes: LARGE,
        }),
      );
    }
    expect(await w.boss.as.query(api.vehicleStock.counts, { orgId: w.orgId })).toMatchObject({
      complete: true, waitingComplete: false,
    });
    const result = await w.boss.as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [id] });
    expect(result).toMatchObject({ waitingComplete: false, notRead: [] });
  });
});

describe("vehicleStock permissions", () => {
  test("refuses a role without view:vehicles and a member of another organisation", async () => {
    const w = await setup();
    const clerk = await w.member(w.orgId, "clerk", "Clerk", ["view:sales"]);
    const outsider = await w.member(await w.org("Elsewhere"), "outsider", "Outsider", APPROVER);
    for (const { as } of [clerk, outsider]) {
      await expect(as.query(api.vehicleStock.rows, { orgId: w.orgId, vehicleIds: [] })).rejects.toThrow();
      await expect(as.query(api.vehicleStock.counts, { orgId: w.orgId })).rejects.toThrow();
    }
  });
});
