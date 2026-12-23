import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import { advanceLeadStage } from "./utils/leadStageHelpers";

// A lead counts as quiet from `updatedAt` (lib/leads/staleLead.ts), so every
// change that means someone worked the lead has to move it.
const LONG_AGO = 1_000;

async function setup() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const seeded = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Dealer", createdAt: LONG_AGO });
    await ctx.db.insert("subscriptions", {
      orgId, plan: "professional", status: "active", createdAt: LONG_AGO, updatedAt: LONG_AGO,
    });
    const userId = await ctx.db.insert("users", { clerkId: "clock_user", email: "c@test.com", name: "C" });
    const roleId = await ctx.db.insert("roles", {
      orgId, name: "MANAGER", permissions: ["view:leads", "approve:requests"],
    });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Old", lastName: "Lead" });
    const leadId = await ctx.db.insert("leads", {
      orgId, customerId, source: "Instagram DM", stage: "NEW", updatedAt: LONG_AGO,
    });
    const vehicleId = await ctx.db.insert("vehicles", {
      orgId, vin: "CLOCK000000000001", make: "Kia", model: "Sorento", year: 2019, color: "Black",
      fuelType: "Gasoline", transmission: "Automatic", mileage: 10, sellingPrice: 9000, status: "AVAILABLE",
    });
    return { orgId, userId, customerId, leadId, vehicleId };
  });
  return { t, ...seeded, asUser: t.withIdentity({ subject: "clock_user" }) };
}

describe("lead changes move the lead's activity time", () => {
  test("linking a car from the social inbox", async () => {
    const { t, orgId, userId, customerId, leadId, vehicleId, asUser } = await setup();
    await t.run((ctx) =>
      ctx.db.insert("instagramEvents", {
        orgId, customerId, leadId, kind: "dm", externalId: "clock1", text: "hi", senderInstagramId: "s",
      })
    );

    await asUser.mutation(api.socialInbox.setConversationVehicle, { orgId, customerId, vehicleId });

    const lead = await t.run((ctx) => ctx.db.get(leadId));
    expect(lead?.vehicleId).toBe(vehicleId);
    expect(lead?.updatedAt).toBeGreaterThan(LONG_AGO);
    expect(lead?.updatedBy).toBe(userId);
  });

  test("an automatic stage change", async () => {
    const { t, userId, leadId } = await setup();
    await t.run((ctx) => ctx.db.patch(leadId, { updatedBy: userId }));

    await t.run((ctx) => advanceLeadStage(ctx, { leadId, targetStage: "TEST_DRIVE", trigger: "Test drive logged" }));

    const lead = await t.run((ctx) => ctx.db.get(leadId));
    expect(lead?.stage).toBe("TEST_DRIVE");
    expect(lead?.updatedAt).toBeGreaterThan(LONG_AGO);
    // Nobody made this change, so the last person to edit is not shown beside its time.
    expect(lead?.updatedBy).toBeUndefined();
  });

  test("a stage that does not move leaves the time alone", async () => {
    const { t, leadId } = await setup();

    await t.run((ctx) => advanceLeadStage(ctx, { leadId, targetStage: "NEW" }));

    expect((await t.run((ctx) => ctx.db.get(leadId)))?.updatedAt).toBe(LONG_AGO);
  });
});
