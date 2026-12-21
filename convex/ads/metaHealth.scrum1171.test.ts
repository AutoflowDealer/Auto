import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import crons from "../crons";
import {
  MASTER_KEY,
  OTHER_MASTER_KEY,
  SYNTHETIC_TOKEN,
  acct,
  captureConsole,
  dumpEverything,
  granted,
  healthyGraph,
  mockGraph,
  newHarness,
  seedOrg,
  type GraphHandler,
  type Harness,
} from "../../test-utils/metaAdsFixtures";

// SCRUM-1171 S2 (I6, I7, design attack A4 and A6): connection health is truthful, generation-fenced
// and never erases history. The Graph API is mocked; the harness cannot prove real concurrency, so the
// fence tests interleave deterministically from inside the fetch mock instead.

const modules = Object.fromEntries(
  Object.entries(import.meta.glob("../**/*.*s")).map(([key, load]) => [key.startsWith("./") ? `../ads/${key.slice(2)}` : key, load])
);

const ACCOUNTS = [acct("1001", "Bloom Main"), acct("1002", "Bloom Used", "JOD")];
let logged: string[] = [];

beforeEach(() => {
  logged = [];
  captureConsole(logged);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function connected() {
  const t = newHarness(modules);
  const orgId = await seedOrg(t, "ads_owner");
  vi.stubEnv("META_ADS_PILOT_ORG_IDS", orgId);
  vi.stubEnv("META_ADS_ENCRYPTION_KEY", MASTER_KEY);
  const owner = t.withIdentity({ subject: "ads_owner" });
  mockGraph(healthyGraph(ACCOUNTS));
  const { generation } = await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
  await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "1002"] });
  // History the S3 sync will own: it must survive every health outcome.
  await t.run(async (ctx) => {
    const accounts = await ctx.db.query("metaAdAccounts").collect();
    for (const a of accounts) await ctx.db.patch(a._id, { lastSpendSyncAt: 1_000, lastLeadsSyncAt: 2_000 });
    const main = accounts.find((a) => a.metaAccountId === "1001")!;
    const campaignId = await ctx.db.insert("adCampaigns", {
      orgId, accountId: main._id, metaCampaignId: "c1", name: "Camp", status: "ACTIVE", createdAt: 1, updatedAt: 1,
    });
    await ctx.db.insert("adInsightsDaily", {
      orgId, accountId: main._id, campaignId, date: "2026-12-01", spendMinor: 12345, currency: "USD", metaLeads: 7, fetchedAt: 5,
    });
  });
  return { t, orgId, owner, generation };
}

async function history(t: Harness) {
  return await t.run(async (ctx) => ({
    campaigns: await ctx.db.query("adCampaigns").collect(),
    insights: await ctx.db.query("adInsightsDaily").collect(),
    clocks: (await ctx.db.query("metaAdAccounts").collect())
      .map((a) => [a.metaAccountId, a.lastSpendSyncAt, a.lastLeadsSyncAt])
      .sort(),
  }));
}

async function connection(t: Harness) {
  return await t.run((ctx) => ctx.db.query("metaAdConnections").unique());
}

async function accountStates(t: Harness) {
  const rows = await t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
  return Object.fromEntries(rows.map((a) => [a.metaAccountId, `${a.status}${a.reasonCode ? `/${a.reasonCode}` : ""}`]));
}

const runCheck = (t: Harness, orgId: Id<"organizations">) => t.action(internal.ads.metaHealth.healthCheckOrg, { orgId });

function adAccountsReply(reply: { status?: number; body: unknown } | "throw"): GraphHandler {
  return (call) => (call.url.pathname.endsWith("/me/adaccounts") ? reply : { body: granted("ads_read") });
}

describe("health transitions (I7, A6)", () => {
  test.each([
    ["code 190 is lost", { status: 400, body: { error: { code: 190, message: "x" } } }, "lost", "token_invalid", "lost/token_invalid"],
    ["code 102 with an invalid-session subcode is lost", { status: 400, body: { error: { code: 102, error_subcode: 463 } } }, "lost", "session_invalid", "lost/session_invalid"],
  ] as const)("%s: connection and accounts both move, history stays", async (_label, reply, status, reasonCode, accountState) => {
    const { t, orgId } = await connected();
    const before = await history(t);
    mockGraph(adAccountsReply(reply));
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: true });
    expect(await connection(t)).toMatchObject({ status, reasonCode });
    expect(await accountStates(t)).toEqual({ "1001": accountState, "1002": accountState });
    expect(await history(t)).toEqual(before);
  });

  test.each([
    ["102 without a session subcode", { status: 400, body: { error: { code: 102 } } }, "malformed"],
    ["102 with an unrelated subcode", { status: 400, body: { error: { code: 102, error_subcode: 1 } } }, "malformed"],
    ["a 500 reply", { status: 500, body: { error: { message: "boom" } } }, "transient"],
    ["a 503 reply with no JSON", { status: 503, body: "gateway" }, "transient"],
    ["a 429 reply", { status: 429, body: {} }, "throttled"],
    ["throttle code 4", { status: 400, body: { error: { code: 4 } } }, "throttled"],
    ["throttle code 17", { status: 400, body: { error: { code: 17 } } }, "throttled"],
    ["a 200 reply that is not an object", { body: "not-an-object" }, "malformed"],
    ["a 200 reply without data", { body: { nope: true } }, "malformed"],
    ["a row missing its currency", { body: { data: [{ account_id: "1001", name: "n", account_status: 1 }] } }, "malformed"],
    ["a transport failure", "throw", "transient"],
  ] as const)("%s is failed, never lost: accounts and history are untouched", async (_label, reply, reasonCode) => {
    const { t, orgId } = await connected();
    const before = await history(t);
    mockGraph(adAccountsReply(reply));
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed", reasonCode });
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
    expect(await history(t)).toEqual(before);
  });

  test("an incomplete enumeration (page bound reached) is failed/incomplete and changes no account, even one absent from the pages read", async () => {
    const { t, orgId } = await connected();
    let page = 0;
    mockGraph((call) => {
      if (call.url.pathname.endsWith("/me/permissions")) return { body: granted("ads_read") };
      page += 1;
      return { body: { data: [acct("1001")], paging: { next: `https://graph.facebook.com/v25.0/me/adaccounts?after=p${page}` } } };
    });
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed", reasonCode: "incomplete" });
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
  });

  test("a complete multi-page enumeration keeps an account found on the second page healthy and records Meta's account_status", async () => {
    const { t, orgId } = await connected();
    mockGraph((call) => {
      if (call.url.pathname.endsWith("/me/permissions")) return { body: granted("ads_read") };
      if (call.url.searchParams.get("after") === "p2") return { body: { data: [acct("1002", "Bloom Used", "JOD", 2)] } };
      return { body: { data: [acct("1001")], paging: { next: "https://graph.facebook.com/v25.0/me/adaccounts?after=p2" } } };
    });
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "healthy" });
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
    const rows = await t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
    expect(rows.find((a) => a.metaAccountId === "1002")?.metaAccountStatus).toBe(2);
  });

  test("an account missing from a COMPLETE enumeration becomes lost/account_unavailable and comes back when it reappears; history stays", async () => {
    const { t, orgId } = await connected();
    const before = await history(t);
    mockGraph(healthyGraph([acct("1001")]));
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "healthy" });
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "lost/account_unavailable" });
    expect(await history(t)).toEqual(before);
    mockGraph(healthyGraph(ACCOUNTS));
    await runCheck(t, orgId);
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
  });

  test("a deselected account stays deselected through health results", async () => {
    const { t, orgId, owner, generation } = await connected();
    await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001"] });
    mockGraph(healthyGraph(ACCOUNTS));
    await runCheck(t, orgId);
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "lost/deselected" });
    mockGraph(adAccountsReply({ status: 400, body: { error: { code: 190 } } }));
    await runCheck(t, orgId);
    expect(await accountStates(t)).toEqual({ "1001": "lost/token_invalid", "1002": "lost/deselected" });
  });

  test("a failed check recovers to healthy on the next good one, and lastCheckedAt moves each time", async () => {
    const { t, orgId } = await connected();
    mockGraph(adAccountsReply({ status: 500, body: {} }));
    await runCheck(t, orgId);
    const failed = await connection(t);
    expect(failed?.status).toBe("failed");
    await new Promise((resolve) => setTimeout(resolve, 5));
    mockGraph(healthyGraph(ACCOUNTS));
    await runCheck(t, orgId);
    const healed = await connection(t);
    expect(healed).toMatchObject({ status: "healthy" });
    expect(healed?.reasonCode).toBeUndefined();
    expect(healed!.lastCheckedAt!).toBeGreaterThan(failed!.lastCheckedAt!);
  });

  test("a missing or wrong master key is failed (our fault), never lost, and Meta is not called", async () => {
    const { t, orgId } = await connected();
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    vi.stubEnv("META_ADS_ENCRYPTION_KEY", OTHER_MASTER_KEY);
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed", reasonCode: "decrypt_failed" });
    vi.stubEnv("META_ADS_ENCRYPTION_KEY", "");
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed", reasonCode: "not_configured" });
    expect(calls).toHaveLength(0);
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
  });

  test("a lost, disconnected or non-pilot connection is not checked and Meta is not called", async () => {
    const { t, orgId, owner } = await connected();
    mockGraph(adAccountsReply({ status: 400, body: { error: { code: 190 } } }));
    await runCheck(t, orgId);
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    await owner.mutation(api.ads.metaConnection.disconnect, { orgId });
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", "");
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    expect(calls).toHaveLength(0);
  });

  test("no log line or stored row carries the token or the Graph body", async () => {
    const { t, orgId } = await connected();
    mockGraph(adAccountsReply({ status: 500, body: { error: { message: "GRAPH-BODY-LEAK-MARKER" } } }));
    await runCheck(t, orgId);
    mockGraph(adAccountsReply("throw"));
    await runCheck(t, orgId);
    for (const surface of [logged.join("\n"), await dumpEverything(t)]) {
      expect(surface).not.toContain(SYNTHETIC_TOKEN);
      expect(surface).not.toContain("GRAPH-BODY-LEAK-MARKER");
    }
  });
});

describe("generation fence on async results (I6, A4)", () => {
  test("a health result that arrives after a disconnect is dropped and the connection stays disconnected", async () => {
    const { t, orgId, owner } = await connected();
    mockGraph(async (call) => {
      if (call.url.pathname.endsWith("/me/adaccounts")) await owner.mutation(api.ads.metaConnection.disconnect, { orgId });
      return { status: 400, body: { error: { code: 190 } } };
    });
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    const row = await connection(t);
    expect(row).toMatchObject({ status: "disconnected", generation: 2 });
    expect(row?.reasonCode).toBeUndefined();
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
  });

  test("a stale health result cannot change a replacement connection made after it started", async () => {
    const { t, orgId, owner } = await connected();
    let swapped = false;
    mockGraph(async (call) => {
      if (!swapped && call.url.pathname.endsWith("/me/adaccounts")) {
        swapped = true;
        await owner.mutation(api.ads.metaConnection.disconnect, { orgId });
        mockGraph(healthyGraph(ACCOUNTS));
        await owner.action(api.ads.metaConnection.connect, { orgId, token: `${SYNTHETIC_TOKEN}-new` });
      }
      return { status: 400, body: { error: { code: 190 } } };
    });
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    expect(await connection(t)).toMatchObject({ status: "healthy", generation: 3 });
    expect(await accountStates(t)).toEqual({ "1001": "healthy", "1002": "healthy" });
  });

  test("a fresh-generation result still applies", async () => {
    const { t, orgId } = await connected();
    mockGraph(adAccountsReply({ status: 400, body: { error: { code: 190 } } }));
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: true });
    expect(await connection(t)).toMatchObject({ status: "lost", generation: 1 });
  });

  test("recordHealth itself refuses a result for an older generation", async () => {
    const { t, orgId } = await connected();
    await expect(
      t.mutation(internal.ads.metaConnectionInternal.recordHealth, {
        orgId,
        generation: 0,
        outcome: { kind: "lost", reasonCode: "token_invalid" },
      })
    ).resolves.toEqual({ applied: false });
    expect(await connection(t)).toMatchObject({ status: "healthy" });
  });
});

describe("daily cron (I7)", () => {
  test("the cron is registered once, against the internal fan-out action", () => {
    const entries = Object.entries(crons.crons).filter(([name]) => name === "meta-ads-connection-health");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.[1].schedule).toEqual({ type: "cron", cron: "30 3 * * *" });
  });

  test("healthCheckAll visits only live pilot connections, and one org's failure does not stop the next", async () => {
    vi.useFakeTimers();
    const t = newHarness(modules);
    const orgA = await seedOrg(t, "owner_a");
    const orgB = await seedOrg(t, "owner_b");
    const orgC = await seedOrg(t, "owner_c");
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", `${orgA},${orgB}`);
    vi.stubEnv("META_ADS_ENCRYPTION_KEY", MASTER_KEY);
    mockGraph(healthyGraph(ACCOUNTS));
    await t.withIdentity({ subject: "owner_a" }).action(api.ads.metaConnection.connect, { orgId: orgA, token: `${SYNTHETIC_TOKEN}-A` });
    await t.withIdentity({ subject: "owner_b" }).action(api.ads.metaConnection.connect, { orgId: orgB, token: `${SYNTHETIC_TOKEN}-B` });
    // orgC was never connected: it must not be visited. Its row would only exist if connect ran.
    expect(orgC).toBeTruthy();

    const calls = mockGraph((call) => {
      if (call.authorization?.endsWith("-A")) return "throw";
      return call.url.pathname.endsWith("/me/permissions") ? { body: granted("ads_read") } : { body: { data: ACCOUNTS } };
    });
    await expect(t.action(internal.ads.metaHealth.healthCheckAll, {})).resolves.toEqual({ scheduled: 2 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const rows = await t.run((ctx) => ctx.db.query("metaAdConnections").collect());
    const byOrg = new Map(rows.map((r) => [r.orgId, r]));
    expect(byOrg.get(orgA)).toMatchObject({ status: "failed", reasonCode: "transient" });
    expect(byOrg.get(orgB)).toMatchObject({ status: "healthy" });
    expect(calls.some((c) => c.authorization?.endsWith("-B"))).toBe(true);
    expect(logged.join("\n")).not.toContain(SYNTHETIC_TOKEN);
  });
});
