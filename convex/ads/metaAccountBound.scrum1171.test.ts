import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import {
  MASTER_KEY,
  SYNTHETIC_TOKEN,
  acct,
  adsModules,
  captureConsole,
  healthyGraph,
  mockGraph,
  newHarness,
  seedOrg,
} from "../../test-utils/metaAdsFixtures";

// SCRUM-1171 S2: the org's ad account rows stay within what one read returns
// (docs/adr/2026-12-21-scrum1171-s2-meta-ads-token-connection.md, "Accounts").

const modules = adsModules(import.meta.glob("../**/*.*s"));
const LIMIT_TEXT = "This organization has reached the limit of stored ad accounts.";

beforeEach(() => {
  captureConsole([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A healthy connection offering 1001 and 1002, over `history` rows left by earlier selections. */
async function connectedWithHistory(history: number, extraIds: string[] = []) {
  const t = newHarness(modules);
  const orgId = await seedOrg(t, "ads_owner");
  vi.stubEnv("META_ADS_PILOT_ORG_IDS", orgId);
  vi.stubEnv("META_ADS_ENCRYPTION_KEY", MASTER_KEY);
  const owner = t.withIdentity({ subject: "ads_owner" });
  mockGraph(healthyGraph([acct("1001"), acct("1002")]));
  const { generation } = await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
  await t.run(async (ctx) => {
    const ids = [...Array.from({ length: history }, (_, i) => `old-${i}`), ...extraIds];
    for (const metaAccountId of ids) {
      await ctx.db.insert("metaAdAccounts", {
        orgId,
        metaAccountId,
        name: metaAccountId,
        currency: "USD",
        status: "lost",
        reasonCode: "deselected",
        createdAt: 1,
        updatedAt: 1,
      });
    }
  });
  const select = (accountIds: string[]) => owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds });
  const rows = () => t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
  const auditActions = async () => (await t.run((ctx) => ctx.db.query("adminAuditLog").collect())).map((r) => r.action);
  return { select, rows, auditActions };
}

describe("selection keeps the account rows within one read", () => {
  test("at the limit a new account is refused and nothing is written", async () => {
    const { select, rows, auditActions } = await connectedWithHistory(2000);
    const before = await rows();
    await expect(select(["1001"])).rejects.toThrow(LIMIT_TEXT);
    expect(await rows()).toEqual(before);
    expect(await auditActions()).toEqual(["metaAds.connect"]);
  });

  test("at the limit an account that already has a row can still be selected", async () => {
    const { select, rows } = await connectedWithHistory(1999, ["1001"]);
    await expect(select(["1001"])).resolves.toEqual({ selected: 1 });
    expect((await rows()).find((a) => a.metaAccountId === "1001")).toMatchObject({ status: "healthy" });
  });

  test("one row under the limit a new account is accepted", async () => {
    const { select, rows } = await connectedWithHistory(1999);
    await expect(select(["1001"])).resolves.toEqual({ selected: 1 });
    expect((await rows()).find((a) => a.metaAccountId === "1001")).toMatchObject({ status: "healthy" });
  });
});
