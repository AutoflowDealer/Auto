import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { platformAmounts, conversationStarts, sumConversations } from "./metaSpendData";
import { api, internal } from "../_generated/api";
import { adsModules } from "../../test-utils/metaAdsFixtures";
import { seedVehicle } from "../../test-utils/seedFinanceFixtures";
import { ad, adsGraph, connectedAdsOrg, ours, OUR_PAGE, theirs } from "../../test-utils/metaOwnershipFixtures";

const modules = adsModules(import.meta.glob("../**/*.*s"));
const moment = Date.UTC(2026, 11, 25, 12);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(moment);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function spendRow(adId: string, spend: string, date = "2026-12-24", starts = "0") {
  return {
    actions: [
      { action_type: "onsite_conversion.messaging_first_reply", value: "55" },
      { action_type: "onsite_conversion.messaging_conversation_started_7d", value: starts },
    ],
    account_id: "1001", account_currency: "USD", ad_id: adId, campaign_id: "71",
    campaign_name: "Bloom Campaign", date_start: date, date_stop: date, spend,
  };
}

test("reconciles publisher splits to the exact minor total before rounding", () => {
  expect(platformAmounts([72773763, 10436237], "USD", 8321)).toEqual([7277, 1044]);
  expect(platformAmounts([72773763, 10436236], "USD", 8321)).toBeNull();
  expect(platformAmounts([1234500, 1234500], "JOD", 2469)).toEqual([1235, 1234]);
  expect(platformAmounts([Number.MAX_SAFE_INTEGER, 1], "USD", 1)).toBeNull();
});

test("distinguishes missing or malformed starts from a measured zero", () => {
  const action = { action_type: "onsite_conversion.messaging_conversation_started_7d", value: "2" };
  expect(conversationStarts(undefined)).toBeUndefined();
  expect(conversationStarts([action, action])).toBeUndefined();
  expect(conversationStarts([{ ...action, value: "-1" }])).toBeUndefined();
  expect(conversationStarts([{ action_type: "link_click", value: "8" }])).toBe(0);
  expect(sumConversations(conversationStarts([action]), undefined)).toBeUndefined();
  expect(sumConversations(1, Number.MAX_SAFE_INTEGER)).toBeUndefined();
});

test("publishes only a complete owned-ad snapshot and preserves it on a rejected or partial sync", async () => {
  const s = await connectedAdsOrg(modules, ["1001", "1002"]);
  await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE });
  const lists = { "1001": [ours("9001"), ours("9002"), theirs("9101")], "1002": [] };
  let insights = [spendRow("9001", "0.10", undefined, "1"), spendRow("9002", "0.20", undefined, "3")];
  const calls = adsGraph(lists, ({ url }) => {
    if (url.pathname.endsWith("/act_1001")) {
      return { body: { account_id: "1001", currency: "USD", timezone_name: "America/New_York" } };
    }
    if (url.pathname.endsWith("/insights")) return { body: { data: insights } };
  });
  const [account] = await s.t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
  const args = { orgId: s.orgId, accountId: account._id };
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(false);
  expect(calls).toHaveLength(0);
  await s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId });
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(true);
  const dataCalls = calls.filter(({ url }) => url.pathname.endsWith("/insights"));
  expect(dataCalls).toHaveLength(1);
  expect(dataCalls[0].url.searchParams.get("fields")?.split(",")).toContain("actions");
  expect(JSON.parse(dataCalls[0].url.searchParams.get("filtering") ?? "")).toEqual([
    { field: "ad.id", operator: "IN", value: ["9001", "9002"] },
  ]);

  const getReport = async () => (await s.owner.query(api.ads.metaSpend.dashboardSpend, { orgId: s.orgId }))[0];
  await expect(getReport()).resolves.toMatchObject({
    syncFailed: false,
    report: { totalMinor: 30, since: "2026-11-27", until: "2026-12-24", fetchedAt: moment,
      campaigns: [{ name: "Bloom Campaign", spendMinor: 30, conversations: 4, costPerConversationMinor: 8 }] },
  });

  vi.setSystemTime(moment + 1000);
  insights = [spendRow("9001", "50.00"), spendRow("9101", "900.00")];
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(false);
  await expect(getReport()).resolves.toMatchObject({ syncFailed: true, report: { totalMinor: 30, fetchedAt: moment } });

  vi.setSystemTime(moment + 2000);
  const verified = lists["1001"];
  lists["1001"] = [ad("9001", undefined)];
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(false);
  await expect(getReport()).resolves.toMatchObject({ syncFailed: true, report: { totalMinor: 30, fetchedAt: moment } });

  vi.setSystemTime(moment + 3000);
  lists["1001"] = verified;
  insights = [];
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(true);
  await expect(getReport()).resolves.toMatchObject({
    syncFailed: false, report: { totalMinor: 0, fetchedAt: moment + 3000, campaigns: [] },
  });

  const connection = await s.owner.query(api.ads.metaConnection.getConnectionStatus, { orgId: s.orgId });
  await s.owner.mutation(api.ads.metaConnection.selectAccounts, { orgId: s.orgId,
    generation: connection.generation, accountIds: ["1002"] });
  await s.owner.mutation(api.ads.metaConnection.selectAccounts, { orgId: s.orgId,
    generation: connection.generation, accountIds: ["1001", "1002"] });
  await expect(getReport()).resolves.toMatchObject({ report: null });
  const status = await s.owner.query(api.ads.metaConnection.getConnectionStatus, { orgId: s.orgId });
  expect(status.accounts.find(({ accountId }) => accountId === "1001")?.lastSpendSyncAt).toBeNull();
});

test("counts a lead that qualified before being lost and uses spend from the same tracked dates", async () => {
  const s = await connectedAdsOrg(modules);
  await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE });
  let insights = [spendRow("9001", "50.00")];
  adsGraph({ "1001": [
    { ...ours("9001"), campaign_id: "71" }, { ...ours("9002"), campaign_id: "71" },
  ] }, ({ url }) => {
    if (url.pathname.endsWith("/act_1001")) return { body: { account_id: "1001", currency: "USD", timezone_name: "UTC" } };
    if (url.pathname.endsWith("/insights")) return { body: { data: insights } };
  });
  await s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId });
  const [account] = await s.t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
  const args = { orgId: s.orgId, accountId: account._id };
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(true);
  vi.setSystemTime(Date.UTC(2026, 11, 26, 12));
  const vehicleId = await seedVehicle(s.t, s.orgId, "TEST1171");
  const linked = await s.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Fixture", lastName: "Lead" });
    const leadId = await ctx.db.insert("leads", {
      orgId: s.orgId, customerId, source: "Messenger", stage: "LOST",
      adAttribution: { adId: "9002", source: "messenger", capturedAt: Date.now() },
    });
    await ctx.db.insert("leadActivities", { orgId: s.orgId, leadId, action: "STAGE_CHANGED", field: "stage",
      toValue: "TEST_DRIVE", createdAt: Date.now() });
    await ctx.db.insert("leads", {
      orgId: s.orgId, customerId, source: "Messenger", stage: "NEW",
      adAttribution: { adId: "9001", source: "messenger", capturedAt: Date.now() },
    });
    return { leadId, customerId };
  });
  vi.setSystemTime(Date.UTC(2026, 11, 27, 12));
  insights = [spendRow("9001", "50.00"), spendRow("9001", "12.34", "2026-12-26")];
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(true);
  const read = async () => (await s.owner.query(api.ads.metaSpend.dashboardSpend, { orgId: s.orgId }))[0].report?.campaigns[0];
  expect(await read()).toMatchObject({ spendMinor: 6234, conversations: 0, costPerConversationMinor: null,
    attribution: { since: "2026-12-26", leads: 2, qualified: 1, costPerQualifiedMinor: 1234,
      qualificationRate: 50, sales: 0, costPerSaleMinor: null } });
  const saleId = await s.t.run(async (ctx) => {
    const salesperson = await ctx.db.query("users").first();
    if (!salesperson) throw Error("Missing test user");
    const sale = { ...linked, orgId: s.orgId, vehicleId, salespersonId: salesperson._id,
      saleDate: Date.now(), salePrice: 1000, status: "COMPLETED" as const };
    const other = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Other", lastName: "Buyer" });
    await ctx.db.insert("sales", { ...sale, leadId: undefined });
    await ctx.db.insert("sales", { ...sale, customerId: other });
    await ctx.db.insert("sales", { ...sale, orgId: s.otherOrgId });
    await ctx.db.insert("sales", { ...sale, isDeleted: true });
    await ctx.db.insert("sales", { ...sale, status: "PENDING" });
    return ctx.db.insert("sales", sale);
  });
  expect((await read())?.attribution).toMatchObject({ sales: 1, costPerSaleMinor: 1234 });
  await s.t.run((ctx) => ctx.db.patch(saleId, { status: "CANCELLED" }));
  expect((await read())?.attribution).toMatchObject({ sales: 0, costPerSaleMinor: null });
  await s.t.run(async (ctx) => {
    const sale = await ctx.db.get(saleId);
    if (!sale) throw Error("Missing test sale");
    for (let index = 0; index < 6; index++) {
      await ctx.db.insert("sales", { ...linked, vehicleId, orgId: s.orgId, salespersonId: sale.salespersonId,
        saleDate: Date.now(), salePrice: 1000, status: "COMPLETED" });
    }
  });
  expect((await read())?.attribution).toMatchObject({ sales: null, costPerSaleMinor: null, qualificationRate: 50 });
  await s.t.run(async (ctx) => {
    await ctx.db.patch(linked.leadId, { isDeleted: true });
    const day = await ctx.db.query("adInsightsDaily").first();
    if (!day) throw Error("Expected campaign spend");
    await ctx.db.patch(day._id, { conversations: undefined });
  });
  expect(await read()).toMatchObject({ conversations: null, costPerConversationMinor: null,
    attribution: { leads: 1, qualified: 0, qualificationRate: 0 } });
});

test("full-period metrics and ad settings are verified separately and never replace or mix spend", async () => {
  const s = await connectedAdsOrg(modules);
  const orgId = s.orgId;
  await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId, pageId: OUR_PAGE });
  const rows = [spendRow("9001", "1.20", "2026-12-23", "2"), spendRow("9001", "2.80")];
  let wrong = false;
  let throttle = false;
  const foreign = { ...theirs("9101"), campaign_id: "72" };
  const calls = adsGraph({ "1001": [{ ...ours("9001"), campaign_id: "71" }, foreign] }, ({ url }) => {
    if (url.pathname.endsWith("/act_1001")) return { body: { account_id: "1001", currency: "USD", timezone_name: "UTC" } };
    if (url.pathname.endsWith("/9001")) return { body: {
      id: "9001", account_id: "1001", adset_id: "12", campaign_id: "71", effective_status: "ACTIVE",
      campaign: { id: "71", objective: "OUTCOME_ENGAGEMENT" },
      adset: { id: "12", campaign_id: wrong ? "72" : "71", daily_budget: "500", targeting: {
        age_min: 25, publisher_platforms: ["facebook", "instagram"], custom_audiences: [{ name: "SECRET" }],
        geo_locations: { cities: [{ name: "Amman" }] },
      } },
    } };
    if (!url.pathname.endsWith("/insights")) return;
    if (url.searchParams.has("time_increment")) return { body: { data: rows } };
    if (throttle && url.searchParams.has("breakdowns")) return { status: 429, body: { error: { code: 4 } } };
    if (!wrong && url.searchParams.has("breakdowns")) {
      const split = { ...rows[0], date_start: "2026-11-27", date_stop: "2026-12-24" };
      return { body: { data: [
        { ...split, spend: "2.773763", publisher_platform: "facebook", impressions: "100", clicks: "20" },
        { ...split, spend: "1.226237", publisher_platform: "instagram" },
      ] } };
    }
    return { body: { data: [{ ...rows[0], ad_id: wrong ? "9101" : "9001", date_start: "2026-11-27",
      date_stop: "2026-12-24", spend: "4.00", impressions: "100", reach: "65", frequency: "1.538462",
      clicks: "20", publisher_platform: "facebook", video_play_actions: [{ value: "18" }] }] } };
  });
  await s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId });
  const [account] = await s.t.run(ctx => ctx.db.query("metaAdAccounts").collect());
  const sync = () => s.t.action(internal.ads.metaSpend.syncAccount, { orgId, accountId: account._id });
  const read = async () => (await s.owner.query(api.ads.metaSpend.dashboardSpend, { orgId }))[0].report?.campaigns[0];
  expect(await sync()).toBe(true);
  const campaign = await read();
  expect(campaign).toMatchObject({ spendMinor: 400, ads: [{ adId: "9001", spendMinor: 400,
    metrics: { reach: 65, impressions: 100, clicks: 20, frequency: 1.538462, video_play_actions: 18 },
    events: { "onsite_conversion.messaging_conversation_started_7d": 2 },
    settings: { set_daily_budget: "500", cities: "Amman", age_min: "25", effective_status: "ACTIVE" },
    platforms: [{ name: "facebook", spendMinor: 277, impressions: 100, clicks: 20, starts: 2 },
      { name: "instagram", spendMinor: 123 }] }] });
  expect(JSON.stringify(campaign)).not.toContain("SECRET");
  expect(calls.some(c => c.url.href.includes("9101"))).toBe(false);
  foreign.campaign_id = "71";
  vi.setSystemTime(moment + 500);
  expect(await sync()).toBe(true);
  expect((await read())?.ads?.[0]).toMatchObject({ settings: {}, metrics: { reach: 65 } });
  expect((await read())?.ads?.[0].settings).toEqual({});
  foreign.campaign_id = "72";
  throttle = true;
  vi.setSystemTime(moment + 1000);
  expect(await sync()).toBe(true);
  expect(calls.at(-1)?.url.searchParams.get("breakdowns")).toBe("publisher_platform");
  expect((await read())?.ads).toBeUndefined();
  throttle = false;
  wrong = true;
  vi.setSystemTime(moment + 2000);
  expect(await sync()).toBe(true);
  expect((await read())?.ads?.[0]).toEqual({ adId: "9001", metaCampaignId: "71", spendMinor: 400,
    settings: {}, metrics: {}, events: {}, platforms: [] });
});
