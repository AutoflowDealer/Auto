import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adsModules } from "../test-utils/metaAdsFixtures";
import { connectedAdsOrg } from "../test-utils/metaOwnershipFixtures";
import { readSocialConversationSyncCount, resetSocialConversationSyncCount } from "./aggregates";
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

async function historySetup() {
  const { t, orgId, otherOrgId } = await connectedAdsOrg(modules);
  const ids = await t.run(async ctx => {
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Buyer", lastName: "Test" });
    const leadId = await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger",
      adAttribution: { source: "messenger", adId: "9001", capturedAt: Date.now() } });
    const eventId = await ctx.db.insert("instagramEvents", { orgId, customerId, kind: "dm",
      senderInstagramId: "buyer", externalId: "existing" });
    return { orgId, otherOrgId, customerId, leadId, eventId };
  });
  return { ...ids, t };
}

async function repair(t: Awaited<ReturnType<typeof setup>>["t"], platform: "instagram" | "facebook") {
  let cursor: string | null = null;
  let changed = 0;
  for (let n = 0; n < 10; n++) {
    const result: { changed: number; continueCursor: string | null; isDone: boolean } =
      await t.mutation(internal.leadReplies.backfillContactPage, { platform, cursor });
    changed += result.changed;
    if (result.isDone) return changed;
    cursor = result.continueCursor;
  }
  throw new Error("Backfill did not finish");
}

test("SCRUM-1289 a moved DM stays uncredited on replay, without rebuilding the thread for a marker alone", async () => {
  const { t, orgId, customerId, leadId, eventId } = await historySetup();
  const actor = await t.run(async ctx => (await ctx.db.query("users").take(5)).find(user => user.clerkId === "ads_owner"));
  if (!actor) throw new Error("Missing actor");
  const customer = await t.run(async ctx => {
    const id = await ctx.db.insert("customers", { orgId, firstName: "Different", lastName: "Customer" });
    await ctx.db.patch(eventId, { customerId: id, leadId, manualRepliedByUserId: actor._id, manualRepliedAt: Date.now() });
    return id;
  });
  resetSocialConversationSyncCount();
  expect(await repair(t, "instagram")).toBe(0);
  expect(readSocialConversationSyncCount()).toBe(0);
  await t.run(ctx => ctx.db.patch(leadId, { customerId: customer }));
  expect(await repair(t, "instagram")).toBe(0);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact).toBeUndefined();
  await t.run(async ctx => {
    await ctx.db.patch(leadId, { customerId });
    await ctx.db.patch(eventId, { customerId, adReferral: { adId: "9001", at: Date.now() }, dmContactChecked: undefined });
  });
  resetSocialConversationSyncCount();
  await t.mutation(internal.instagramEngagement.saveManualReply, {
    instagramEventId: eventId, manualRepliedByUserId: actor._id, manualReplyText: "Yes",
    dmTarget: { orgId, customerId, leadId },
  });
  expect(readSocialConversationSyncCount()).toBe(1);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact?.at).toBe(Date.now());
});

test("SCRUM-1289 history requires matching evidence and never shortens a newer contact", async () => {
  const { t, orgId, otherOrgId, customerId, leadId } = await historySetup();
  const lead = await t.run(ctx => ctx.db.get(leadId));
  const actor = await t.run(async ctx => (await ctx.db.query("users").take(5)).find(user => user.clerkId === "ads_owner"));
  if (!lead?.adAttribution || !actor) throw new Error("Missing fixture");
  const at = Date.now();
  const base = { orgId, leadId, customerId, adReferral: { adId: "9001", at }, senderInstagramId: "buyer", kind: "dm" as const,
    manualRepliedAt: at, manualRepliedByUserId: actor._id };
  await t.run(async ctx => {
    const other = await ctx.db.insert("customers", { orgId, firstName: "Other", lastName: "Customer" });
    const cases = [
      { orgId: otherOrgId }, { customerId: other }, { customerId: undefined }, { leadId: undefined },
      { kind: "comment" as const }, { manualRepliedByUserId: undefined }, { manualRepliedAt: undefined },
      { manualRepliedAt: lead.adAttribution!.capturedAt - 1 }, { manualRepliedAt: at + 1 },
      { manualRepliedAt: undefined, manualRepliedByUserId: undefined, autoRepliedAt: at },
    ];
    for (const [index, fields] of cases.entries()) {
      await ctx.db.insert("instagramEvents", { ...base, ...fields, externalId: `invalid-${index}` });
    }
  });
  expect(await repair(t, "instagram")).toBe(0);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact).toBeUndefined();
  await t.run(async ctx => {
    await ctx.db.insert("instagramEvents", { ...base, externalId: "valid" });
    await ctx.db.insert("facebookEvents", { orgId, leadId, customerId, externalId: "older",
      senderFacebookId: "buyer", kind: "dm", manualRepliedAt: at - 1, manualRepliedByUserId: actor._id });
  });
  expect(await repair(t, "instagram")).toBe(1);
  expect(await repair(t, "facebook")).toBe(0);
  expect(await repair(t, "instagram")).toBe(0);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact).toEqual({ customerId, at });
});

test.each(["instagram", "facebook"] as const)("%s inbound default cannot credit the wrong ad lead", async platform => {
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
