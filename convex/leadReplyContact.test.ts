import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adsModules } from "../test-utils/metaAdsFixtures";
import { connectedAdsOrg } from "../test-utils/metaOwnershipFixtures";
import { internal } from "./_generated/api";

const modules = adsModules(import.meta.glob("./**/*.*s"));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 26, 12));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const { t, orgId } = await connectedAdsOrg(modules);
  const actor = await t.run(async ctx => (await ctx.db.query("users").take(5)).find(user => user.clerkId === "ads_owner"));
  if (!actor) throw new Error("Missing actor");
  return { t, orgId, actor: actor._id };
}

test.each(["instagram", "facebook"] as const)("a %s inbound default cannot credit the wrong ad lead", async platform => {
  const { t, orgId, actor } = await setup();
  const customerId = await t.run(ctx => ctx.db.insert("customers", {
    orgId, firstName: "Buyer", lastName: "Test", instagramUserId: "buyer", facebookUserId: "buyer",
  }));
  const lead = (adId: string) => t.run(ctx => ctx.db.insert("leads", {
    orgId, customerId, stage: "NEW", source: "ad",
    adAttribution: { adId, source: "messenger", capturedAt: Date.now() },
  }));
  const first = await lead("9001");
  const second = await lead("9002");
  const dmTarget = { orgId, customerId, leadId: first };
  const reply = { manualReplyText: "Thanks", manualRepliedByUserId: actor, dmTarget };
  for (const adId of ["9002", undefined, "9001"]) {
    vi.setSystemTime(Date.now() + 1000);
    const args = { orgId, kind: "dm" as const, externalId: "event-" + adId, adId, text: "Available?" };
    if (platform === "instagram") {
      const event = await t.mutation(internal.instagramEngagement.handleIncomingInstagramEvent,
        { ...args, senderInstagramId: "buyer" });
      expect(event?.leadId).toBe(first);
      if (!event) throw new Error("Missing Instagram DM");
      await t.mutation(internal.instagramEngagement.saveManualReply, { ...reply, instagramEventId: event.eventId });
    } else {
      const event = await t.mutation(internal.facebookEngagement.handleIncomingFacebookEvent,
        { ...args, senderFacebookId: "buyer" });
      expect(event?.leadId).toBe(first);
      if (!event) throw new Error("Missing Messenger DM");
      await t.mutation(internal.facebookEngagement.saveManualReply, { ...reply, facebookEventId: event.eventId });
    }
    expect((await t.run(ctx => ctx.db.get(first)))?.lastDmContact?.at).toBe(adId === "9001" ? Date.now() : undefined);
    expect((await t.run(ctx => ctx.db.get(second)))?.lastDmContact).toBeUndefined();
  }
});

test("history repair stops before large linked rows exhaust the transaction and resumes without losing rows", async () => {
  const { t, orgId, actor } = await setup();
  const notes = "a".repeat(850_000);
  for (let n = 0; n < 20; n++) {
    await t.runUnwrapped(async ctx => {
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Buyer", lastName: String(n) });
      const leadId = await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "ad", notes });
      await ctx.db.insert("facebookEvents", { orgId, customerId, leadId, senderFacebookId: String(n), externalId: String(n),
        kind: "dm", manualRepliedAt: Date.now(), manualRepliedByUserId: actor });
    });
  }
  const run = (cursor: string | null) => t.mutation(internal.leadReplies.backfillContactPage, { platform: "facebook", cursor });
  let page = await run(null);
  expect(page.checked).toBeGreaterThan(0);
  expect(page.checked).toBeLessThan(20);
  let changed = page.changed;
  for (let n = 0; n < 20 && !page.isDone; n++) {
    page = await run(page.continueCursor);
    changed += page.changed;
  }
  expect(page.isDone).toBe(true);
  expect(changed).toBe(20);
  expect(await run(null)).toMatchObject({ checked: 0, changed: 0, isDone: true });
});
