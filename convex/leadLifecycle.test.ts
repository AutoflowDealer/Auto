import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test, vi } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MANAGER = ["view:leads", "edit:leads", "delete:leads"];
const SALES = ["view:leads", "edit:leads"];

async function setup(permissions: string[] = MANAGER, lead: Partial<Doc<"leads">> = {}) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const seeded = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Dealer", createdAt: 1 });
    const userId = await ctx.db.insert("users", { clerkId: "life_user", email: "a@test.com", name: "A" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "R", permissions });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Lost", lastName: "Buyer" });
    const leadId = await ctx.db.insert("leads", {
      orgId, customerId, source: "Walk-in", stage: "NEGOTIATION", updatedAt: 1, ...lead,
    });
    return { orgId, userId, customerId, leadId };
  });
  const asUser = t.withIdentity({ subject: "life_user" });
  const read = () => t.run((ctx) => ctx.db.get(seeded.leadId));
  return { t, ...seeded, asUser, read };
}

const car = (orgId: Id<"organizations">) => ({
  orgId, vin: "LIFE0000000000001", make: "Kia", model: "Rio", year: 2019, color: "Black",
  fuelType: "Gasoline", transmission: "Automatic", mileage: 10, sellingPrice: 9000, status: "SOLD" as const,
});

const LOST = {stage: "LOST" as const, lostReason: "PRICE_TOO_HIGH" as const, lostAt: 5 };
const removed = { isDeleted: true, deletedAt: 5, deletedBy: "someone" };

describe("leadLifecycle.markLost", () => {
  test("records the reason, the time and the history", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(SALES);

    await asUser.mutation(api.leadLifecycle.markLost, { orgId, leadId, reason: "BOUGHT_ELSEWHERE" });

    const lead = await read();
    expect(lead).toMatchObject({ stage: "LOST", lostReason: "BOUGHT_ELSEWHERE" });
    expect(lead?.lostAt).toBeGreaterThan(1);
    expect(lead?.updatedAt).toBe(lead?.lostAt);
    const trail = await t.run((ctx) => ctx.db.query("leadActivities").collect());
    expect(trail).toEqual([
      expect.objectContaining({ action: "STAGE_CHANGED", fromValue: "NEGOTIATION", toValue: "LOST", note: "BOUGHT_ELSEWHERE" }),
    ]);
  });

  test("the same reason on an already lost lead changes nothing", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(SALES, LOST);
    const before = await read();

    await asUser.mutation(api.leadLifecycle.markLost, { orgId, leadId, reason: "PRICE_TOO_HIGH" });

    expect(await read()).toEqual(before);
    const written = await t.run(async (ctx) => [
      ...(await ctx.db.query("leadActivities").collect()),
      ...(await ctx.db.query("notifications").collect()),
    ]);
    expect(written).toEqual([]);
  });

  test("another reason is recorded as a change of the reason and keeps the time of the loss", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(SALES, LOST);

    await asUser.mutation(api.leadLifecycle.markLost, { orgId, leadId, reason: "CHANGED_MIND" });

    expect(await read()).toMatchObject({ lostReason: "CHANGED_MIND", lostAt: 5 });
    expect(await t.run((ctx) => ctx.db.query("leadActivities").collect())).toEqual([
      expect.objectContaining({
        action: "UPDATED", field: "lostReason", fromValue: "PRICE_TOO_HIGH", toValue: "CHANGED_MIND",
      }),
    ]);
  });

  test("refuses a bought lead, a removed lead, a role that cannot edit and another organisation", async () => {
    for (const [permissions, row] of [
      [SALES, { stage: "WON" as const }],
      [SALES, removed],
      [["view:leads"], {}],
    ] as const) {
      const { orgId, leadId, asUser } = await setup([...permissions], row);
      await expect(
        asUser.mutation(api.leadLifecycle.markLost, { orgId, leadId, reason: "CHANGED_MIND" })
      ).rejects.toThrow();
    }

    const { t, leadId, asUser } = await setup(SALES);
    const rival = await t.run((ctx) => ctx.db.insert("organizations", { name: "Rival", createdAt: 1 }));
    await expect(
      asUser.mutation(api.leadLifecycle.markLost, { orgId: rival, leadId, reason: "CHANGED_MIND" })
    ).rejects.toThrow();
  });
});

describe("leads.update keeps the lost fields truthful", () => {
  test("marking lost the old way records the time and no reason", async () => {
    const { orgId, leadId, asUser, read } = await setup(SALES);

    await asUser.mutation(api.leads.update, { orgId, leadId, stage: "LOST" });

    const lead = await read();
    expect(lead?.lostAt).toBeGreaterThan(1);
    expect(lead?.lostReason).toBeUndefined();
  });

  test("moving a lead out of lost clears the reason and the time", async () => {
    const { orgId, leadId, asUser, read } = await setup(SALES, LOST);

    await asUser.mutation(api.leads.update, { orgId, leadId, stage: "CONTACTED" });

    const lead = await read();
    expect(lead?.lostReason).toBeUndefined();
    expect(lead?.lostAt).toBeUndefined();
  });

  test("an edit that leaves the stage alone keeps them", async () => {
    const { orgId, leadId, asUser, read } = await setup(SALES, LOST);

    await asUser.mutation(api.leads.update, { orgId, leadId, stage: "LOST", notes: "called" });

    expect(await read()).toMatchObject({ lostReason: "PRICE_TOO_HIGH", lostAt: 5 });
  });
});

describe("leadLifecycle.bringBack", () => {
  test("a lost lead returns as contacted, with the chosen salesperson", async () => {
    const { t, orgId, userId, leadId, asUser, read } = await setup(SALES, LOST);

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId, assignedUserId: userId });

    const lead = await read();
    expect(lead).toMatchObject({ stage: "CONTACTED", assignedUserId: userId });
    expect(lead?.lostReason).toBeUndefined();
    expect(lead?.lostAt).toBeUndefined();
    expect(lead?.updatedAt).toBeGreaterThan(1);
    const actions = (await t.run((ctx) => ctx.db.query("leadActivities").collect())).map((row) => row.action);
    expect(actions).toEqual(["RESTORED", "STAGE_CHANGED", "ASSIGNED"]);
  });

  test("an old lost row without the new fields returns too", async () => {
    const { orgId, leadId, asUser, read } = await setup(SALES, { stage: "LOST" });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId });

    expect((await read())?.stage).toBe("CONTACTED");
  });

  test("a removed lead returns at its own stage, only for a role that may remove", async () => {
    const sales = await setup(SALES, removed);
    await expect(
      sales.asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId: sales.orgId, leadId: sales.leadId })
    ).rejects.toThrow();

    const { orgId, leadId, asUser, read } = await setup(MANAGER, removed);
    await asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId });
    const lead = await read();
    expect(lead?.isDeleted).toBeUndefined();
    expect(lead?.deletedAt).toBeUndefined();
    expect(lead?.stage).toBe("NEGOTIATION");
  });

  test("refuses a lead that is already on the list", async () => {
    const { orgId, leadId, asUser } = await setup();

    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId })).rejects.toThrow("already on the list");
    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId })).rejects.toThrow("not lost");
  });

  test("pressing restore twice does not reopen a lost lead", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(MANAGER, { ...LOST, ...removed });
    await asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId });
    const restored = await read();

    await expect(
      asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId })
    ).rejects.toThrow("already on the list");

    expect(await read()).toEqual(restored);
    expect(await t.run((ctx) => ctx.db.query("leadActivities").collect())).toHaveLength(1);
  });

  test("reopen does not restore a removed lead", async () => {
    const { orgId, leadId, asUser, read } = await setup(MANAGER, { ...LOST, ...removed });

    await expect(
      asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId })
    ).rejects.toThrow("removed");
    expect((await read())?.isDeleted).toBe(true);
  });

  test("a closed lead loses another organisation's salesperson and car, without naming them", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(MANAGER, { stage: "WON", ...removed });
    await t.run(async (ctx) => {
      const rival = await ctx.db.insert("organizations", { name: "Rival", createdAt: 1 });
      const theirs = await ctx.db.insert("users", { clerkId: "t", email: "t@test.com", name: "Theirs" });
      const roleId = await ctx.db.insert("roles", { orgId: rival, name: "R", permissions: [] });
      await ctx.db.insert("memberships", { orgId: rival, userId: theirs, roleId });
      const vehicleId = await ctx.db.insert("vehicles", car(rival));
      await ctx.db.patch(leadId, { assignedUserId: theirs, vehicleId });
    });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId });

    const lead = await read();
    expect(lead?.assignedUserId).toBeUndefined();
    expect(lead?.vehicleId).toBeUndefined();
    const trail = await t.run((ctx) => ctx.db.query("leadActivities").collect());
    expect(trail.map((row) => row.fromValue).filter(Boolean)).toEqual(["Unknown user", "Unknown vehicle"]);
  });

  test("a closed lead cannot come back with another salesperson", async () => {
    const { orgId, userId, leadId, asUser, read } = await setup(MANAGER, { stage: "WON", ...removed });

    await expect(
      asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId, assignedUserId: userId })
    ).rejects.toThrow("closed");
    expect((await read())?.isDeleted).toBe(true);
  });

  test("refuses a lost lead whose sale is recorded, unless the sale was cancelled", async () => {
    const { t, orgId, userId, customerId, leadId, asUser, read } = await setup(SALES, LOST);
    const saleId = await t.run(async (ctx) => {
      const vehicleId = await ctx.db.insert("vehicles", {
        orgId, vin: "LIFE0000000000001", make: "Kia", model: "Rio", year: 2019, color: "Black",
        fuelType: "Gasoline", transmission: "Automatic", mileage: 10, sellingPrice: 9000, status: "SOLD",
      });
      return ctx.db.insert("sales", {
        orgId, vehicleId, customerId, leadId, salespersonId: userId, salePrice: 9000, saleDate: 5, status: "COMPLETED",
      });
    });

    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId })).rejects.toThrow("sale");

    await t.run((ctx) => ctx.db.patch(saleId, { status: "CANCELLED" }));
    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId });
    expect((await read())?.stage).toBe("CONTACTED");
  });

  test("refuses a lost lead whose customer bought the car in a sale without a lead", async () => {
    const { t, orgId, userId, customerId, leadId, asUser, read } = await setup(SALES, LOST);
    const saleId = await t.run(async (ctx) => {
      const vehicleId = await ctx.db.insert("vehicles", car(orgId));
      await ctx.db.patch(leadId, { vehicleId });
      return ctx.db.insert("sales", {
        orgId, vehicleId, customerId, salespersonId: userId, salePrice: 9000, saleDate: 5, status: "COMPLETED",
      });
    });

    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId })).rejects.toThrow("sale");

    await t.run((ctx) => ctx.db.patch(saleId, { status: "CANCELLED" }));
    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId });
    expect((await read())?.stage).toBe("CONTACTED");
  });

  test("does not count another organisation's sale", async () => {
    const { t, userId, customerId, orgId, leadId, asUser, read } = await setup(SALES, LOST);
    await t.run(async (ctx) => {
      const rival = await ctx.db.insert("organizations", { name: "Rival", createdAt: 1 });
      const vehicleId = await ctx.db.insert("vehicles", car(rival));
      await ctx.db.insert("sales", {
        orgId: rival, vehicleId, customerId, leadId, salespersonId: userId, salePrice: 9000, saleDate: 5, status: "COMPLETED",
      });
    });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId });

    expect((await read())?.stage).toBe("CONTACTED");
  });

  test("clears a salesperson who left and a car that was removed, and records both", async () => {
    const { t, orgId, userId, leadId, asUser, read } = await setup(SALES, LOST);
    await t.run(async (ctx) => {
      const gone = await ctx.db.insert("users", { clerkId: "gone", email: "g@test.com", name: "Gone" });
      const mine = await ctx.db
        .query("memberships")
        .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
        .unique();
      await ctx.db.insert("memberships", {
        orgId, userId: gone, roleId: mine!.roleId, offboardingStatus: "PENDING_EXTERNAL_REMOVAL",
      });
      const vehicleId = await ctx.db.insert("vehicles", { ...car(orgId), isDeleted: true });
      await ctx.db.patch(leadId, { assignedUserId: gone, vehicleId });
    });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId });

    const lead = await read();
    expect(lead?.assignedUserId).toBeUndefined();
    expect(lead?.vehicleId).toBeUndefined();
    expect(await t.run((ctx) => ctx.db.query("leadActivities").collect())).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "UNASSIGNED", field: "assignedUserId", fromValue: "Gone" }),
        expect.objectContaining({ field: "vehicleId", fromValue: "2019 Kia Rio" }),
      ])
    );
  });

  test("a removed lost lead comes back lost, and only reopening it looks for a sale", async () => {
    const { t, orgId, userId, customerId, leadId, asUser, read } = await setup(MANAGER, { ...LOST, ...removed });
    await t.run(async (ctx) => {
      const vehicleId = await ctx.db.insert("vehicles", car(orgId));
      await ctx.db.insert("sales", {
        orgId, vehicleId, customerId, leadId, salespersonId: userId, salePrice: 9000, saleDate: 5, status: "COMPLETED",
      });
    });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId });

    const lead = await read();
    expect(lead).toMatchObject({ stage: "LOST", lostReason: "PRICE_TOO_HIGH", lostAt: 5 });
    expect(lead?.isDeleted).toBeUndefined();
    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId })).rejects.toThrow("sale");
  });

  test("a won lead keeps its salesperson and car when it comes back", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(MANAGER, { stage: "WON", ...removed });
    const kept = await t.run(async (ctx) => {
      const assignedUserId = await ctx.db.insert("users", { clerkId: "gone", email: "g@test.com", name: "Gone" });
      const vehicleId = await ctx.db.insert("vehicles", { ...car(orgId), isDeleted: true });
      await ctx.db.patch(leadId, { assignedUserId, vehicleId });
      return { assignedUserId, vehicleId };
    });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId });

    expect(await read()).toMatchObject({ stage: "WON", ...kept });
  });

  test("the history does not name another organisation's salesperson or car", async () => {
    const { t, orgId, leadId, asUser, read } = await setup(MANAGER, removed);
    await t.run(async (ctx) => {
      const rival = await ctx.db.insert("organizations", { name: "Rival", createdAt: 1 });
      const theirs = await ctx.db.insert("users", { clerkId: "t", email: "t@test.com", name: "Theirs" });
      const roleId = await ctx.db.insert("roles", { orgId: rival, name: "R", permissions: [] });
      await ctx.db.insert("memberships", { orgId: rival, userId: theirs, roleId });
      const vehicleId = await ctx.db.insert("vehicles", car(rival));
      await ctx.db.patch(leadId, { assignedUserId: theirs, vehicleId });
    });

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "restore", orgId, leadId });

    expect((await read())?.vehicleId).toBeUndefined();
    const trail = await t.run((ctx) => ctx.db.query("leadActivities").collect());
    expect(trail.map((row) => row.fromValue).filter(Boolean)).toEqual(["Unknown user", "Unknown vehicle"]);
  });

  test("a deleted account is cleared when kept and refused when chosen", async () => {
    const { t, orgId, userId, leadId, asUser, read } = await setup(SALES, LOST);
    const deleted = await t.run(async (ctx) => {
      const deleted = await ctx.db.insert("users", {
        clerkId: "d", email: "d@test.com", name: "Deleted user", disabled: true,
      });
      const mine = await ctx.db
        .query("memberships")
        .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
        .unique();
      await ctx.db.insert("memberships", { orgId, userId: deleted, roleId: mine!.roleId });
      await ctx.db.patch(leadId, { assignedUserId: deleted });
      return deleted;
    });

    await expect(
      asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId, assignedUserId: deleted })
    ).rejects.toThrow("member");

    await asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId });
    expect((await read())?.assignedUserId).toBeUndefined();
  });

  test("refuses a chosen salesperson who is leaving", async () => {
    const { t, orgId, userId, leadId, asUser } = await setup(SALES, LOST);
    const leaving = await t.run(async (ctx) => {
      const leaving = await ctx.db.insert("users", { clerkId: "leaving", email: "l@test.com", name: "L" });
      const mine = await ctx.db
        .query("memberships")
        .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
        .unique();
      await ctx.db.insert("memberships", {
        orgId, userId: leaving, roleId: mine!.roleId, offboardingStatus: "PENDING_EXTERNAL_REMOVAL",
      });
      return leaving;
    });

    await expect(
      asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId, assignedUserId: leaving })
    ).rejects.toThrow("member");
  });

  test("refuses when the customer was removed", async () => {
    const { t, orgId, customerId, leadId, asUser } = await setup(SALES, LOST);
    await t.run((ctx) => ctx.db.patch(customerId, { isDeleted: true }));

    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId })).rejects.toThrow("customer");
  });

  test("refuses another organisation, a view-only role and a salesperson who is not a member", async () => {
    const viewer = await setup(["view:leads"], LOST);
    await expect(
      viewer.asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId: viewer.orgId, leadId: viewer.leadId })
    ).rejects.toThrow();

    const { t, orgId, leadId, asUser } = await setup(SALES, LOST);
    const { rival, stranger } = await t.run(async (ctx) => ({
      rival: await ctx.db.insert("organizations", { name: "Rival", createdAt: 1 }),
      stranger: await ctx.db.insert("users", { clerkId: "x", email: "x@test.com", name: "X" }),
    }));
    await expect(asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId: rival, leadId })).rejects.toThrow();
    await expect(
      asUser.mutation(api.leadLifecycle.bringBack, { action: "reopen", orgId, leadId, assignedUserId: stranger })
    ).rejects.toThrow("member");
  });
});
