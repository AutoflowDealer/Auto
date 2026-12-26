import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { PERMISSIONS } from "../utils/permissions";
import { addMember, adsModules } from "../../test-utils/metaAdsFixtures";
import { adsGraph, connectedAdsOrg, OUR_PAGE, ours, theirs } from "../../test-utils/metaOwnershipFixtures";

const modules = adsModules(import.meta.glob("../**/*.*s"));
const adsLeadApi = api.ads.campaignLeadReads;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 25, 12));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const s = await connectedAdsOrg(modules);
  const { t, owner, orgId } = s;
  await owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId, pageId: OUR_PAGE });
  const insights = [{ account_id: "1001", account_currency: "USD", ad_id: "9001", campaign_id: "71",
    campaign_name: "Verified campaign", date_start: "2026-12-24", date_stop: "2026-12-24", spend: "50.00" }];
  adsGraph({ "1001": [{ ...ours("9001"), campaign_id: "71" }, { ...ours("9002"), campaign_id: "72" }] }, ({ url }) => {
    if (url.pathname.endsWith("/act_1001")) return { body: { account_id: "1001", currency: "USD", timezone_name: "UTC" } };
    if (url.pathname.endsWith("/insights")) return { body: { data: insights } };
  });
  await owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId });
  const account = await t.run((ctx) => ctx.db.query("metaAdAccounts").first());
  if (!account) throw new Error("Missing fixture account");
  const sync = () => t.action(internal.ads.metaSpend.syncAccount, { orgId, accountId: account._id });
  await expect(sync()).resolves.toBe(true);

  vi.setSystemTime(Date.UTC(2026, 11, 26, 11));
  const { eventId, customerId } = await t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Tracked", lastName: "Customer" });
    const eventId = await ctx.db.insert("instagramEvents", { orgId, customerId, externalId: "existing-dm",
      kind: "dm", senderInstagramId: "sender", text: "Interested" });
    return { eventId, customerId };
  });
  vi.setSystemTime(Date.UTC(2026, 11, 26, 12));
  const leadId = await t.run(async (ctx) => {
    const leadId = await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger",
      adAttribution: { adId: "9001", source: "messenger", capturedAt: Date.now() } });
    await ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger",
      adAttribution: { adId: "9999", source: "messenger", capturedAt: Date.now() } });
    return leadId;
  });
  vi.setSystemTime(Date.UTC(2026, 11, 27, 12));
  await expect(sync()).resolves.toBe(true);
  const report = await owner.query(api.ads.metaSpend.dashboardSpend, { orgId });
  const campaignId = report[0]?.report?.campaigns[0]?.id;
  if (!campaignId) throw new Error("Missing fixture campaign");
  return { ...s, orgId, leadId, customerId, eventId, campaignId, accountId: account._id };
}

test.each(["failure", "zero owned"] as const)("campaign access is fenced to the current ownership check including %s", async (refresh) => {
  const s = await setup();
  const args = { orgId: s.orgId, campaignId: s.campaignId, page: 0 };
  const onlyAds = "viewer-ads";
  const onlyLeads = "viewer-leads";
  await addMember(s.t, s.orgId, onlyAds, [PERMISSIONS.VIEW_ADS_PERFORMANCE]);
  await addMember(s.t, s.orgId, onlyLeads, [PERMISSIONS.VIEW_LEADS]);

  for (const subject of [onlyAds, onlyLeads]) {
    const viewer = s.t.withIdentity({ subject });
    await expect(viewer.query(adsLeadApi.listCampaignLeads, args)).rejects.toThrow(/Forbidden/);
    await expect(viewer.query(adsLeadApi.followUpQueue, { orgId: s.orgId, page: 0 })).rejects.toThrow(/Forbidden/);
  }
  await expect(s.otherOwner.query(adsLeadApi.listCampaignLeads, { ...args, orgId: s.otherOrgId })).rejects.toThrow();
  await expect(s.owner.query(adsLeadApi.listCampaignLeads, args)).resolves.toMatchObject({
    count: 1, since: "2026-12-26", until: "2026-12-26", leads: [{ leadId: s.leadId, name: "Tracked Customer" }],
  });
  vi.setSystemTime(Date.now() + 1000);
  const target = { orgId: s.orgId, accountId: s.accountId };
  const scope = await s.t.query(internal.ads.metaSpendInternal.readSpendStart, target);
  if (!scope) throw new Error("Missing fixture spend scope");
  const attempt = { ...target, generation: scope.generation, identityVersion: scope.identityVersion,
    selectionVersion: scope.selectionVersion, ownershipRevision: scope.ownershipRevision,
    currency: scope.account.currency, startedAt: Date.now() };
  await expect(s.t.query(internal.ads.metaSpendInternal.canReadSpend, attempt)).resolves.toBe(true);
  adsGraph({ "1001": [theirs("9999")] }, ({ url }) => refresh === "failure" && url.pathname.endsWith("/ads") ? "throw" : undefined);
  await s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId });
  await expect(s.t.query(internal.ads.metaSpendInternal.canReadSpend, attempt)).resolves.toBe(false);
  await expect(s.t.mutation(internal.ads.metaSpendInternal.publishSpend, { ...attempt,
    result: { kind: "failed", reason: "superseded" } })).resolves.toBe(false);
  await expect(s.owner.query(adsLeadApi.listCampaignLeads, args)).resolves.toBeNull();
  await expect(s.owner.query(adsLeadApi.followUpQueue, { orgId: s.orgId, page: 0 }))
    .resolves.toMatchObject({ complete: false, waiting: [] });
  await expect(s.owner.mutation(adsLeadApi.recordFollowUp, { orgId: s.orgId, leadId: s.leadId, outcome: "contacted" }))
    .rejects.toThrow(/unavailable/);
});

test("follow-up requires human contact and records a failed attempt without clearing the row", async () => {
  const s = await setup();
  const args = { orgId: s.orgId, leadId: s.leadId };
  const queue = () => s.owner.query(adsLeadApi.followUpQueue, { orgId: s.orgId, page: 0 });
  const viewer = "viewer-ads-and-leads";
  await addMember(s.t, s.orgId, viewer, [PERMISSIONS.VIEW_ADS_PERFORMANCE, PERMISSIONS.VIEW_LEADS]);
  await expect(s.t.withIdentity({ subject: viewer }).mutation(adsLeadApi.recordFollowUp, { ...args, outcome: "contacted" }))
    .rejects.toThrow(/Forbidden/);
  await expect(s.otherOwner.mutation(adsLeadApi.recordFollowUp, { ...args, orgId: s.otherOrgId, outcome: "contacted" }))
    .rejects.toThrow();
  const { eventId } = s;
  await s.t.run((ctx) => ctx.db.patch(eventId, { autoRepliedAt: Date.now(), autoReplyText: "Thanks" }));

  await expect(queue()).resolves.toMatchObject({ waiting: [{ leadId: s.leadId, attemptedAt: null }], complete: true });
  await s.owner.mutation(adsLeadApi.recordFollowUp, { ...args, outcome: "no_answer" });
  await expect(queue()).resolves.toMatchObject({ waiting: [{ leadId: s.leadId, attemptedAt: Date.now() }] });

  const actor = await s.t.run(async (ctx) => (await ctx.db.query("users").collect()).find((user) => user.clerkId === "ads_owner"));
  if (!actor) throw new Error("Missing fixture actor");
  await s.t.run((ctx) => ctx.db.patch(eventId, { manualRepliedAt: Date.now(), manualRepliedByUserId: actor._id }));
  await expect(queue()).resolves.toMatchObject({ waiting: [], complete: true });
  await s.owner.mutation(adsLeadApi.recordFollowUp, { ...args, outcome: "contacted" });
  await s.t.run((ctx) => ctx.db.patch(eventId, { manualRepliedAt: undefined, manualRepliedByUserId: undefined }));
  await expect(queue()).resolves.toMatchObject({ waiting: [], complete: true });

  await s.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "New", lastName: "Customer" });
    await ctx.db.patch(s.leadId, { customerId });
  });
  await expect(queue()).resolves.toMatchObject({ waiting: [{ leadId: s.leadId, attemptedAt: null }] });
});

test("the next follow-up page reaches a verified waiting lead even without an Insights row for its campaign", async () => {
  const s = await setup();
  const leadId = await s.t.run(async (ctx) => {
    const actor = (await ctx.db.query("users").collect()).find((user) => user.clerkId === "ads_owner");
    if (!actor) throw new Error("Missing fixture actor");
    for (let index = 0; index < 40; index++) {
      const customerId = index === 0 ? s.customerId : await ctx.db.insert("customers", {
        orgId: s.orgId, firstName: `Fixture ${index}`, lastName: "Customer",
      });
      if (index > 0) await ctx.db.insert("leads", { orgId: s.orgId, customerId, source: "Messenger", stage: "NEW",
        adAttribution: { adId: "9001", source: "messenger", capturedAt: Date.now() } });
      await ctx.db.insert("facebookEvents", { orgId: s.orgId, customerId, kind: "dm",
        externalId: `event-${index}`, senderFacebookId: `sender-${index}`, manualRepliedAt: Date.now(),
        manualRepliedByUserId: actor._id });
    }
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Still", lastName: "Waiting" });
    return await ctx.db.insert("leads", { orgId: s.orgId, customerId, source: "WhatsApp", stage: "NEW",
      adAttribution: { adId: "9002", source: "whatsapp", capturedAt: Date.now() } });
  });
  const queue = (page: number) => s.owner.query(adsLeadApi.followUpQueue, { orgId: s.orgId, page });
  await expect(queue(0)).resolves.toMatchObject({ waiting: [], complete: true, lastPage: 1 });
  await expect(queue(1)).resolves.toMatchObject({ waiting: [{ leadId, name: "Still Waiting" }], complete: true, page: 1 });
});

test("a verified inbox delivery can restore an ad conversation without creating a CRM lead", async () => {
  const { t, owner, orgId, customerId, eventId, otherOrgId, leadId } = await setup();
  const defaults = { currency: "USD", currencySymbol: "$", enabledPaymentTypes: [] };
  const settingsId = await t.run((ctx) => ctx.db.insert("orgSettings", {
    ...defaults, orgId, facebookPageId: OUR_PAGE, instagramBusinessAccountId: "222",
  }));
  async function receipt(adId: string, sender: string) {
    const rawPayload = JSON.stringify({ object: "instagram", entry: [{ id: "222", messaging: [{
      recipient: { id: "222" }, sender: { id: sender },
      message: { mid: "existing-dm", referral: { source: "ADS", ad_id: adId } },
    }] }] });
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawPayload));
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    await t.run((ctx) => ctx.db.insert("webhookLogs", {
      source: "instagram", status: "success", summary: "fixture", eventId: hash, payloadSha256: hash,
      payloadTruncated: false, rawPayload, createdAt: Date.now(),
    }));
    return { orgId, source: "instagram" as const, hash };
  }
  const restore = internal.ads.campaignLeadReads.restoreAdConversation;
  const list = () => owner.query(adsLeadApi.recentAdConversations, { orgId });
  const args = await receipt("9001", "sender");
  expect(await t.mutation(restore, args)).toBe(0);
  const duplicate = await t.run(async ctx => {
    await ctx.db.patch(settingsId, { instagramWebhookAccountId: "222" });
    return ctx.db.insert("orgSettings", { ...defaults, orgId: otherOrgId, instagramWebhookAccountId: "222" });
  });
  expect(await t.mutation(restore, args)).toBe(0);
  await t.run(ctx => ctx.db.delete(duplicate));
  expect(await t.mutation(restore, await receipt("9999", "sender"))).toBe(0);
  expect(await t.mutation(restore, await receipt("9001", "wrong"))).toBe(0);
  expect(await t.mutation(restore, args)).toBe(1);
  expect(await t.mutation(restore, args)).toBe(0);
  expect(await list()).toMatchObject([{ customerId, platform: "instagram" }]);
  expect((await t.run((ctx) => ctx.db.get(eventId)))?.leadId).toBeUndefined();
  await t.run(ctx => ctx.db.patch(eventId, { leadId }));
  await addMember(t, orgId, "inbox-only", [PERMISSIONS.VIEW_LEADS]);
  const reader = t.withIdentity({ subject: "inbox-only" });
  const inbox = await reader.query(api.instagramEngagement.listEvents, { orgId, paginationOpts: { cursor: null, numItems: 10 } });
  const linked = await reader.query(api.instagramEngagement.listEventsForLead, { orgId, leadId });
  for (const rows of [inbox.page, linked]) {
    expect(rows[0]?._id).toBe(eventId);
    expect(rows[0]).not.toHaveProperty("adReferral");
  }
  await addMember(t, orgId, "ads-only", [PERMISSIONS.VIEW_ADS_PERFORMANCE]);
  await expect(t.withIdentity({ subject: "ads-only" }).query(adsLeadApi.recentAdConversations, { orgId }))
    .rejects.toThrow(/Forbidden/);
  await t.run(async (ctx) => {
    const foreign = await ctx.db.insert("customers", { orgId: otherOrgId, firstName: "Other", lastName: "Shop" });
    await ctx.db.patch(eventId, { customerId: foreign });
  });
  expect(await list()).toEqual([]);
});
