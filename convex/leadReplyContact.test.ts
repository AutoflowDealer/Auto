import { getDocumentSize } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { registerRateLimiter } from "../test-utils/convexTest";
import { adsModules } from "../test-utils/metaAdsFixtures";
import { connectedAdsOrg } from "../test-utils/metaOwnershipFixtures";
import { readSocialConversationSyncCount, resetSocialConversationSyncCount } from "./aggregates";
import { saveDeliveredReply, socialLeadAtIntake } from "./utils/socialDmAccess";
import { api, internal } from "./_generated/api";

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
  const { t, orgId, otherOrgId, owner } = await connectedAdsOrg(modules);
  const actor = await t.run(async ctx => (await ctx.db.query("users").take(5)).find(user => user.clerkId === "ads_owner"));
  if (!actor) throw new Error("Missing actor");
  return { t, orgId, otherOrgId, owner, actor: actor._id };
}

async function historySetup() {
  const { t, orgId, otherOrgId, actor, owner } = await setup();
  const ids = await t.run(async ctx => {
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Buyer", lastName: "Test" });
    const leadId = await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger",
      adAttribution: { source: "messenger", adId: "9001", capturedAt: Date.now() } });
    const eventId = await ctx.db.insert("instagramEvents", { orgId, customerId, kind: "dm",
      senderInstagramId: "buyer", externalId: "existing" });
    return { orgId, otherOrgId, customerId, leadId, eventId };
  });
  return { ...ids, t, actor, owner };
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
  const { t, orgId, customerId, leadId, eventId, actor } = await historySetup();
  const customer = await t.run(async ctx => {
    const id = await ctx.db.insert("customers", { orgId, firstName: "Different", lastName: "Customer" });
    await ctx.db.patch(eventId, { customerId: id, leadId, manualRepliedByUserId: actor, manualRepliedAt: Date.now() });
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
    instagramEventId: eventId, manualRepliedByUserId: actor, manualReplyText: "Yes",
    dmTarget: { orgId, customerId, leadId },
  });
  expect(readSocialConversationSyncCount()).toBe(1);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact?.at).toBe(Date.now());
});

test("SCRUM-1289 history requires matching evidence and never shortens a newer contact", async () => {
  const { t, orgId, otherOrgId, customerId, leadId, actor } = await historySetup();
  const lead = await t.run(ctx => ctx.db.get(leadId));
  if (!lead?.adAttribution) throw new Error("Missing fixture");
  const at = Date.now();
  const base = { orgId, leadId, customerId, adReferral: { adId: "9001", at }, senderInstagramId: "buyer", kind: "dm" as const,
    manualRepliedAt: at, manualRepliedByUserId: actor };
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
      senderFacebookId: "buyer", kind: "dm", manualRepliedAt: at - 1, manualRepliedByUserId: actor });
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
  const moved = await t.run(ctx => ctx.db.insert("customers", { orgId, firstName: "Moved", lastName: "Buyer" }));
  const beforeReply = async (adId?: string) => {
    if (!adId) await t.run(ctx => ctx.db.patch(second, { customerId: moved }));
  };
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
      await beforeReply(adId);
      await t.mutation(internal.instagramEngagement.saveManualReply, { ...reply, instagramEventId: event.eventId });
    } else {
      const event = await t.mutation(internal.facebookEngagement.handleIncomingFacebookEvent,
        { ...args, senderFacebookId: "buyer" });
      expect(event?.leadId).toBe(first);
      if (!event) throw new Error("Missing Messenger DM");
      await beforeReply(adId);
      await t.mutation(internal.facebookEngagement.saveManualReply, { ...reply, facebookEventId: event.eventId });
    }
    expect((await t.run(ctx => ctx.db.get(first)))?.lastDmContact?.at).toBe(adId === "9001" ? Date.now() : undefined);
    expect((await t.run(ctx => ctx.db.get(second)))?.lastDmContact).toBeUndefined();
    await t.run(ctx => ctx.db.patch(second, { customerId }));
  }
});

test("a new sole lead qualifies, a historical default without evidence stays open", async () => {
  const { t, orgId, actor } = await setup();
  const inbound = await t.mutation(internal.facebookEngagement.handleIncomingFacebookEvent,
    { orgId, senderFacebookId: "solo", kind: "dm", externalId: "new-solo", text: "Available?" });
  if (!inbound?.leadId || !inbound.customerId) throw new Error("Expected an automatically created lead");
  const { customerId, leadId } = inbound;
  await t.run(ctx => ctx.db.insert("facebookEvents", { orgId, customerId, leadId, senderFacebookId: "solo",
    kind: "dm", externalId: "legacy", manualRepliedAt: Date.now(), manualRepliedByUserId: actor }));
  expect(await repair(t, "facebook")).toBe(0);
  await t.mutation(internal.facebookEngagement.saveManualReply, { facebookEventId: inbound.eventId,
    manualRepliedByUserId: actor, manualReplyText: "Yes", dmTarget: { orgId, customerId, leadId } });
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact).toEqual({ customerId, at: Date.now() });
});

test.each(["bytesRead", "documentsRead", "databaseQueries"] as const)(
  "a send near the %s limit commits its receipt and finishes lead credit without another send", async limit => {
  vi.useFakeTimers();
  const { t, orgId, customerId, leadId, eventId, actor } = await historySetup();
  await t.run(ctx => ctx.db.patch(eventId, { leadId, dmContactLeadId: leadId }));
  const at = Date.now();
  const usage = await t.run(async ctx => {
    const metrics = await ctx.meta.getTransactionMetrics();
    const nearLimit = { ...ctx, meta: { ...ctx.meta, getTransactionMetrics: async () => ({
      ...metrics, [limit]: { used: metrics[limit].remaining - 1, remaining: 1 },
    }) } };
    await saveDeliveredReply(nearLimit, "instagramEvents", eventId, {
      manualReplyText: "Yes", manualRepliedByUserId: actor, dmTarget: { orgId, customerId, leadId },
    }, null);
    return { at: (await ctx.db.get(eventId))?.manualRepliedAt, projected: !!(await ctx.db.get(leadId))?.lastDmContact };
  });
  expect(usage).toEqual({ at, projected: false });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact).toEqual({ customerId, at });
});

test.each(["facebook", "instagram"] as const)("%s referral after pilot removal cannot credit another ad", async platform => {
  const { t, orgId, customerId, leadId } = await historySetup();
  await t.run(ctx => ctx.db.patch(customerId, { facebookUserId: "return", instagramUserId: "return" }));
  vi.stubEnv("META_ADS_PILOT_ORG_IDS", "");
  const message = { orgId, externalId: "outside", kind: "dm" as const, adId: "9002" };
  const intake = platform === "facebook"
    ? await t.mutation(internal.facebookEngagement.handleIncomingFacebookEvent, { ...message, senderFacebookId: "return" })
    : await t.mutation(internal.instagramEngagement.handleIncomingInstagramEvent, { ...message, senderInstagramId: "return" });
  if (!intake) throw new Error("Missing DM");
  const event = await t.run(ctx => ctx.db.get(intake.eventId));
  expect(event?.leadId).toBe(leadId);
  expect(event?.adReferral).toBeUndefined();
  expect(event?.dmContactLeadId).toBeNull();
});

test.each(["deleted", "full"] as const)("a %s lead keeps a DM receipt without gaining contact credit", async reason => {
  const { t, orgId, customerId, leadId, eventId, actor } = await historySetup();
  await t.runUnwrapped(async ctx => {
    const lead = await ctx.db.get(leadId);
    if (!lead) throw new Error("Missing lead");
    const length = 1024 * 1024 - getDocumentSize({ ...lead, notes: "" }) - 2;
    await ctx.db.patch(leadId, reason === "full" ? { notes: "x".repeat(length) } : { isDeleted: true, deletedAt: Date.now() });
    await ctx.db.patch(eventId, { leadId, dmContactLeadId: leadId });
  });
  await t.mutation(internal.instagramEngagement.saveManualReply, {
    instagramEventId: eventId, manualRepliedByUserId: actor, manualReplyText: "Thanks",
    dmTarget: { orgId, customerId, leadId },
  });
  expect((await t.run(ctx => ctx.db.get(eventId)))?.manualRepliedAt).toBe(Date.now());
  expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact).toBeUndefined();
});

test.each(["before", "during", "after"] as const)(
  "restoration preserves only a reply delivered outside the removed window (%s)", async when => {
    const { t, owner, orgId, customerId, leadId, eventId, actor } = await historySetup();
    registerRateLimiter(t);
    const start = Date.now();
    const at = start + ({ before: 1, during: 3, after: 5 }[when] * 1000);
    vi.setSystemTime(start + 2000);
    await owner.mutation(api.leads.softDelete, { orgId, leadId });
    vi.setSystemTime(start + 4000);
    await owner.mutation(api.leadLifecycle.bringBack, { orgId, leadId, action: "restore" });
    vi.setSystemTime(start + 6000);
    await t.run(ctx => ctx.db.patch(eventId, { leadId, adReferral: { adId: "9001", at: start },
      manualRepliedByUserId: actor, manualRepliedAt: at }));
    const expected = when === "during" ? undefined : at;
    await t.mutation(internal.leadReplies.finishDmContact, { eventId, customerId, leadId, at });
    expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact?.at).toBe(expected);
    await t.run(ctx => ctx.db.patch(leadId, { lastDmContact: undefined }));
    expect(await repair(t, "instagram")).toBe(when === "during" ? 0 : 1);
    expect((await t.run(ctx => ctx.db.get(leadId)))?.lastDmContact?.at).toBe(expected);
  });

test.each([false, true])("a receipt that fits only without the marker stays recorded (repeat %s)", async repeat => {
  const { t, eventId, orgId, leadId, customerId, actor } = await historySetup();
  const reply = { manualRepliedAt: Date.now(), manualReplyText: "OK".repeat(30), manualRepliedByUserId: actor };
  await t.runUnwrapped(async ctx => {
    const event = await ctx.db.get(eventId);
    if (!event) throw new Error("Missing event");
    const length = 1024 * 1024 - getDocumentSize({ ...event, ...reply, leadId, text: "" }) - 2;
    await ctx.db.patch(eventId, { leadId, text: "x".repeat(length),
      ...(repeat ? { ...reply, manualReplyText: "OK", dmContactChecked: true } : {}) });
  });
  await t.mutation(internal.instagramEngagement.saveManualReply, {
    instagramEventId: eventId, manualRepliedByUserId: actor, manualReplyText: reply.manualReplyText, dmTarget: { orgId, customerId, leadId },
  });
  const event = await t.run(ctx => ctx.db.get(eventId));
  expect(event?.manualRepliedAt).toBe(reply.manualRepliedAt);
  expect(event?.dmContactChecked).toBeUndefined();
});

test("the repair refuses a page when its marker would exceed the document limit", async () => {
  const { t, eventId } = await historySetup();
  await t.runUnwrapped(async ctx => {
    const event = await ctx.db.get(eventId);
    if (!event) throw new Error("Missing event");
    const manualRepliedAt = Date.now();
    const length = 1024 * 1024 - getDocumentSize({ ...event, manualRepliedAt, text: "" }) - 2;
    await ctx.db.patch(eventId, { manualRepliedAt, text: "x".repeat(length) });
  });
  await expect(repair(t, "instagram")).rejects.toThrow(/document limit/);
  expect((await t.run(ctx => ctx.db.get(eventId)))?.dmContactChecked).toBeUndefined();
});

test("a later referral cannot prove which of two historical leads for the same ad got the reply", async () => {
  const { t, orgId, customerId, leadId, actor } = await historySetup();
  vi.setSystemTime(Date.now() + 1000);
  await t.run(ctx => ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger",
    adAttribution: { source: "messenger", adId: "9001", capturedAt: Date.now() } }));
  vi.setSystemTime(Date.now() + 1000);
  await t.run(ctx => ctx.db.insert("facebookEvents", { orgId, customerId, leadId, senderFacebookId: "later",
    externalId: "later", kind: "dm", adReferral: { adId: "9001", at: Date.now() },
    manualRepliedAt: Date.now(), manualRepliedByUserId: actor }));
  expect(await repair(t, "facebook")).toBe(0);
});

test("intake walks a long customer history only once", async () => {
  const { t, orgId } = await setup();
  const customerId = await t.run(ctx => ctx.db.insert("customers", { orgId, firstName: "One", lastName: "Buyer" }));
  const notes = "x".repeat(850_000);
  for (let n = 0; n < 10; n++) {
    await t.runUnwrapped(ctx => ctx.db.insert("leads", { orgId, customerId, stage: "LOST", source: "old", notes }));
  }
  const first = await t.runUnwrapped(async ctx => {
    const leadId = await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger",
      adAttribution: { adId: "9001", capturedAt: Date.now(), source: "messenger" } });
    await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "other" });
    return leadId;
  });
  const result = await t.run(async ctx => {
    const before = await ctx.meta.getTransactionMetrics();
    const routing = await socialLeadAtIntake(ctx, orgId, customerId, "9001");
    const after = await ctx.meta.getTransactionMetrics();
    return { routing, queries: after.databaseQueries.used - before.databaseQueries.used,
      reads: after.documentsRead.used - before.documentsRead.used };
  });
  expect(result.routing).toEqual({ leadId: first, certain: true });
  expect(result.queries).toBe(1);
  expect(result.reads).toBeLessThanOrEqual(12);
});

test("history repair stops before large linked rows exhaust the transaction and resumes without losing rows", async () => {
  const { t, orgId, actor } = await setup();
  const notes = "a".repeat(850_000);
  for (let n = 0; n < 20; n++) {
    await t.runUnwrapped(async ctx => {
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Buyer", lastName: String(n) });
      const leadId = await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "ad", notes,
        adAttribution: { source: "messenger", adId: "9001", capturedAt: Date.now() } });
      await ctx.db.insert("facebookEvents", { orgId, customerId, leadId, senderFacebookId: String(n), externalId: String(n), adReferral: { adId: "9001", at: Date.now() },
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
