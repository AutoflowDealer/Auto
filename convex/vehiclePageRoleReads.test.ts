/**
 * Pins which reads behind the vehicles page each DEFAULT role is refused. The screen
 * tests mock the server from the same table (`test-utils/vehiclePageReadRules.ts`).
 */
import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { readRefusal, VEHICLE_PAGE_READ_RULES } from "../test-utils/vehiclePageReadRules";
import { api } from "./_generated/api";
import schema from "./schema";
import { DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";

const ROLE_NAMES = DEFAULT_ROLE_TEMPLATES.map((template) => template.name);

function permissionsOf(name: string): string[] {
  const template = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === name);
  if (!template) throw new Error(`No default role ${name}`);
  return [...template.permissions];
}

async function setup(permissions: string[], plan: "professional" | "free", isOwner: boolean) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const orgId = await t.run((ctx) => ctx.db.insert("organizations", { name: "Dealer", createdAt: 0 }));
  await t.run((ctx) =>
    ctx.db.insert("subscriptions", { orgId, plan, status: "active", createdAt: 0, updatedAt: 0 }),
  );
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: "user_reads", email: "r@test.com", name: "Reader" }),
  );
  const roleId = await t.run((ctx) =>
    ctx.db.insert("roles", { orgId, name: "ROLE", permissions, isSystemOwnerRole: isOwner }),
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  const vehicleId = await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId, vin: "1HGCM82633A000099", make: "Honda", model: "Accord", year: 2021, mileage: 1,
      color: "Black", fuelType: "Gasoline", transmission: "Automatic", sellingPrice: 100, status: "AVAILABLE",
    }),
  );
  const asUser = t.withIdentity({ subject: "user_reads" });
  const customerId = await t.run((ctx) =>
    ctx.db.insert("customers", { orgId, firstName: "Dana", lastName: "K" }),
  );
  const testDriveId = await t.run((ctx) =>
    ctx.db.insert("test_drives", { orgId, vehicleId, customerId, salespersonId: userId, startTime: 0 }),
  );
  const paginationOpts = { numItems: 1, cursor: null };
  const reads: Record<string, () => Promise<unknown>> = {
    "subscriptions:getMySubscription": () => asUser.query(api.subscriptions.getMySubscription, { orgId }),
    "customers:list": () => asUser.query(api.customers.list, { orgId, paginationOpts }),
    "memberships:list": () => asUser.query(api.memberships.list, { orgId, paginationOpts }),
    // Return the seeded drive before issuing the next one for this car and person.
    "test_drives:complete": () => asUser.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: 1 }),
    "test_drives:create": () =>
      asUser.mutation(api.test_drives.create, { orgId, vehicleId, customerId, salespersonId: userId, startTime: 2 }),
    "socialIntegrations:getConnectionStatus": () => asUser.query(api.socialIntegrations.getConnectionStatus, { orgId }),
    "facebookIntegrations:getConnectionStatus": () => asUser.query(api.facebookIntegrations.getConnectionStatus, { orgId }),
    "socialPostingData:listForVehicle": () => asUser.query(api.socialPostingData.listForVehicle, { orgId, vehicleId }),
    "vehicles:listAcquisitionBankOptions:CREATE": () => asUser.query(api.vehicles.listAcquisitionBankOptions, { orgId, purpose: "CREATE" }),
    "vehicles:listAcquisitionBankOptions:EDIT": () => asUser.query(api.vehicles.listAcquisitionBankOptions, { orgId, purpose: "EDIT" }),
  };
  return reads;
}

async function expectServerToMatchRules(permissions: string[], plan: "professional" | "free", isOwner: boolean) {
  const reads = await setup(permissions, plan, isOwner);
  // Every call is in the table and every table row is called.
  expect(Object.keys(reads).sort()).toEqual(Object.keys(VEHICLE_PAGE_READ_RULES).sort());
  for (const [key, read] of Object.entries(reads)) {
    const refusal = readRefusal(key, permissions, plan === "professional");
    if (refusal === null) await expect(read(), key).resolves.toBeDefined();
    else await expect(read(), key).rejects.toThrow(refusal);
  }
}

describe("vehicles page reads, by default role", () => {
  test.each(ROLE_NAMES)("%s is refused exactly what the table says", async (name) => {
    await expectServerToMatchRules(permissionsOf(name), "professional", name === "OWNER");
  });

  test.each([
    ["view:vehicles"],
    ["view:vehicles", "create:sales"],
    ["view:vehicles", "edit:sales"],
    ["view:vehicles", "manage:test_drives"],
    ["view:vehicles", "view:customers"],
    ["view:vehicles", "view:users"],
  ])("a custom role with %s %s is refused exactly what the table says", async (...permissions) => {
    await expectServerToMatchRules(permissions.filter(Boolean), "professional", false);
  });

  test("a plan without Social Inbox refuses the marketing reads even for the owner", async () => {
    await expectServerToMatchRules(permissionsOf("OWNER"), "free", true);
  });
});
