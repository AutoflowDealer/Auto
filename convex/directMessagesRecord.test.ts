// SCRUM-1207: a team message can point at a car, a customer or a deal; each reader sees only what they may.
import { describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

async function setup(alice = ["view:vehicles", "view:customers", "view:sales"], bob = ["view:vehicles"]) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Org", createdAt: 1 });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
    const member = async (clerkId: string, permissions: string[]) => {
      const userId = await ctx.db.insert("users", { clerkId, email: `${clerkId}@test.com` });
      const roleId = await ctx.db.insert("roles", { orgId, name: clerkId, permissions });
      const membershipId = await ctx.db.insert("memberships", { orgId, userId, roleId });
      return { userId, membershipId };
    };
    const a = await member("alice", alice);
    const b = await member("bob", bob);
    const car = (org: typeof orgId) =>
      ctx.db.insert("vehicles", {
        orgId: org, vin: "V1", make: "Kia", model: "Rio", year: 2020, color: "w", mileage: 1,
        sellingPrice: 1, fuelType: "Gasoline", transmission: "Automatic", status: "AVAILABLE",
      });
    const vehicleId = await car(orgId);
    const foreignVehicleId = await car(otherOrgId);
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Sami", lastName: "Odeh", createdAt: 1 });
    const saleId = await ctx.db.insert("sales", {
      orgId, vehicleId, customerId, salespersonId: a.userId, salePrice: 1, saleDate: 1, status: "PENDING", dealNumber: 101,
    } as never);
    return { orgId, alice: a, bob: b, vehicleId, foreignVehicleId, customerId, saleId };
  });
  const asAlice = t.withIdentity({ subject: "alice" });
  const asBob = t.withIdentity({ subject: "bob" });
  const conversationId = await asAlice.mutation(api.directMessages.getOrCreateDm, {
    orgId: ids.orgId,
    otherUserId: ids.bob.userId,
  });
  const messages = async (as: typeof asAlice) =>
    (await as.query(api.directMessages.listMessages, { conversationId, paginationOpts: { numItems: 20, cursor: null } })).page;
  return { t, asAlice, asBob, conversationId, messages, ...ids };
}

describe("a record attached to a team message", () => {
  test("is named for a reader who may see it", async () => {
    const s = await setup();
    const send = (record: { kind: "vehicle" | "customer" | "sale"; id: string }) =>
      s.asAlice.mutation(api.directMessages.sendMessage, { conversationId: s.conversationId, body: "see", record: record as never });
    await send({ kind: "vehicle", id: s.vehicleId });
    await send({ kind: "customer", id: s.customerId });
    await send({ kind: "sale", id: s.saleId });
    expect((await s.messages(s.asAlice)).map((m) => m.record)).toEqual([
      { kind: "sale", id: s.saleId, dealNumber: 101 },
      { kind: "customer", id: s.customerId, label: "Sami Odeh" },
      { kind: "vehicle", id: s.vehicleId, label: "2020 Kia Rio" },
    ]);
  });

  test("is left off entirely for a reader without the permission, who still gets the text", async () => {
    const s = await setup();
    await s.asAlice.mutation(api.directMessages.sendMessage, {
      conversationId: s.conversationId, body: "see", record: { kind: "customer", id: s.customerId },
    });
    const [message] = await s.messages(s.asBob);
    expect(message.body).toBe("see");
    expect(message).not.toHaveProperty("record");
    expect(JSON.stringify(message)).not.toContain(s.customerId);
  });

  test("is left off once the record is removed", async () => {
    const s = await setup();
    await s.asAlice.mutation(api.directMessages.sendMessage, {
      conversationId: s.conversationId, body: "see", record: { kind: "vehicle", id: s.vehicleId },
    });
    await s.t.run((ctx) => ctx.db.patch(s.vehicleId, { isDeleted: true }));
    expect((await s.messages(s.asAlice))[0]).not.toHaveProperty("record");
  });

  // The financial reset keeps messages and deletes cars and deals (ACCEPTED_SURVIVING_POINTERS).
  test.each(["vehicle", "sale", "application"] as const)("is left off once the %s row is gone, and the text stays", async (kind) => {
    const s = await setup();
    const id = await s.t.run(async (ctx) => {
      if (kind === "vehicle") return s.vehicleId;
      if (kind === "sale") return s.saleId;
      const base = { orgId: s.orgId, customerId: s.customerId, vehicleId: s.vehicleId };
      const quoteId = await ctx.db.insert("quotes", {
        ...base, vehiclePrice: 1, downPayment: 0, termMonths: 0, status: "ACCEPTED", createdBy: s.alice.userId, createdAt: 1,
      });
      return await ctx.db.insert("financeApplications", {
        ...base, quoteId, salespersonId: s.alice.userId, status: "CLOSED", createdAt: 1, updatedAt: 1,
      });
    });
    await s.asAlice.mutation(api.directMessages.sendMessage, {
      conversationId: s.conversationId, body: "see", record: { kind, id: id as never },
    });
    expect((await s.messages(s.asAlice))[0].record).toMatchObject({ kind, id });
    await s.t.run((ctx) => ctx.db.delete(id));
    const [message] = await s.messages(s.asAlice);
    expect(message.body).toBe("see");
    expect(message).not.toHaveProperty("record");
  });

  // Only a current member opens a conversation (ADR 2026-12-23-scrum1238-conversation-membership).
  test("is not read at all by someone who has since left the organization", async () => {
    const s = await setup();
    await s.asAlice.mutation(api.directMessages.sendMessage, {
      conversationId: s.conversationId, body: "see", record: { kind: "vehicle", id: s.vehicleId },
    });
    await s.t.run((ctx) => ctx.db.delete(s.bob.membershipId));
    await expect(s.messages(s.asBob)).rejects.toThrow(/not a member of this organization/);
  });

  test.each([
    ["without the permission", (s: Awaited<ReturnType<typeof setup>>) => ({ as: s.asBob, record: { kind: "customer" as const, id: s.customerId } })],
    ["from another organization", (s: Awaited<ReturnType<typeof setup>>) => ({ as: s.asAlice, record: { kind: "vehicle" as const, id: s.foreignVehicleId } })],
  ])("cannot be attached %s, and nothing is sent", async (_name, attempt) => {
    const s = await setup();
    const { as, record } = attempt(s);
    await expect(
      as.mutation(api.directMessages.sendMessage, { conversationId: s.conversationId, body: "see", record })
    ).rejects.toThrow();
    expect(await s.messages(s.asAlice)).toHaveLength(0);
  });

  test("an old message and a plain one carry no record", async () => {
    const s = await setup();
    await s.asAlice.mutation(api.directMessages.sendMessage, { conversationId: s.conversationId, body: "hi" });
    expect((await s.messages(s.asBob))[0]).not.toHaveProperty("record");
  });
});
