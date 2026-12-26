import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { conversationStarts, sumConversations } from "./metaSpendData";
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
