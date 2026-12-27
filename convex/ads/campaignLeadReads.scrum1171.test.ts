import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { daysSinceLeadActivity, isStaleLead } from "../../lib/leads/staleLead";
import { quietLeads } from "../dashboardShowroom";
import { ACTIVE_LEADS_CAP } from "../utils/leadStageHelpers";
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

test.each(["facebook", "instagram"] as const)(
  "SCRUM-1289 a successful linked %s DM counts for one lead",
  async (platform) => {
    const { t, owner, orgId, customerId, leadId } = await setup();
    const other = await t.run(async (ctx) => {
      const sibling = (await ctx.db.query("leads").take(3)).find(
        (l) => l._id !== leadId && l.customerId === customerId,
      );
      if (!sibling?.adAttribution) throw new Error("Missing sibling");
      await ctx.db.patch(sibling._id, { adAttribution: { ...sibling.adAttribution, adId: "9002" } });
      await ctx.db.insert("orgSettings", {
        currency: "USD",
        currencySymbol: "$",
        enabledPaymentTypes: [],
        orgId,
        facebookPageId: OUR_PAGE,
        instagramBusinessAccountId: "222",
        facebookPageAccessToken: "fixture",
        instagramAccessToken: "fixture",
      });
      return sibling._id;
    });
    const add = async (link: "bound" | "ambiguous" | "unbound") => {
      const fields = {
        orgId,
        customerId,
        ...(link === "bound" && { leadId, dmContactLeadId: leadId, adReferral: { adId: "9001", at: time } }),
        ...(link === "ambiguous" && { leadId, dmContactLeadId: null }),
        externalId: link,
        kind: "dm" as const,
        text: "Available?",
      };
      return await t.run(async (ctx) =>
        platform === "instagram"
          ? await ctx.db.insert("instagramEvents", { ...fields, senderInstagramId: "buyer" })
          : await ctx.db.insert("facebookEvents", { ...fields, senderFacebookId: "buyer" }),
      );
    };
    const action =
      platform === "instagram"
        ? api.instagramEngagement.sendInstagramDirectMessage
        : api.facebookEngagement.sendFacebookDirectMessage;
    const send = () => owner.action(action, { orgId, customerId, message: "Available" });
    const time = Date.now() + 8 * 86_400_000;
    vi.setSystemTime(time);
    const snapshot = async () => {
      const ads = await owner.query(adsLeadApi.followUpQueue, { orgId, page: 0 });
      const quiet = await owner.query(api.dashboardShowroom.quietLeads, { orgId });
      const list = await owner.query(api.leads.list, { orgId, paginationOpts: { numItems: 10, cursor: null } });
      const waits = await owner.query(api.leadReplies.waiting, { orgId });
      const detail = await owner.query(api.leads.get, { orgId, leadId });
      const sibling = await owner.query(api.leads.get, { orgId, leadId: other });
      expect([ads?.complete, quiet.complete, waits.complete]).toEqual([true, true, true]);
      expect(list.page.find((l) => l._id === leadId)?.workedAt).toBe(detail.workedAt);
      expect(list.page.find((l) => l._id === other)?.workedAt).toBe(sibling.workedAt);
      return {
        waiting: ads?.waiting.map((row) => row.leadId),
        quiet: quiet.quietCount,
        contacted: detail.workedAt >= time,
        otherContacted: sibling.workedAt >= time,
        needsFirstCall: detail.needsFirstCall,
        unanswered: waits.leads.map((row) => row.unansweredCount),
      };
    };
    let accepted = false;
    const post = vi.fn(async (url: string, init?: RequestInit) => {
      expect(new URL(url).hostname).toBe("graph." + platform + ".com");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body)).recipient.id).toBe("buyer");
      return Response.json(accepted ? { message_id: "sent-" + Date.now() } : { error: { message: "test refusal" } }, {
        status: accepted ? 200 : 400,
      });
    });
    vi.stubGlobal("fetch", post);
    const original = await t.run((ctx) => ctx.db.get(leadId));
    vi.setSystemTime(time - 1000);
    const ambiguous = await add("ambiguous");
    accepted = true;
    await send();
    const delivered = await t.run(ctx => ctx.db.get(ambiguous));
    expect(delivered).toMatchObject({ leadId, dmContactLeadId: null, manualRepliedAt: time - 1000 });
    expect(await snapshot()).toMatchObject({
      waiting: [leadId, other], quiet: 2, needsFirstCall: true, unanswered: [1, 1],
    });
    accepted = false;
    vi.setSystemTime(time);
    const event = await add("bound");
    const before = await snapshot();
    await expect(send()).rejects.toThrow(/test refusal/);
    expect(await snapshot()).toEqual(before);
    accepted = true;
    await send();
    const linked = await snapshot();
    const sent = await t.run((ctx) => ctx.db.get(event));
    expect(sent?.manualRepliedAt).toBe(time);
    expect(sent?.manualRepliedByUserId).toBeTruthy();
    vi.setSystemTime(time + 1000);
    await add("unbound");
    const incoming = await snapshot();
    await send();
    const unlinked = await snapshot();
    expect(post).toHaveBeenCalledTimes(4);
    expect(before).toEqual({
      waiting: [leadId, other],
      quiet: 2,
      contacted: false,
      otherContacted: false,
      needsFirstCall: true,
      unanswered: [2, 2],
    });
    expect(linked).toEqual({
      waiting: [other],
      quiet: 1,
      contacted: true,
      otherContacted: false,
      needsFirstCall: false,
      unanswered: [1, 1],
    });
    expect(incoming).toEqual({ ...linked, unanswered: [2, 2] });
    expect(unlinked).toEqual(linked);
    const result = await owner.query(api.leads.get, { orgId, leadId });
    expect(result.workedAt).toBe(time);
    expect(result.updatedAt).toBe(original?.updatedAt);
    expect(result.adAttribution).toEqual(original?.adAttribution);
    expect(result.adFollowUp).toBeUndefined();
    expect(result.stage).toBe("NEW");
    expect(await repair(t, platform)).toBe(0);
    const newCustomer = await t.run((ctx) =>
      ctx.db.insert("customers", { orgId, firstName: "New", lastName: "Customer" }),
    );
    await t.run((ctx) => ctx.db.patch(leadId, { customerId: newCustomer }));
    expect(await snapshot()).toEqual({ ...before, unanswered: [1] });
  },
);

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
  const dashboard = await s.owner.query(api.ads.metaSpend.dashboardSpend, { orgId: s.orgId });
  expect(dashboard[0].report?.campaigns[0]).toMatchObject({ attribution: null });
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
  // A customer-only reply cannot identify the lead even if one ad is verified.
  await expect(queue()).resolves.toMatchObject({ waiting: [{ leadId: s.leadId }], complete: true });
  await s.t.run((ctx) => ctx.db.patch(eventId, { leadId: s.leadId, dmContactLeadId: s.leadId, adReferral: { adId: "9001", at: Date.now() } }));
  await s.t.mutation(internal.instagramEngagement.saveManualReply, {
    dmTarget: { orgId: s.orgId, customerId: s.customerId, leadId: s.leadId },
    instagramEventId: eventId, manualRepliedByUserId: actor._id, manualReplyText: "Interested?",
  });
  await expect(queue()).resolves.toMatchObject({ waiting: [], complete: true });
  await s.owner.mutation(adsLeadApi.recordFollowUp, { ...args, outcome: "contacted" });
  await expect(queue()).resolves.toMatchObject({ waiting: [], complete: true });

  await s.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "New", lastName: "Customer" });
    await ctx.db.patch(s.leadId, { customerId });
  });
  await expect(queue()).resolves.toMatchObject({ waiting: [{ leadId: s.leadId, attemptedAt: null }] });
});

test("SCRUM-1276: only confirmed Ads contact restarts the quiet week on the same lead and customer", async () => {
  const s = await setup();
  const { orgId, leadId } = s;
  const day = 86_400_000;
  const before = await s.owner.query(api.leads.get, { orgId, leadId });
  const quiet = () => s.owner.query(api.dashboardShowroom.quietLeads, { orgId });
  const record = (outcome: "contacted" | "no_answer") =>
    s.owner.mutation(adsLeadApi.recordFollowUp, { orgId, leadId, outcome });
  const views = async () => {
    const { page } = await s.owner.query(api.leads.list, { orgId, paginationOpts: { cursor: null, numItems: 10 } });
    const row = page.find((lead) => lead._id === leadId);
    if (!row) throw new Error("Missing tracked lead");
    return [row, await s.owner.query(api.leads.get, { orgId, leadId })];
  };

  // Convex orders the two insertions with fractional creation times.
  const contact = Math.ceil(before._creationTime) + 9 * day + 1_000;
  vi.setSystemTime(contact - 1);
  await s.t.run((ctx) => ctx.db.patch(s.eventId, { autoRepliedAt: Date.now(), autoReplyText: "Thanks" }));
  await record("no_answer");
  await expect(quiet()).resolves.toMatchObject({ activeCount: 2, quietCount: 2, complete: true });
  for (const lead of await views()) {
    expect(lead.needsFirstCall).toBe(true);
    expect(isStaleLead(lead, Date.now())).toBe(true);
  }

  const queue = () => s.owner.query(adsLeadApi.followUpQueue, { orgId, page: 0 });
  await expect(queue()).resolves.toMatchObject({ complete: true, waiting: [{ leadId }] });
  vi.setSystemTime(contact);
  await record("contacted");
  await expect(queue()).resolves.toMatchObject({ complete: true, waiting: [] });
  // The other lead is for the very same customer and must remain quiet.
  await expect(quiet()).resolves.toMatchObject({ quietCount: 1, unassignedQuietCount: 1, longestQuietDays: 9 });
  for (const lead of await views()) {
    expect(lead).toMatchObject({ _creationTime: before._creationTime, workedAt: contact, stage: "NEW", needsFirstCall: false });
    expect(isStaleLead(lead, contact)).toBe(false);
  }

  vi.setSystemTime(contact + 7 * day - 1);
  await record("contacted");
  await record("no_answer");
  await expect(quiet()).resolves.toMatchObject({ quietCount: 1 });
  for (const lead of await views()) expect(isStaleLead(lead, Date.now())).toBe(false);
  vi.setSystemTime(contact + 7 * day);
  await expect(quiet()).resolves.toMatchObject({ quietCount: 2 });
  for (const lead of await views()) {
    expect(isStaleLead(lead, Date.now())).toBe(true);
    expect(daysSinceLeadActivity(lead.workedAt, Date.now())).toBe(7);
  }
  const after = await s.owner.query(api.leads.get, { orgId, leadId });
  expect(after.adAttribution).toEqual(before.adAttribution);
  expect(after.assignedUserId).toBe(before.assignedUserId);
  expect(after.adFollowUp).toEqual({ customerId: s.customerId, attemptedAt: contact - 1, contactedAt: contact });
  const history = await s.t.run((ctx) => ctx.db.query("leadActivities").collect());
  expect(history.filter((item) => item.leadId === leadId).map((item) => item.toValue)).toEqual(["no_answer", "contacted"]);

  await s.t.run((ctx) => ctx.db.patch(leadId, { updatedAt: Date.now() }));
  await expect(quiet()).resolves.toMatchObject({ quietCount: 1 });
  for (const lead of await views()) expect(lead.workedAt).toBe(Date.now());
  await s.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Another", lastName: "Customer" });
    await ctx.db.patch(leadId, { customerId, updatedAt: undefined });
  });
  await expect(quiet()).resolves.toMatchObject({ quietCount: 2 });
  for (const lead of await views()) {
    expect(lead).toMatchObject({ workedAt: before._creationTime, needsFirstCall: true });
  }
  for (const stage of ["WON", "LOST"] as const) {
    await s.t.run((ctx) => ctx.db.patch(leadId, { stage }));
    await expect(record("contacted")).rejects.toThrow(/unavailable/);
    await expect(quiet()).resolves.toMatchObject({ activeCount: 1, quietCount: 1 });
    for (const lead of await views()) expect(isStaleLead(lead, Date.now())).toBe(false);
  }
});

test("the latest verified contact wins and an older retry cannot move its seven-day boundary", async () => {
  const { t, owner, orgId, leadId, customerId, eventId } = await setup();
  const actor = await t.run(async ctx => (await ctx.db.query("users").collect()).find(u => u.clerkId === "ads_owner"));
  if (!actor) throw new Error("Missing actor");
  const start = Date.now();
  await t.run(ctx => ctx.db.patch(eventId, { leadId, dmContactLeadId: leadId }));
  const deliver = () => t.mutation(internal.instagramEngagement.saveManualReply, {
    instagramEventId: eventId, dmTarget: { orgId, customerId, leadId },
    manualRepliedByUserId: actor._id, manualReplyText: "Yes",
  });
  const manual = () => owner.mutation(adsLeadApi.recordFollowUp, { orgId, leadId, outcome: "contacted" });
  const detail = () => owner.query(api.leads.get, { orgId, leadId });
  await deliver();
  vi.setSystemTime(start + 1000);
  await manual();
  expect((await detail()).workedAt).toBe(start + 1000);
  const second = start + 2000;
  vi.setSystemTime(second);
  await deliver();
  vi.setSystemTime(second + 1000);
  await manual();
  expect(await detail()).toMatchObject({ workedAt: second, adFollowUp: { contactedAt: start + 1000 } });
  const boundary = second + 7 * 86_400_000;
  vi.setSystemTime(boundary - 1);
  await expect(owner.query(api.dashboardShowroom.quietLeads, { orgId })).resolves.toMatchObject({
    quietCount: 1, nextQuietAt: boundary,
  });
  vi.setSystemTime(boundary);
  await expect(owner.query(api.dashboardShowroom.quietLeads, { orgId })).resolves.toMatchObject({ quietCount: 2 });
  expect((await detail()).needsFirstCall).toBe(false);
});

test("one linked DM changes only one of 2,000 leads without a per-lead history read", async () => {
  const DAY = 86_400_000;
  const NOW = Date.now() + 9 * DAY + 3_600_000;
  const { t, owner, orgId } = await connectedAdsOrg(modules);
  await t.runUnwrapped(async ctx => {
    for (let index = 0; index < ACTIVE_LEADS_CAP; index++) {
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Buyer", lastName: String(index) });
      await ctx.db.insert("leads", { orgId, customerId, source: "Messenger", stage: "NEW",
        ...(index === 0 ? { lastDmContact: { customerId, at: NOW } } : {}) });
    }
  });
  vi.setSystemTime(NOW);
  if (!("_handler" in quietLeads) || typeof quietLeads._handler !== "function") throw new Error("Missing handler");
  const read = quietLeads._handler;
  const baseline = await owner.query(api.dashboardShowroom.quietLeads, { orgId });
  expect(baseline).toMatchObject({ activeCount: ACTIVE_LEADS_CAP, quietCount: ACTIVE_LEADS_CAP - 1,
    longestQuietDays: 9, nextQuietAt: NOW + 7 * DAY, complete: true });
  const usage = await owner.query(async ctx => {
    const before = await ctx.meta.getTransactionMetrics();
    using queries = vi.spyOn(ctx.db, "query");
    using gets = vi.spyOn(ctx.db, "get");
    const result: unknown = await read(ctx, { orgId });
    const after = await ctx.meta.getTransactionMetrics();
    expect(queries.mock.calls.some(([table]) => table === "leads")).toBe(true);
    for (const table of ["facebookEvents", "instagramEvents"] as const) {
      expect(queries.mock.calls.some(([name]) => name === table)).toBe(false);
      expect(gets.mock.calls.some(args => ctx.db.normalizeId(table, String(args.at(-1))) !== null)).toBe(false);
    }
    return { result, reads: after.documentsRead.used - before.documentsRead.used,
      queries: after.databaseQueries.used - before.databaseQueries.used,
      bytes: after.bytesRead.used - before.bytesRead.used };
  });
  expect(usage.result).toEqual(baseline);
  expect(usage.reads).toBeGreaterThanOrEqual(ACTIVE_LEADS_CAP);
  expect(usage.reads).toBeLessThanOrEqual(ACTIVE_LEADS_CAP + 10);
  expect(usage.queries).toBeGreaterThan(0);
  expect(usage.queries).toBeLessThanOrEqual(16);
  expect(usage.bytes).toBeGreaterThan(0);
  expect(usage.bytes).toBeLessThan(512 * 1024);
});

test("the quiet count is explicitly partial before large notes exhaust the read budget", async () => {
  const { t, owner, orgId } = await connectedAdsOrg(modules);
  const customerId = await t.run(ctx => ctx.db.insert("customers", { orgId, firstName: "One", lastName: "Buyer" }));
  const notes = "x".repeat(850_000);
  for (let n = 0; n < 20; n++) {
    await t.runUnwrapped(ctx => ctx.db.insert("leads", { orgId, customerId, stage: "NEW", source: "Messenger", notes }));
  }
  vi.setSystemTime(Date.now() + 9 * 86_400_000);
  const summary = await owner.query(api.dashboardShowroom.quietLeads, { orgId });
  expect(summary.complete).toBe(false);
  expect(summary.activeCount).toBeGreaterThan(0);
  expect(summary.activeCount).toBeLessThan(20);
  expect(summary.quietCount).toBe(summary.activeCount);
}, 60_000);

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

test("the next follow-up page reaches a verified waiting lead even without an Insights row for its campaign", async () => {
  const s = await setup();
  const leadId = await s.t.run(async (ctx) => {
    const actor = (await ctx.db.query("users").collect()).find((user) => user.clerkId === "ads_owner");
    if (!actor) throw new Error("Missing fixture actor");
    for (let index = 0; index < 40; index++) {
      const customerId = index === 0 ? s.customerId : await ctx.db.insert("customers", {
        orgId: s.orgId, firstName: `Fixture ${index}`, lastName: "Customer",
      });
      const linkedId = index === 0 ? s.leadId : await ctx.db.insert("leads", { orgId: s.orgId, customerId, source: "Messenger", stage: "NEW",
        adAttribution: { adId: "9001", source: "messenger", capturedAt: Date.now() } });
      await ctx.db.insert("facebookEvents", { orgId: s.orgId, customerId, leadId: linkedId, dmContactLeadId: linkedId, kind: "dm",
        adReferral: { adId: "9001", at: Date.now() },
        externalId: `event-${index}`, senderFacebookId: `sender-${index}`, manualRepliedAt: Date.now(),
        manualRepliedByUserId: actor._id });
    }
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Still", lastName: "Waiting" });
    return await ctx.db.insert("leads", { orgId: s.orgId, customerId, source: "WhatsApp", stage: "NEW",
      adAttribution: { adId: "9002", source: "whatsapp", capturedAt: Date.now() } });
  });
  expect(await repair(s.t, "facebook")).toBe(40);
  expect(await repair(s.t, "facebook")).toBe(0);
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
