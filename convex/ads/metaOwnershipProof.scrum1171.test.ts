import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { adsModules, captureConsole, dumpEverything } from "../../test-utils/metaAdsFixtures";
import { CANARY, MIXED_ADS, OUR_PAGE, ad, adsGraph, connectedAdsOrg, ours, theirs } from "../../test-utils/metaOwnershipFixtures";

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
const firstAccount = (s: Setup) =>
  s.t.run(async (ctx) => (await ctx.db.query("metaAdAccounts").collect()).find((row) =>
    row.orgId === s.orgId && row.metaAccountId === "1001"
  ));
const later = () => vi.setSystemTime(Date.now() + 11 * MINUTE);

describe("owner ownership verification", () => {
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
});

describe("Meta ad response compatibility", () => {
  test.each([
    ["unversioned", ""],
    ["another Graph version", "/v24.0"],
  ])("a next link with %s supplies only the cursor to the pinned ownership request", async (_kind, prefix) => {
    const s = await confirmed();
    const calls = adsGraph({ "1001": [] }, ({ url }) => {
      if (url.searchParams.get("after") === "p2") return { body: { data: [ours("9002")] } };
      return {
        body: {
          data: [ours("9001")],
          paging: {
            cursors: { after: "p2" },
            next: `https://graph.facebook.com${prefix}/act_1001/ads?after=p2&fields=name&limit=1&access_token=LEAKED`,
          },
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
});
