// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { MASTER_KEY, seedDealership, stubNetwork } from "../test-utils/aiDraftsFixture";
import type { AiTest, Dealership } from "../test-utils/aiDraftsFixture";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import {
  AR_AVAILABLE,
  AR_INVITE,
  EN_AVAILABLE,
  EN_INTRO,
  EN_INVITE,
  answer,
  leadReadingRequestBody as requestBody,
  runJobs,
  seedLeadAgentDealership,
  send,
  sendFacebook,
  shadowJobs,
  shadowReplyRows as rows,
} from "../test-utils/leadAgentFixture";
import type { LeadAgentFixtureOptions } from "../test-utils/leadAgentFixture";
import { api } from "./_generated/api";
import { rateLimiter } from "./rateLimit";
import schema from "./schema";

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_KEY", MASTER_KEY);
  vi.stubEnv("AUTOFLOW_DEPLOYMENT_CLASS", undefined);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T22:30:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function ready(parts: LeadAgentFixtureOptions = {}) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  return seedLeadAgentDealership(t, parts);
}

describe("staff playground", () => {
  async function grantVehicleAccess(t: AiTest, d: Dealership) {
    await t.run(async (ctx) => {
      const role = await ctx.db.query("roles").filter((q) => q.eq(q.field("orgId"), d.orgId)).first();
      if (!role) throw new Error("Missing staff role");
      await ctx.db.patch(role._id, { permissions: [...role.permissions, "view:vehicles"] });
    });
  }

  test("uses the lead agent's reply in both languages without sending or recording a customer reply", async () => {
    const { t, d } = await ready({ shadow: false });
    await grantVehicleAccess(t, d);
    const staff = t.withIdentity({ subject: d.subject });
    const network = stubNetwork(() => answer());
    const scope = { orgId: d.orgId, vehicleId: d.vehicleId };
    expect(await staff.action(api.leadAgent.playCustomerMessage, { ...scope, text: "Is it available?", isFirstReply: true }))
      .toEqual({ ok: true, text: [EN_INTRO, EN_AVAILABLE, EN_INVITE].join("\n"), handover: false });
    expect(await staff.action(api.leadAgent.playCustomerMessage, { ...scope, text: "هل السيارة متوفرة؟", isFirstReply: false }))
      .toEqual({ ok: true, text: [AR_AVAILABLE, AR_INVITE].join("\n"), handover: false });
    expect(network.anthropic).toHaveLength(2);
    expect(network.meta).toHaveLength(0);
    expect(await rows(t)).toHaveLength(0);
    expect(await shadowJobs(t)).toHaveLength(0);
  });

  test("refuses another dealership's vehicle and an unauthenticated tester before egress", async () => {
    const { t, d } = await ready();
    await grantVehicleAccess(t, d);
    const other = await seedDealership(t, { subject: "other-dealership" });
    const network = stubNetwork(() => answer());
    const turn = { orgId: d.orgId, text: "Hi", isFirstReply: true };
    expect(await t.action(api.leadAgent.playCustomerMessage, turn)).toMatchObject({ ok: false });
    expect(await t.withIdentity({ subject: d.subject }).action(api.leadAgent.playCustomerMessage, {
      ...turn, vehicleId: other.vehicleId,
    })).toMatchObject({ ok: false });
    expect(network.anthropic).toHaveLength(0);
    expect(network.meta).toHaveLength(0);
  });

  test("staff who cannot view inventory can test a general message but cannot inspect a vehicle", async () => {
    const { t, d } = await ready();
    const staff = t.withIdentity({ subject: d.subject });
    const network = stubNetwork(() => answer({ intents: ["location"] }));
    const turn = { orgId: d.orgId, text: "Where are you?", isFirstReply: true };
    expect(await staff.query(api.leadAgent.playgroundCars, { orgId: d.orgId })).toEqual([]);
    expect(await staff.action(api.leadAgent.playCustomerMessage, { ...turn, vehicleId: d.vehicleId }))
      .toEqual({ ok: false, reason: "unavailable" });
    expect(network.anthropic).toHaveLength(0);
    expect(await staff.action(api.leadAgent.playCustomerMessage, turn)).toMatchObject({ ok: true });
    expect(network.anthropic).toHaveLength(1);
  });

  test("the platform switch prevents test calls even with a stored key", async () => {
    const { t, d } = await ready({ master: false });
    const network = stubNetwork(() => answer());
    expect(await t.withIdentity({ subject: d.subject }).action(api.leadAgent.playCustomerMessage, {
      orgId: d.orgId, text: "Where are you?", isFirstReply: true,
    })).toEqual({ ok: false, reason: "unavailable" });
    expect(network.anthropic).toHaveLength(0);
  });

  test.each(["foreign", "deleted"] as const)("refuses a %s staff role before calling the provider", async (change) => {
    const { t, d } = await ready();
    const other = await seedDealership(t, { subject: "other-playground-role" });
    await t.run(async (ctx) => {
      const membership = await ctx.db.query("memberships")
        .filter((q) => q.and(q.eq(q.field("orgId"), d.orgId), q.eq(q.field("userId"), d.userId))).unique();
      const otherRole = await ctx.db.query("roles").filter((q) => q.eq(q.field("orgId"), other.orgId)).first();
      if (!membership || !otherRole) throw new Error("Missing test membership or role");
      if (change === "foreign") {
        await ctx.db.patch(membership._id, { roleId: otherRole._id });
      } else {
        await ctx.db.patch(membership.roleId, { isDeleted: true });
      }
    });
    const network = stubNetwork(() => answer());
    const result = await t.withIdentity({ subject: d.subject }).action(api.leadAgent.playCustomerMessage, {
      orgId: d.orgId, text: "Is it available?", isFirstReply: true,
    });
    expect(result).toMatchObject({ ok: false });
    expect(network.anthropic).toHaveLength(0);
  });

  test("test chat and an incoming DM send the same complete characters at the provider cutoff", async () => {
    const { t, d } = await ready();
    const staff = t.withIdentity({ subject: d.subject });
    const network = stubNetwork(() => answer());
    const cutoff = `${"a".repeat(1499)}🚗`;
    const text = `${cutoff} I want a person.`;
    await send(t, d, text);
    await runJobs(t);
    expect(await staff.action(api.leadAgent.playCustomerMessage, { orgId: d.orgId, text, isFirstReply: true }))
      .toMatchObject({ ok: true });
    expect(network.anthropic).toHaveLength(2);
    for (const index of [0, 1]) {
      expect(requestBody(network, index).messages).toEqual([{ role: "user", content: cutoff }]);
    }
  });

  test.each(["non-member", "read-only member", "no Social Inbox entitlement"] as const)(
    "refuses both staff test entry points for a %s without provider egress",
    async (restriction) => {
      const { t, d } = await ready();
      await grantVehicleAccess(t, d);
      const eligible = t.withIdentity({ subject: d.subject });
      const network = stubNetwork(() => answer());
      const scope = { orgId: d.orgId };
      const turn = { ...scope, text: "Is there a car available?", isFirstReply: true };
      expect(await eligible.query(api.leadAgent.playgroundCars, scope)).toEqual([{ id: d.vehicleId, label: "2025 BYD Qin L" }]);
      expect(await eligible.action(api.leadAgent.playCustomerMessage, turn)).toMatchObject({ ok: true });
      const other = await seedDealership(t, { subject: "outside" });
      if (restriction === "read-only member") {
        await t.run(async (ctx) => {
          const role = await ctx.db.query("roles").filter((q) => q.eq(q.field("orgId"), d.orgId)).first();
          if (!role) throw new Error("Missing staff role");
          await ctx.db.patch(role._id, { permissions: ["view:leads", "view:vehicles"] });
        });
      }
      if (restriction === "no Social Inbox entitlement") {
        await t.run(async (ctx) => {
          const subscription = await ctx.db.query("subscriptions").filter((q) => q.eq(q.field("orgId"), d.orgId)).first();
          if (!subscription) throw new Error("Missing subscription");
          await ctx.db.patch(subscription._id, { plan: "free" });
        });
      }
      const caller = restriction === "non-member" ? t.withIdentity({ subject: other.subject }) : eligible;
      await expect(caller.query(api.leadAgent.playgroundCars, scope)).rejects.toThrow();
      expect(await caller.action(api.leadAgent.playCustomerMessage, turn)).toMatchObject({ ok: false });
      expect(network.anthropic).toHaveLength(1);
      expect(network.meta).toHaveLength(0);
    },
  );

  test("test quota exhaustion stops egress without using the shadow quota or another dealership's test quota", async () => {
    const { t, d } = await ready();
    const other = await seedDealership(t, { subject: "other-dealership" });
    const staff = t.withIdentity({ subject: d.subject });
    const otherStaff = t.withIdentity({ subject: other.subject });
    const network = stubNetwork(() => answer());
    await t.run((ctx) => rateLimiter.limit(ctx, "leadAgentPlaygroundDaily", { key: d.orgId, count: 99 }));
    const turn = { orgId: d.orgId, text: "Is a car available?", isFirstReply: true };
    expect(await staff.action(api.leadAgent.playCustomerMessage, turn)).toMatchObject({ ok: true });
    expect(await staff.action(api.leadAgent.playCustomerMessage, turn)).toEqual({ ok: false, reason: "limit" });
    expect(await otherStaff.action(api.leadAgent.playCustomerMessage, { ...turn, orgId: other.orgId }))
      .toMatchObject({ ok: true });
    const shadow = await t.run((ctx) => rateLimiter.check(ctx, "leadAgentShadowDaily", { key: d.orgId, count: 200 }));
    expect(shadow.ok).toBe(true);
    expect(network.anthropic).toHaveLength(2);
    expect(network.meta).toHaveLength(0);
  });
});

test("records the complete typed prefix boundary apart from the inbound event's ad context", async () => {
  const { t, d } = await ready();
  const network = stubNetwork(() => answer());
  const typed = `${"a".repeat(1500)}🚗 Is it available?`;
  const storedText = `${typed} Previous message ad campaign`;
  await send(t, d, storedText, { senderText: `  ${typed}  ` });
  await sendFacebook(t, d, storedText, { senderText: typed });
  await runJobs(t);
  expect((await rows(t)).map((row) => [row.platform, row.senderTextLength]).sort()).toEqual([
    ["facebook", typed.length],
    ["instagram", typed.length],
  ]);
  expect(network.anthropic).toHaveLength(2);
  for (const index of [0, 1]) {
    expect(requestBody(network, index).messages).toEqual([{ role: "user", content: "a".repeat(1500) }]);
  }
});
