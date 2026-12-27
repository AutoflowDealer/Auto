import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { SYNTHETIC_TOKEN, acct, adsModules, healthyGraph, mockGraph, setupAdsOrgs } from "../../test-utils/metaAdsFixtures";

// SCRUM-1171 S3a: Meta's error codes (docs/adr/2026-12-25-scrum1171-s3-ad-ownership.md). 10 and 200-299 mean
// access is missing; 1, 2, 341, 368 and 80014 are temporary. Both groups used to read as a malformed answer.

const modules = adsModules(import.meta.glob("../**/*.*s"));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function healthAfter(status: number, code: number) {
  const { t, orgId, owner } = await setupAdsOrgs(modules);
  mockGraph(healthyGraph([acct("1001")]));
  const { generation } = await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
  await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001"] });
  mockGraph(() => ({ status, body: { error: { code } } }));
  await t.action(internal.ads.metaHealth.healthCheckOrg, { orgId });
  const connection = await t.run((ctx) => ctx.db.query("metaAdConnections").unique());
  return [connection?.status, connection?.reasonCode];
}

describe("account list error codes", () => {
  test.each([10, 200, 270, 299])("code %i on the account list is missing access", async (code) => {
    expect(await healthAfter(400, code)).toEqual(["lost", "access_missing"]);
  });

  test.each([
    [1, 400, "transient"],
    [2, 500, "transient"],
    [341, 400, "throttled"],
    [368, 400, "throttled"],
    [80014, 400, "throttled"],
  ])("code %i (HTTP %i) is temporary: failed, %s", async (code, status, reasonCode) => {
    expect(await healthAfter(status, code)).toEqual(["failed", reasonCode]);
  });

  test.each([199, 300])("code %i stays a malformed answer", async (code) => {
    expect(await healthAfter(400, code)).toEqual(["failed", "malformed"]);
  });

  // 100 is Meta refusing a parameter or field: our request is wrong, not their answer.
  test.each([400, 500])("code 100 (HTTP %i) says our request was refused, and never loses the connection", async (status) => {
    expect(await healthAfter(status, 100)).toEqual(["failed", "request_refused"]);
  });
});
