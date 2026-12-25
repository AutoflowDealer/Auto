import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { adsModules } from "../../test-utils/metaAdsFixtures";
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

function spendRow(adId: string, spend: string, date = "2026-12-24") {
  return {
    account_id: "1001", account_currency: "USD", ad_id: adId, campaign_id: "71",
    campaign_name: "Bloom Campaign", date_start: date, date_stop: date, spend,
  };
}

test("publishes only a complete owned-ad snapshot and preserves it on a rejected or partial sync", async () => {
  const s = await connectedAdsOrg(modules, ["1001", "1002"]);
  await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE });
  const lists = { "1001": [ours("9001"), ours("9002"), theirs("9101")], "1002": [] };
  let insights = [spendRow("9001", "0.10"), spendRow("9002", "0.20")];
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
  expect(JSON.parse(dataCalls[0].url.searchParams.get("filtering") ?? "")).toEqual([
    { field: "ad.id", operator: "IN", value: ["9001", "9002"] },
  ]);

  const getReport = async () => (await s.owner.query(api.ads.metaSpend.dashboardSpend, { orgId: s.orgId }))[0];
  await expect(getReport()).resolves.toMatchObject({
    syncFailed: false,
    report: { totalMinor: 30, since: "2026-11-27", until: "2026-12-24", fetchedAt: moment,
      campaigns: [{ name: "Bloom Campaign", spendMinor: 30 }] },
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
  await s.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: s.orgId, firstName: "Fixture", lastName: "Lead" });
    const leadId = await ctx.db.insert("leads", {
      orgId: s.orgId, customerId, source: "Messenger", stage: "LOST",
      adAttribution: { adId: "9002", source: "messenger", capturedAt: Date.now() },
    });
    await ctx.db.insert("leadActivities", { orgId: s.orgId, leadId, action: "STAGE_CHANGED", field: "stage",
      toValue: "TEST_DRIVE", createdAt: Date.now() });
  });
  vi.setSystemTime(Date.UTC(2026, 11, 27, 12));
  insights = [spendRow("9001", "50.00"), spendRow("9001", "12.34", "2026-12-26")];
  await expect(s.t.action(internal.ads.metaSpend.syncAccount, args)).resolves.toBe(true);
  const report = await s.owner.query(api.ads.metaSpend.dashboardSpend, { orgId: s.orgId });
  expect(report[0].report?.campaigns[0]).toMatchObject({ spendMinor: 6234,
    attribution: { since: "2026-12-26", leads: 1, qualified: 1, costPerQualifiedMinor: 1234 } });
});
