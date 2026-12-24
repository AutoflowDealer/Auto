/**
 * Links that reach another organization's row.
 *
 * SCRUM-776: a supplier receipt may only name an account of the caller's own organization.
 * SCRUM-206: the reservation expiry notification names no vehicle or customer of another organization.
 */
import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test, vi } from "vitest";
import { ConvexError } from "convex/values";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";

vi.mock("./rateLimit", () => ({
  rateLimiter: {
    limit: vi.fn().mockResolvedValue({ ok: true }),
    check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
  },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULE_GLOB = import.meta.glob("./**/*.*s");
const PERMS = ["view:finance", "manage:finance", "manage:users", "view:users"];

async function seed() {
  const t = convexTestWithComponents(schema, MODULE_GLOB);
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Own dealership", createdAt: Date.now() });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Other dealership", createdAt: Date.now() });
    await ctx.db.insert("subscriptions", {
      orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now(),
    });
    const userId = await ctx.db.insert("users", { clerkId: "links_u", email: "links@e.com", name: "Links User" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "Owner", permissions: PERMS });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    return { orgId, otherOrgId, userId };
  });
  const asUser = t.withIdentity({ subject: "links_u", clerkId: "links_u" });
  return { t, asUser, ...ids };
}

async function insertVehicle(
  s: Awaited<ReturnType<typeof seed>>, orgId: Id<"organizations">, make: string, model: string
) {
  return await s.t.run((ctx) => ctx.db.insert("vehicles", {
    orgId, vin: `VIN${make}`, make, model, year: 2020, mileage: 10, color: "White", fuelType: "Gas",
    transmission: "Auto", sellingPrice: 20_000, status: "AVAILABLE", sourceType: "STOCK",
  }));
}

/** An open supplier claim of the caller's organization, with that organization's chart of accounts. */
async function seedClaim() {
  const s = await seed();
  await s.asUser.mutation(api.chartOfAccounts.initialize, { orgId: s.orgId });
  const vehicleId = await insertVehicle(s, s.orgId, "Toyota", "Camry");
  const receivableId = await s.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Own", lastName: "Buyer" });
    const supplierId = await ctx.db.insert("suppliers", {
      orgId: s.orgId, displayName: "Synthetic supplier", displayNameKey: "synthetic supplier", status: "ACTIVE",
      version: 1, origin: "MANUAL", createdBy: s.userId, createdAt: Date.now(), updatedBy: s.userId,
      updatedAt: Date.now(),
    });
    const saleId = await ctx.db.insert("sales", {
      orgId: s.orgId, vehicleId, customerId, salespersonId: s.userId, salePrice: 12_500, saleDate: Date.now(),
      status: "COMPLETED",
    });
    return await ctx.db.insert("vehicleSupplierReceivables", {
      orgId: s.orgId, vehicleId, saleId, supplierId, sourcedFromName: "Synthetic supplier", amountDue: 3_000,
      currency: "JOD", status: "OPEN", createdBy: s.userId, createdAt: Date.now(), updatedAt: Date.now(),
    });
  });
  const account = await s.t.run(async (ctx) => (await ctx.db.query("chartOfAccounts").collect())[0]!);
  const recordReceipt = (receiptAccountId: Id<"chartOfAccounts">) =>
    s.asUser.mutation(api.supplierReceivables.recordReceipt, {
      idempotencyKey: crypto.randomUUID(), orgId: s.orgId, receivableId, amount: 100, receiptMethod: "CASH",
      receiptAccountId,
    });
  return { ...s, receivableId, account, recordReceipt };
}

describe("supplier receipt account", () => {
  test("a receipt naming another organization's account is refused and nothing is stored", async () => {
    const s = await seedClaim();
    const { _id, _creationTime, ...copy } = s.account;
    const foreignAccountId = await s.t.run((ctx) =>
      ctx.db.insert("chartOfAccounts", { ...copy, orgId: s.otherOrgId })
    );
    const missingAccountId = await s.t.run(async (ctx) => {
      const id = await ctx.db.insert("chartOfAccounts", copy);
      await ctx.db.delete(id);
      return id;
    });
    const snapshot = () => s.t.run(async (ctx) => ({
      claim: await ctx.db.get(s.receivableId),
      journals: await ctx.db.query("journalEntries").collect(),
      audit: await ctx.db.query("financialAuditLog").collect(),
    }));
    const before = await snapshot();

    // The whole client-visible payload, not a substring: any difference would reveal that the account exists.
    const refusalOf = (receiptAccountId: Id<"chartOfAccounts">) =>
      s.recordReceipt(receiptAccountId).then(
        () => expect.fail("the receipt was recorded"),
        (error: unknown) => {
          expect(error).toBeInstanceOf(ConvexError);
          return (error as ConvexError<string>).data;
        }
      );
    const foreignRefusal = await refusalOf(foreignAccountId);
    const missingRefusal = await refusalOf(missingAccountId);

    expect(foreignRefusal).toStrictEqual(missingRefusal);
    expect(foreignRefusal).toBe("Receipt account not found.");
    expect(await snapshot()).toEqual(before);
  });

  test("a receipt naming the organization's own account is recorded with it", async () => {
    const s = await seedClaim();

    await s.recordReceipt(s.account._id);

    const row = await s.t.run((ctx) => ctx.db.get(s.receivableId));
    expect(row?.amountReceived).toBe(100);
    expect(row?.receiptAccountId).toBe(s.account._id);
    expect(await s.t.run((ctx) => ctx.db.query("financialAuditLog").collect())).toHaveLength(1);
  });
});

describe("reservation expiry notification", () => {
  test("expireReservations never names another organization's vehicle or customer in the notification", async () => {
    const s = await seed();
    const vehicleId = await insertVehicle(s, s.otherOrgId, "Foreignmake", "Foreignmodel");
    const reservationId = await s.t.run(async (ctx) => {
      const customerId = await ctx.db.insert("customers", {
        orgId: s.otherOrgId, firstName: "Foreignfirst", lastName: "Foreignlast",
      });
      const reservationId = await ctx.db.insert("vehicleReservations", {
        orgId: s.orgId, vehicleId, customerId, depositAmount: 250, depositAmountMinor: 250_000,
        depositCurrency: "JOD", depositMethod: "CASH", expiresAt: Date.now() - 1_000, status: "ACTIVE",
        reservedBy: s.userId, reservedAt: Date.now() - 10_000,
      });
      const depositId = await ctx.db.insert("deposits", {
        orgId: s.orgId, vehicleId, customerId, reservationId, amount: 250, amountMinor: 250_000, currency: "JOD",
        method: "CASH", status: "HELD", holdActive: true, createdBy: s.userId, createdAt: Date.now() - 10_000,
      });
      await ctx.db.patch(reservationId, { depositId });
      return reservationId;
    });

    await s.t.mutation(internal.vehicles.expireReservations, {});

    await s.t.run(async (ctx) => {
      expect((await ctx.db.get(reservationId))?.status).toBe("EXPIRED");
      const notifications = await ctx.db
        .query("notifications")
        .withIndex("by_org_user", (q) => q.eq("orgId", s.orgId).eq("userId", s.userId))
        .collect();
      const expiryNotification = notifications.find((n) => n.type === "deposit.expired");
      expect(expiryNotification?.data).toMatchObject({ vehicleLabel: "Vehicle", customerLabel: "Customer" });
      expect(expiryNotification?.link).toBe(`/${s.orgId}/vehicles`);
      const stored = JSON.stringify(expiryNotification);
      for (const foreign of ["Foreignmake", "Foreignmodel", "Foreignfirst", "Foreignlast", vehicleId]) {
        expect(stored).not.toContain(foreign);
      }
    });
  });
});
