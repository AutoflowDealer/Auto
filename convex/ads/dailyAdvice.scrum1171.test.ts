import { afterEach, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { adsModules } from "../../test-utils/metaAdsFixtures";
import { adsGraph, connectedAdsOrg, ours, OUR_PAGE } from "../../test-utils/metaOwnershipFixtures";
import { campaignSignals, dailyPicks } from "./adSignals";
import { evidenceFor } from "./dailyAdvice";
import { explain, writingRequest } from "./adExplanation";

const modules = adsModules(import.meta.glob("../**/*.*s"));
const window = { since: "2026-11-28", until: "2026-12-25" };
const bloom = [[8501, 6], [8483, 4], [8469, 2], [5577, 15], [2557, 3]].map(([spendMinor, conversations], i) => ({
  id: String(i + 11) as Id<"adCampaigns">, spendMinor, conversations, attribution: null,
}));
const picks = dailyPicks(campaignSignals(bloom, new Map(), window));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("weighted paid-campaign benchmark, minimum sample and missing starts", () => {
  expect(picks).toMatchObject([
    { campaignId: "13", kind: "expensive", value: 4235, average: 1120, count: 2 },
    { campaignId: "14", kind: "efficient", value: 372, average: 1120, count: 15 },
  ]);
  const idle = { ...bloom[0], spendMinor: 0, conversations: 0 };
  expect(dailyPicks(campaignSignals([...bloom, idle], new Map(), window))).toEqual(picks);
  expect(campaignSignals(bloom.slice(0, 3), new Map(), window)).toEqual([]);
  expect(campaignSignals([...bloom, { ...bloom[0], conversations: null }], new Map(), window)).toEqual([]);
  expect(campaignSignals(bloom.map(row => ({ ...row, conversations: 10, spendMinor: 3000 })), new Map(), window)).toEqual([]);
});

test("CRM comparisons use only tracked spend and dates, preferring qualification over conversation signals", () => {
  const rows = bloom.map((row, i) => ({ ...row, attribution: { since: "2026-12-12", leads: 12, qualified: [0, 3, 8, 10, 4][i] } }));
  const spend = new Map(rows.map((row, i) => [row.id, i === 1 ? 9000 : 1000]));
  const selected = dailyPicks(campaignSignals(rows, spend, window));
  expect(selected).toMatchObject([
    { kind: "qualifiedCost", value: 3000, average: 520, since: "2026-12-12" },
    { kind: "qualification", value: 0, average: 417, since: "2026-12-12" },
    { kind: "expensive", since: window.since },
  ]);
  expect(new Set(selected.map(s => s.campaignId)).size).toBe(3);
});

test("AI never compares an incomplete CRM cohort with full-window delivery", () => {
  const since = "2026-12-18";
  const campaign = { ...bloom[2], ads: undefined, attribution: {
    since, leads: 5, qualified: 1, qualificationRate: 20, sales: null, costPerSaleMinor: null, costPerQualifiedMinor: 200,
  } };
  const reports = [{ report: { ...window, campaigns: [campaign] } }];
  expect(evidenceFor(reports, { ...picks[0], kind: "qualification", since })).toEqual({ leads: 5, qualified: 1 });
  expect(evidenceFor(reports, picks[0])).toEqual({ conversations: 2 });
});

test.each([
  ["expensive", "model", "model", "طراز"],
  ["efficient", "appointment", "test drive", "تجربة القيادة"],
  ["qualification", "appointment", "test drive", "تجربة القيادة"],
  ["qualifiedCost", "quote", "quote", "عرض سعر"],
] as const)("keeps %s checks aligned with the assigned experiment", (kind, expected, en, ar) => {
  const items = [{ ...picks[0], kind }];
  const [request] = JSON.parse(writingRequest(items).user);
  expect(request.experiment).toBe(expected);
  for (const text of request.vocabulary.en.check) expect(text).toContain(en);
  for (const text of request.vocabulary.ar.check) expect(text).toContain(ar);
  expect(explain(items, modelText(items))?.[0].experiment).toBe(expected);
});

function modelText(items = picks) {
  return JSON.stringify(Object.fromEntries(items.map(({ kind }) => {
    const { vocabulary, experiment } = JSON.parse(writingRequest(items).user).find((s: { kind: string }) => s.kind === kind);
    const copy = (v: { why: string[]; check: string[] }) => ({ why: v.why[0], check: v.check[0], review: "Spend $9000" });
    return [kind, { experiment, en: copy(vocabulary.en), ar: copy(vocabulary.ar) }];
  })));
}

test("rejects invalid output, retains only grounded bilingual sentences and never sends raw evidence", () => {
  expect(explain(picks, "{}")).toBeNull();
  expect(explain(picks, "not json")).toBeNull();
  const items = explain(picks, modelText());
  expect(items?.[0].experiment).toBe("model");
  expect(explain(picks, modelText().replace("model", "unverified"))).toBeNull();
  expect(items?.[0].copy?.ar).toContain("تكلفة");
  expect(items?.[0].copy?.en).not.toContain("9000");
  expect(writingRequest(picks).user).not.toMatch(/campaignId|4235|2026-/);
});

test("local 08:00 gate, daily claim, one retry, fenced completion and read-time withdrawal", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const morning = Date.UTC(2026, 11, 26, 5);
  vi.setSystemTime(morning - 1000);
  const { t, orgId, owner, otherOwner } = await connectedAdsOrg(modules);
  await owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId, pageId: OUR_PAGE });
  const ads = bloom.map(({ id }) => ({ ...ours("90" + id), campaign_id: id }));
  adsGraph({ "1001": ads }, ({ url }) => {
    if (url.pathname.endsWith("/act_1001")) return { body: { account_id: "1001", currency: "USD", timezone_name: "UTC" } };
    if (url.pathname.endsWith("/insights")) return { body: { data: bloom.map(row => ({
      account_id: "1001", account_currency: "USD", ad_id: "90" + row.id, campaign_id: row.id,
      campaign_name: "Private name", date_start: window.until, date_stop: window.until,
      spend: (row.spendMinor / 100).toFixed(2),
      actions: [{ action_type: "onsite_conversion.messaging_conversation_started_7d", value: String(row.conversations) }],
    })) } };
  });
  await owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId });
  const [account] = await t.run(ctx => ctx.db.query("metaAdAccounts").collect());
  expect(await t.action(internal.ads.metaSpend.syncAccount, { orgId, accountId: account._id })).toBe(true);
  const claim = () => t.mutation(internal.ads.dailyAdvice.claim, { orgId });
  const read = async () => (await owner.query(api.ads.metaSpend.dashboardSpend, { orgId }))[0].advice;
  await expect(otherOwner.query(api.ads.metaSpend.dashboardSpend, { orgId })).rejects.toThrow();
  expect(await read()).toBeNull();
  const switchId = await t.run(async ctx => {
    const [actor] = await ctx.db.query("users").take(1);
    const fields = { updatedAt: Date.now(), updatedBy: actor._id, draftsEnabled: true };
    await ctx.db.insert("aiSettings", fields);
    await ctx.db.insert("aiProviderKeys", { provider: "anthropic", ciphertext: "sealed", iv: "iv", last4: "test",
      keyVersion: 1, setAt: Date.now(), setBy: actor._id });
    return ctx.db.insert("aiOrgSettings", { orgId, ...fields });
  });
  expect(await claim()).toBeNull();
  const manual = (manualDay: string) => t.mutation(internal.ads.dailyAdvice.claim, { orgId, manualDay });
  expect(await manual("2026-12-25")).toBeNull();
  expect(await manual("2026-12-27")).toBeNull();
  const first = await manual("2026-12-26");
  expect(await manual("2026-12-26")).toBeNull();
  vi.setSystemTime(morning);
  expect(first?.items).toHaveLength(2);
  expect(first?.evidence.map(row => row.conversations)).toEqual([2, 15]);
  expect(await claim()).toBeNull();
  expect(await read()).toHaveLength(2);
  vi.setSystemTime(morning + 3600_000);
  const next = await claim();
  const finish = (startedAt: number) => t.mutation(internal.ads.dailyAdvice.finish, { orgId, startedAt, text: modelText() });
  expect(await finish(first?.startedAt ?? 0)).toBe(false);
  expect(await finish(next?.startedAt ?? 0)).toBe(true);
  expect(await manual("2026-12-26")).toBeNull();
  expect((await read())?.[0].copy?.ar).toContain("تكلفة");
  expect(await claim()).toBeNull();
  await t.run(ctx => ctx.db.patch(switchId, { draftsEnabled: false }));
  expect(await read()).toBeNull();
  await t.run(async ctx => {
    await ctx.db.patch(switchId, { draftsEnabled: true });
    await ctx.db.patch(account._id, { status: "failed" });
  });
  expect(await read()).toEqual([]);
  vi.setSystemTime(Date.UTC(2026, 11, 26, 21));
  expect(await claim()).toBeNull();
  const connections = await t.run(ctx => ctx.db.query("metaAdConnections").take(2));
  const expired = connections.find(row => row.orgId === orgId);
  expect(expired).toBeDefined();
  expect(expired?.dailyAdvice).toBeUndefined();
});
