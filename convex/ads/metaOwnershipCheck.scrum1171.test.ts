import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { ADS_VIEWER, SYNTHETIC_TOKEN, addMember, adsModules, captureConsole, dumpEverything, setupAdsOrgs } from "../../test-utils/metaAdsFixtures";
import {
  CANARY,
  MIXED_ADS,
  OUR_PAGE,
  THEIR_PAGE,
  ad,
  adsGraph,
  connectedAdsOrg,
  ours,
  theirs,
} from "../../test-utils/metaOwnershipFixtures";

// SCRUM-1171 S3a: the owner-run ownership check of the selected ad accounts
// (docs/adr/2026-12-25-scrum1171-s3-ad-ownership.md). Every id and name is invented.

const modules = adsModules(import.meta.glob("../**/*.*s"));

const NOW = Date.UTC(2026, 11, 25, 12);
const MINUTE = 60_000;

let logged: string[] = [];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  logged = [];
  captureConsole(logged);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

type Setup = Awaited<ReturnType<typeof connectedAdsOrg>>;

async function confirmed(accountIds: string[] = ["1001"]): Promise<Setup> {
  const s = await connectedAdsOrg(modules, accountIds);
  await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE });
  return s;
}

const check = (s: Setup) => s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId });
const status = (s: Setup) => s.owner.query(api.ads.metaConnection.getConnectionStatus, { orgId: s.orgId });
const accountRows = (s: Setup) =>
  s.t.run(async (ctx) => (await ctx.db.query("metaAdAccounts").collect()).filter((row) => row.orgId === s.orgId));
const firstAccount = async (s: Setup) => (await accountRows(s)).find((row) => row.metaAccountId === "1001");
const later = () => vi.setSystemTime(Date.now() + 11 * MINUTE);

describe("who may run the check", () => {
  test("a non-owner role is refused and no ad is read", async () => {
    const s = await confirmed();
    await addMember(s.t, s.orgId, "ads_viewer", ADS_VIEWER);
    const calls = adsGraph({ "1001": [ours("9001")] });
    await expect(
      s.t.withIdentity({ subject: "ads_viewer" }).action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId })
    ).rejects.toThrow(/Only the organization owner/);
    expect(calls).toHaveLength(0);
    expect((await firstAccount(s))?.ownershipCheck).toBeUndefined();
  });

  test("another organization's owner and a signed-out caller are refused", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [ours("9001")] });
    await expect(s.otherOwner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId })).rejects.toThrow();
    await expect(s.t.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: s.orgId })).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });

  test("an organization outside the pilot is refused", async () => {
    const s = await confirmed();
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", s.otherOrgId);
    const calls = adsGraph({ "1001": [ours("9001")] });
    await expect(check(s)).rejects.toThrow(/not available/);
    expect(calls).toHaveLength(0);
  });

  test("it needs a live connection, a confirmed Page and a selected account", async () => {
    const fresh = await setupAdsOrgs(modules);
    const run = () => fresh.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, { orgId: fresh.orgId });
    await expect(run()).rejects.toThrow(/Connect Meta ads/);

    const s = await connectedAdsOrg(modules);
    await expect(check(s)).rejects.toThrow(/Confirm the dealership's Facebook Page/);
    await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE });
    await s.t.run(async (ctx) => {
      const row = await ctx.db.query("metaAdConnections").unique();
      await ctx.db.patch(row!._id, { status: "lost" });
    });
    await expect(check(s)).rejects.toThrow(/Connect Meta ads/);
    await s.t.run(async (ctx) => {
      const row = await ctx.db.query("metaAdConnections").unique();
      await ctx.db.patch(row!._id, { status: "healthy" });
      const account = await ctx.db.query("metaAdAccounts").unique();
      await ctx.db.patch(account!._id, { status: "lost", reasonCode: "deselected" });
    });
    await expect(check(s)).rejects.toThrow(/Select at least one ad account/);
  });
});

describe("what is read and counted", () => {
  test("an owner verifies the ten known IDs using counts only from the chosen account", async () => {
    const s = await confirmed(["1001", "1002"]);
    adsGraph({ "1001": MIXED_ADS, "1002": [ours("9102")] });
    const outcome = await s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, {
      orgId: s.orgId,
      sample: {
        metaAccountId: "1001",
        expectedBloomIds: MIXED_ADS.slice(0, 5).map(({ id }) => id),
        expectedOtherIds: MIXED_ADS.slice(5, 10).map(({ id }) => id),
      },
    });
    expect(outcome).toEqual({
      checked: 2,
      failed: 0,
      dropped: 0,
      sample: {
        expectedBloom: { ours: 5, not_ours: 0, unknown: 0, missing: 0 },
        expectedOther: { ours: 0, not_ours: 5, unknown: 0, missing: 0 },
      },
    });
    expect(JSON.stringify(await dumpEverything(s.t))).not.toContain(CANARY.theirAdId);
  });

  test("unknown and missing sample ads are visible as counts instead of successful matches", async () => {
    const s = await confirmed();
    adsGraph({ "1001": [ad("9001", null), theirs("9101")] });
    const result = await s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, {
      orgId: s.orgId,
      sample: { metaAccountId: "1001", expectedBloomIds: ["9001", "9999"], expectedOtherIds: ["9101"] },
    });
    expect(result.sample).toEqual({
      expectedBloom: { ours: 0, not_ours: 0, unknown: 1, missing: 1 },
      expectedOther: { ours: 0, not_ours: 1, unknown: 0, missing: 0 },
    });
  });

  test("an ID cannot count toward both groups in an ownership sample", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [ours("9001")] });
    await expect(s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, {
      orgId: s.orgId,
      sample: { metaAccountId: "1001", expectedBloomIds: ["9001"], expectedOtherIds: ["9001"] },
    })).rejects.toThrow(/each verification ad ID only once/);
    expect(calls).toHaveLength(0);
  });

  test.each([
    { change: "the owner disconnects", checked: 1, dropped: 1 },
    { change: "the sampled account is deselected", checked: 2, dropped: 0 },
  ])("a sample is suppressed when $change later in the same run", async ({ change, checked, dropped }) => {
    const s = await confirmed(["1001", "1002"]);
    adsGraph({ "1001": [ours("9001")], "1002": [ours("9002")] }, async ({ url }) => {
      if (url.pathname.endsWith("/act_1002/ads")) {
        if (change === "the owner disconnects") {
          await s.owner.mutation(api.ads.metaConnection.disconnect, { orgId: s.orgId });
        } else {
          await s.owner.mutation(api.ads.metaConnection.selectAccounts, { orgId: s.orgId, generation: 1, accountIds: ["1002"] });
        }
      }
      return undefined;
    });
    await expect(s.owner.action(api.ads.metaOwnershipCheck.checkAdOwnership, {
      orgId: s.orgId,
      sample: { metaAccountId: "1001", expectedBloomIds: ["9001"], expectedOtherIds: [] },
    })).resolves.toEqual({ checked, failed: 0, dropped });
  });

  test("five ads are ours, five are not, a partner ad and a signal-less ad are unknown", async () => {
    const s = await confirmed();
    adsGraph({ "1001": MIXED_ADS });
    await expect(check(s)).resolves.toEqual({ checked: 1, failed: 0, dropped: 0 });
    expect((await firstAccount(s))?.ownershipCheck).toEqual({
      oursCount: 5,
      notOursCount: 5,
      unknownCount: 2,
      unknownAdIds: ["9201", "9202"],
      checkedAt: NOW,
      generation: 1,
      identityVersion: 1,
    });
  });

  test("only ids and identity fields are asked for, with GET, every listable status and the token in the header", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": MIXED_ADS });
    await check(s);
    expect(calls.map((c) => c.url.pathname)).toEqual(["/v25.0/act_1001/ads"]);
    const [{ url, method, authorization }] = calls;
    expect(method).toBe("GET");
    expect(authorization).toBe(`Bearer ${SYNTHETIC_TOKEN}`);
    expect(url.toString()).not.toContain(SYNTHETIC_TOKEN);
    expect(url.searchParams.get("limit")).toBe("100");
    expect(url.searchParams.get("fields")).toBe(
      "id,creative{actor_id,effective_object_story_id,instagram_user_id,branded_content,branded_content_sponsor_page_id," +
        "facebook_branded_content}"
    );
    expect(JSON.parse(url.searchParams.get("effective_status") ?? "[]").sort()).toEqual(
      [
        "ACTIVE",
        "ADSET_PAUSED",
        "ARCHIVED",
        "CAMPAIGN_PAUSED",
        "DISAPPROVED",
        "IN_PROCESS",
        "PAUSED",
        "PENDING_BILLING_INFO",
        "PENDING_REVIEW",
        "PREAPPROVED",
        "WITH_ISSUES",
      ]
    );
  });

  test("nothing about another business's ad reaches a row, a log, the audit trail, a result or the status", async () => {
    const s = await confirmed();
    adsGraph({ "1001": MIXED_ADS });
    const result = await check(s);
    const seen = JSON.stringify([await dumpEverything(s.t), logged, result, await status(s)]);
    for (const value of [CANARY.name, CANARY.body, CANARY.page, CANARY.theirAdId, THEIR_PAGE, "12.345", SYNTHETIC_TOKEN]) {
      expect(seen).not.toContain(value);
    }
  });

  test("an unknown ad is kept as its number only, and the list is bounded while the count is true", async () => {
    const s = await confirmed();
    const unknowns = Array.from({ length: 130 }, (_, i) => ad(String(5000 + i), {}));
    adsGraph({ "1001": [...unknowns, ...unknowns.slice(0, 3)] });
    await check(s);
    const stored = (await firstAccount(s))?.ownershipCheck;
    expect(stored?.unknownCount).toBe(130);
    expect(stored?.unknownAdIds).toHaveLength(100); // guardrail-4-fixture: the stored bound, with 130 rows seeded above
    expect(stored?.unknownAdIds[0]).toBe("5000");
  });

  test("an ad listed twice with different identity is counted once, as unknown", async () => {
    const s = await confirmed();
    adsGraph({ "1001": [ours("9001"), theirs("9001")] });
    await check(s);
    expect((await firstAccount(s))?.ownershipCheck).toMatchObject({ oursCount: 0, notOursCount: 0, unknownCount: 1 });
  });

  test("an account with no ads at all is a real, complete read: Meta answered an empty last page, so zero is stored", async () => {
    const s = await confirmed();
    adsGraph({ "1001": [] });
    await expect(check(s)).resolves.toEqual({ checked: 1, failed: 0, dropped: 0 });
    expect((await firstAccount(s))?.ownershipCheck).toMatchObject({ oursCount: 0, notOursCount: 0, unknownCount: 0, unknownAdIds: [] });
  });

  test("each selected account is checked on its own; a deselected one is not read", async () => {
    const s = await confirmed(["1001", "1002"]);
    await s.owner.mutation(api.ads.metaConnection.selectAccounts, { orgId: s.orgId, generation: 1, accountIds: ["1001"] });
    const calls = adsGraph({ "1001": [ours("9001")], "1002": [ours("9002")] });
    await expect(check(s)).resolves.toEqual({ checked: 1, failed: 0, dropped: 0 });
    expect(calls.map((c) => c.url.pathname)).toEqual(["/v25.0/act_1001/ads"]);
  });
});

describe("paging", () => {
  const next = (cursor: string) => `https://graph.facebook.com/v25.0/act_1001/ads?after=${cursor}&access_token=LEAKED`;

  test("an unversioned next link supplies only the cursor to the pinned ownership request", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [] }, ({ url }) => {
      if (url.searchParams.get("after") === "p2") return { body: { data: [ours("9002")] } };
      return {
        body: {
          data: [ours("9001")],
          paging: { next: "https://graph.facebook.com/act_1001/ads?after=p2&fields=name&limit=1&access_token=LEAKED" },
        },
      };
    });

    await expect(check(s)).resolves.toEqual({ checked: 1, failed: 0, dropped: 0 });
    const [first, second] = calls.map(({ url }) => url);
    expect(second?.pathname).toBe(first?.pathname);
    expect(second?.searchParams.get("fields")).toBe(first?.searchParams.get("fields"));
    expect(second?.searchParams.get("effective_status")).toBe(first?.searchParams.get("effective_status"));
    expect(second?.searchParams.get("limit")).toBe(first?.searchParams.get("limit"));
    expect(second?.searchParams.has("access_token")).toBe(false);
    expect((await firstAccount(s))?.ownershipCheck).toMatchObject({ oursCount: 2 });
  });

  test("an empty page with a next link is not the end", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [] }, (call) => {
      if (call.url.searchParams.get("after") === "p2") return { body: { data: [ours("9001")] } };
      return { body: { data: [], paging: { next: next("p2") } } };
    });
    await check(s);
    expect((await firstAccount(s))?.ownershipCheck).toMatchObject({ oursCount: 1 });
    expect(calls.every((c) => !c.url.searchParams.has("access_token"))).toBe(true);
  });

  test.each([
    ["a next link on another origin", { next: "https://evil.example/v25.0/act_1001/ads?after=x" }],
    ["a next link on another edge", { next: "https://graph.facebook.com/v25.0/act_1001/campaigns?after=x" }],
    ["a next link on another account", { next: "https://graph.facebook.com/v25.0/act_1002/ads?after=x" }],
    ["a versionless link on another account", { next: "https://graph.facebook.com/act_1002/ads?after=x" }],
    ["a next link with competing cursors", { next: "https://graph.facebook.com/act_1001/ads?after=x&after=y" }],
    ["a next link that is not text", { next: 7 }],
    ["paging that is not an object", "more"],
  ])("%s fails the account and stores no counts", async (_label, paging) => {
    const s = await confirmed();
    adsGraph({ "1001": [] }, () => ({ body: { data: [ours("9001")], paging } }));
    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 1, dropped: 0 });
    const row = await firstAccount(s);
    expect(row?.ownershipCheck).toBeUndefined();
    expect(row?.ownershipFailure).toMatchObject({ reasonCode: "malformed_paging" });
  });

  test.each([
    ["a row without an id", { creative: {} }],
    ["a row with a non-digit id", { id: "ad-1", creative: {} }],
    ["a row that is not an object", "9001"],
  ])("%s fails the whole read", async (_label, row) => {
    const s = await confirmed();
    adsGraph({ "1001": [] }, () => ({ body: { data: [ours("9001"), row] } }));
    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 1, dropped: 0 });
    expect((await firstAccount(s))?.ownershipFailure).toMatchObject({ reasonCode: "malformed_row" });
  });

  test("disconnecting before the next page stops the Meta read", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [] }, async (call) => {
      if (call.url.searchParams.has("after")) return { body: { data: [] } };
      await s.owner.mutation(api.ads.metaConnection.disconnect, { orgId: s.orgId });
      return { body: { data: [ours("9001")], paging: { next: next("p2") } } };
    });

    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 0, dropped: 1 });
    expect(calls).toHaveLength(1);
    expect((await firstAccount(s))?.ownershipCheck).toBeUndefined();
  });

  const endless = (pages: number) => {
    let served = 0;
    return adsGraph({ "1001": [] }, () => {
      served += 1;
      return { body: { data: [ours(String(10_000 + served))], paging: served < pages ? { next: next(`p${served}`) } : {} } };
    });
  };

  test("fifty pages are read to the end", async () => {
    const s = await confirmed();
    const calls = endless(50);
    await check(s);
    expect(calls).toHaveLength(50); // guardrail-4-fixture: the reader's page bound, on a list of exactly fifty pages
    expect((await firstAccount(s))?.ownershipCheck).toMatchObject({ oursCount: 50 });
  });

  test("a fifty-first page makes the read incomplete: no partial count", async () => {
    const s = await confirmed();
    const calls = endless(51);
    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 1, dropped: 0 });
    expect(calls).toHaveLength(50); // guardrail-4-fixture: the reader's page bound, on a list of fifty-one pages
    const row = await firstAccount(s);
    expect(row?.ownershipCheck).toBeUndefined();
    expect(row?.ownershipFailure).toMatchObject({ reasonCode: "incomplete" });
  });

  test("a run that reaches its time budget stops reading and calls the rest incomplete", async () => {
    const s = await confirmed(["1001", "1002"]);
    const calls = adsGraph({ "1001": [], "1002": [] }, () => {
      vi.setSystemTime(Date.now() + 9 * MINUTE);
      return { body: { data: [ours("9001")] } };
    });
    await expect(check(s)).resolves.toEqual({ checked: 1, failed: 1, dropped: 0 });
    expect(calls).toHaveLength(1);
    const second = (await accountRows(s)).find((row) => row.metaAccountId === "1002");
    expect(second?.ownershipFailure).toMatchObject({ reasonCode: "incomplete" });
  });
});

describe("a failed read", () => {
  test("the owner can distinguish an unrecognized HTTP rejection from a malformed success page", async () => {
    const s = await confirmed();
    adsGraph({ "1001": [] }, () => ({ status: 400, body: { error: { code: 99999, message: CANARY.body } } }));
    await check(s);
    expect((await firstAccount(s))?.ownershipFailure).toMatchObject({ reasonCode: "malformed_http" });

    later();
    adsGraph({ "1001": [] }, () => ({ body: { data: { body: CANARY.body } } }));
    await check(s);
    expect((await firstAccount(s))?.ownershipFailure).toMatchObject({ reasonCode: "malformed_data" });
    expect(JSON.stringify([await dumpEverything(s.t), logged])).not.toContain(CANARY.body);
  });

  test.each([
    ["missing access on the account's ads", 403, 200, "access_missing"],
    ["a permission error", 400, 10, "access_missing"],
    ["an invalid token", 401, 190, "token_invalid"],
    ["throttling", 400, 80004, "throttled"],
    ["a server error", 500, 1, "transient"],
    ["a refused field", 400, 100, "request_refused"],
  ])("%s keeps the old result and its date, and leaves the connection alone", async (_label, http, code, reasonCode) => {
    const s = await confirmed();
    adsGraph({ "1001": [ours("9001")] });
    await check(s);
    later();
    adsGraph({ "1001": [] }, () => ({ status: http, body: { error: { code, message: CANARY.body } } }));
    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 1, dropped: 0 });
    const row = await firstAccount(s);
    expect(row?.ownershipCheck).toMatchObject({ oursCount: 1, checkedAt: NOW });
    expect(row?.ownershipFailure).toMatchObject({ reasonCode, at: NOW + 11 * MINUTE });
    expect(row?.status).toBe("healthy");
    const connection = await s.t.run((ctx) => ctx.db.query("metaAdConnections").unique());
    expect(connection).toMatchObject({ status: "healthy" });
    expect(connection?.reasonCode).toBeUndefined();
    expect(JSON.stringify([await dumpEverything(s.t), logged])).not.toContain(CANARY.body);
  });

  test("a later complete read clears the failure", async () => {
    const s = await confirmed();
    adsGraph({ "1001": [] }, () => "throw");
    await check(s);
    later();
    adsGraph({ "1001": [ours("9001")] });
    await check(s);
    const row = await firstAccount(s);
    expect(row?.ownershipFailure).toBeUndefined();
    expect(row?.ownershipCheck).toMatchObject({ oursCount: 1 });
  });

  test("a token that cannot be opened is our failure, with no call to Meta", async () => {
    const s = await confirmed();
    vi.stubEnv("META_ADS_ENCRYPTION_KEY", "");
    const calls = adsGraph({ "1001": [ours("9001")] });
    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 1, dropped: 0 });
    expect(calls).toHaveLength(0);
    expect((await firstAccount(s))?.ownershipFailure).toMatchObject({ reasonCode: "not_configured" });
  });

  test("an account id that is not a number is never put in a URL", async () => {
    const s = await confirmed();
    await s.t.run(async (ctx) => {
      const account = await ctx.db.query("metaAdAccounts").unique();
      await ctx.db.patch(account!._id, { metaAccountId: "1001/../me" });
    });
    const calls = adsGraph({});
    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 1, dropped: 0 });
    expect(calls).toHaveLength(0);
  });
});

describe("the fence: a result is written only if nothing moved", () => {
  async function midCheck(change: (s: Setup) => Promise<unknown>) {
    const s = await confirmed();
    let done = false;
    adsGraph({ "1001": [ours("9001")] }, async () => {
      if (!done) {
        done = true;
        await change(s);
      }
      return undefined;
    });
    const result = await check(s);
    return { s, result, row: await firstAccount(s) };
  }

  test.each<[string, (s: Setup) => Promise<unknown>]>([
    ["the identity changed", (s) => s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: THEIR_PAGE })],
    ["the owner disconnected", (s) => s.owner.mutation(api.ads.metaConnection.disconnect, { orgId: s.orgId })],
    ["the owner reconnected", (s) => s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN })],
    ["the organization left the pilot", async (s) => vi.stubEnv("META_ADS_PILOT_ORG_IDS", s.otherOrgId)],
    ["the organization was suspended", (s) => s.t.run((ctx) => ctx.db.patch(s.orgId, { suspended: true }))],
    [
      "the account was deselected",
      (s) =>
        s.t.run(async (ctx) => {
          const account = await ctx.db.query("metaAdAccounts").unique();
          await ctx.db.patch(account!._id, { status: "lost", reasonCode: "deselected" });
        }),
    ],
  ])("%s while the ads were read, so the result is dropped", async (_label, change) => {
    const { result, row } = await midCheck(change);
    expect(result).toEqual({ checked: 0, failed: 0, dropped: 1 });
    expect(row?.ownershipCheck).toBeUndefined();
    expect(row?.ownershipFailure).toBeUndefined();
  });

  test("a lost token stops further reads and makes previous ownership stale", async () => {
    const s = await confirmed(["1001", "1002"]);
    adsGraph({ "1001": MIXED_ADS, "1002": [ours("9002")] });
    await check(s);
    later();

    const calls = adsGraph({ "1001": [ours("9011")], "1002": [ours("9012")] }, async (call) => {
      if (call.url.pathname.endsWith("/act_1001/ads")) {
        await s.t.mutation(internal.ads.metaConnectionInternal.recordHealth, {
          orgId: s.orgId,
          generation: 1,
          outcome: { kind: "lost", reasonCode: "token_invalid" },
        });
      }
      return undefined;
    });

    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 0, dropped: 2 });
    expect(calls.map(({ url }) => url.pathname)).toEqual([expect.stringMatching(/\/act_1001\/ads$/)]);
    const connection = await status(s);
    expect(connection.accounts.find((account) => account.accountId === "1001")?.ownership).toMatchObject({
      outOfDate: true,
      unknownAdIds: [],
    });
    await expect(
      s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: THEIR_PAGE })
    ).rejects.toThrow(/Connect Meta ads/);
  });

  test("disconnecting during the first account stops reads for remaining accounts", async () => {
    const s = await confirmed(["1001", "1002"]);
    const calls = adsGraph({ "1001": [ours("9001")], "1002": [ours("9002")] }, async (call) => {
      if (call.url.pathname.endsWith("/act_1001/ads")) {
        await s.owner.mutation(api.ads.metaConnection.disconnect, { orgId: s.orgId });
      }
      return undefined;
    });

    await expect(check(s)).resolves.toEqual({ checked: 0, failed: 0, dropped: 2 });
    expect(calls.map(({ url }) => url.pathname)).toEqual([expect.stringMatching(/\/act_1001\/ads$/)]);
  });

  test.each(["foreign", "missing"])("a %s account is neither read nor written through this organization's check", async (kind) => {
    const s = await confirmed();
    const accountId = await s.t.run((ctx) =>
      ctx.db.insert("metaAdAccounts", {
        orgId: s.otherOrgId,
        metaAccountId: "1001",
        name: "Invented other account",
        currency: "JOD",
        status: "healthy",
        createdAt: 1,
        updatedAt: 1,
      })
    );
    if (kind === "missing") await s.t.run((ctx) => ctx.db.delete(accountId));
    const scope = { orgId: s.orgId, accountId, generation: 1, identityVersion: 1 };
    await expect(s.t.query(internal.ads.metaOwnershipInternal.canReadOwnershipPage, scope)).resolves.toBe(false);
    const written = await s.t.mutation(internal.ads.metaOwnershipInternal.recordOwnership, {
      ...scope,
      outcome: { kind: "ok", oursCount: 1, notOursCount: 0, unknownCount: 0, unknownAdIds: [] },
    });
    expect(written).toEqual({ applied: false });
    expect((await s.t.run((ctx) => ctx.db.get(accountId)))?.ownershipCheck).toBeUndefined();
  });
});

describe("the cooldown", () => {
  test("a repeated click is refused without reading, and allowed after ten minutes", async () => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [ours("9001")] });
    await check(s);
    vi.setSystemTime(NOW + 10 * MINUTE - 1);
    await expect(check(s)).rejects.toThrow(/checked a moment ago/);
    expect(calls).toHaveLength(1);
    vi.setSystemTime(NOW + 10 * MINUTE);
    await expect(check(s)).resolves.toMatchObject({ checked: 1 });
  });

  test("a changed identity or a new connection may be checked at once", async () => {
    const s = await confirmed();
    adsGraph({ "1001": [ours("9001")] });
    await check(s);
    await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: THEIR_PAGE });
    await expect(check(s)).resolves.toMatchObject({ checked: 1 });
    await s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN });
    adsGraph({ "1001": [ours("9001")] });
    await expect(check(s)).resolves.toMatchObject({ checked: 1 });
  });
});

describe("what the status query shows", () => {
  async function checked() {
    const s = await confirmed();
    await s.t.run((ctx) =>
      ctx.db.insert("orgSettings", {
        orgId: s.orgId,
        currency: "JOD",
        currencySymbol: "JD",
        enabledPaymentTypes: [],
        facebookPageId: OUR_PAGE,
        facebookPageName: "Invented Motors",
        facebookPageAccessToken: "PAGE-TOKEN-CANARY",
      })
    );
    adsGraph({ "1001": MIXED_ADS });
    await check(s);
    return s;
  }

  test("the owner sees the identity, the prefill, the counts and the unknown numbers", async () => {
    const s = await checked();
    const seen = await status(s);
    expect(seen.identityConfirmed).toBe(true);
    expect(seen.identity).toEqual({ pageId: OUR_PAGE, instagramId: null });
    expect(seen.pagePrefill).toEqual({ pageId: OUR_PAGE, pageName: "Invented Motors" });
    expect(seen.accounts[0].ownership).toEqual({
      oursCount: 5,
      notOursCount: 5,
      unknownCount: 2,
      unknownAdIds: ["9201", "9202"],
      checkedAt: NOW,
      outOfDate: false,
    });
    expect(seen.accounts[0].ownershipFailure).toBeNull();
    expect(JSON.stringify(seen)).not.toContain("PAGE-TOKEN-CANARY");
  });

  test("a viewer of ads performance gets counts, never ids or the prefill", async () => {
    const s = await checked();
    await addMember(s.t, s.orgId, "ads_viewer", ADS_VIEWER);
    const seen = await s.t.withIdentity({ subject: "ads_viewer" }).query(api.ads.metaConnection.getConnectionStatus, { orgId: s.orgId });
    expect(seen.identityConfirmed).toBe(true);
    expect(seen.identity).toBeNull();
    expect(seen.pagePrefill).toBeNull();
    expect(seen.accounts[0].ownership).toMatchObject({ oursCount: 5, notOursCount: 5, unknownCount: 2, unknownAdIds: [] });
    const text = JSON.stringify(seen);
    for (const hidden of [OUR_PAGE, "9201", "9202", "Invented Motors"]) expect(text).not.toContain(hidden);
  });

  test("a member without ads permission, and another organization, read nothing", async () => {
    const s = await checked();
    await addMember(s.t, s.orgId, "no_ads", []);
    const read = api.ads.metaConnection.getConnectionStatus;
    await expect(s.t.withIdentity({ subject: "no_ads" }).query(read, { orgId: s.orgId })).rejects.toThrow(/Missing required permissions/);
    await expect(s.otherOwner.query(read, { orgId: s.orgId })).rejects.toThrow();
    const other = await s.otherOwner.query(read, { orgId: s.otherOrgId });
    expect(other).toMatchObject({ identityConfirmed: false, identity: null, pagePrefill: null, accounts: [] });
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", s.otherOrgId);
    await expect(status(s)).rejects.toThrow(/not available/);
  });

  test.each<[string, (s: Setup) => Promise<unknown>]>([
    ["the identity changed", (s) => s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: THEIR_PAGE })],
    ["the account was reconnected", (s) => s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN })],
    ["the connection was removed", (s) => s.owner.mutation(api.ads.metaConnection.disconnect, { orgId: s.orgId })],
  ])("after %s the result is out of date and its numbers are not listed", async (_label, change) => {
    const s = await checked();
    await change(s);
    const seen = await status(s);
    expect(seen.accounts[0].ownership).toMatchObject({ oursCount: 5, outOfDate: true, unknownAdIds: [], checkedAt: NOW });
  });

  test("a failure is shown with its date beside the earlier result, and not after the identity changes", async () => {
    const s = await checked();
    later();
    adsGraph({ "1001": [] }, () => "throw");
    await check(s);
    const seen = await status(s);
    expect(seen.accounts[0].ownershipFailure).toEqual({ reasonCode: "transient", at: NOW + 11 * MINUTE });
    expect(seen.accounts[0].ownership).toMatchObject({ oursCount: 5, outOfDate: false, checkedAt: NOW });
    await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: THEIR_PAGE });
    expect((await status(s)).accounts[0].ownershipFailure).toBeNull();
  });
});
