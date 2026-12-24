import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { connect, parseConnectRequest } from "./metaConnection";
import { exportedArgsOf } from "../../test-utils/registeredArgs";
import {
  ADS_VIEWER,
  MASTER_KEY,
  SYNTHETIC_TOKEN,
  acct,
  addMember,
  adsModules,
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

// SCRUM-1171 S2 review fixes (docs/adr/2026-12-21-scrum1171-s2-meta-ads-token-connection.md).

const modules = adsModules(import.meta.glob("../**/*.*s"));
const ACCOUNTS = [acct("1001", "Bloom Main"), acct("1002", "Bloom Used", "JOD")];
const GRAPH = "https://graph.facebook.com";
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

async function setup() {
  const t = newHarness(modules);
  const orgId = await seedOrg(t, "ads_owner");
  vi.stubEnv("META_ADS_PILOT_ORG_IDS", orgId);
  vi.stubEnv("META_ADS_ENCRYPTION_KEY", MASTER_KEY);
  return { t, orgId, owner: t.withIdentity({ subject: "ads_owner" }) };
}

async function connected() {
  const s = await setup();
  mockGraph(healthyGraph(ACCOUNTS));
  const { generation } = await s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN });
  return { ...s, generation };
}

const connection = (t: Harness) => t.run((ctx) => ctx.db.query("metaAdConnections").unique());
const accountRows = (t: Harness) => t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
const auditRows = (t: Harness) => t.run((ctx) => ctx.db.query("adminAuditLog").collect());
const runCheck = (t: Harness, orgId: Id<"organizations">) => t.action(internal.ads.metaHealth.healthCheckOrg, { orgId });

/** `/me/permissions` answers from `permissions`, `/me/adaccounts` with the two accounts. */
function graphWithPermissions(permissions: GraphHandler): GraphHandler {
  return (call) => (call.url.pathname.endsWith("/me/permissions") ? permissions(call) : { body: { data: ACCOUNTS } });
}

/** Runs `during` once, in the middle of the next `/me/adaccounts` call, then answers it. */
function graphDuringAccounts(during: () => Promise<unknown>, reply: GraphHandler = healthyGraph(ACCOUNTS)): GraphHandler {
  let done = false;
  return async (call) => {
    if (!done && call.url.pathname.endsWith("/me/adaccounts")) {
      done = true;
      await during();
    }
    return reply(call);
  };
}

describe("connect request parsing never lets the platform print the token (I2)", () => {
  test("the registered args validator is `any` for the whole request", () => {
    expect(exportedArgsOf(connect)).toEqual({ type: "any" });
  });

  test.each([
    ["a missing orgId", () => ({ token: SYNTHETIC_TOKEN })],
    ["an extra field", (orgId: string) => ({ orgId, token: SYNTHETIC_TOKEN, extra: SYNTHETIC_TOKEN })],
    ["a non-string token", (orgId: string) => ({ orgId, token: { nested: SYNTHETIC_TOKEN } })],
    ["a non-string orgId", () => ({ orgId: 7, token: SYNTHETIC_TOKEN })],
    ["a malformed orgId string", () => ({ orgId: `nope-${SYNTHETIC_TOKEN.length}`, token: SYNTHETIC_TOKEN })],
  ])("%s is refused with fixed text and the token appears nowhere", async (_label, request) => {
    const { t, orgId, owner } = await setup();
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    const error = await owner.action(api.ads.metaConnection.connect, request(orgId) as never).then(
      () => null,
      (e: unknown) => e
    );
    expect(String(error)).toMatch(/token format is not valid|unexpected error/);
    expect(`${String(error)} ${JSON.stringify((error as { data?: unknown }).data ?? "")}`).not.toContain(SYNTHETIC_TOKEN);
    expect(logged.join("\n")).not.toContain(SYNTHETIC_TOKEN);
    expect(await dumpEverything(t)).not.toContain(SYNTHETIC_TOKEN);
    expect(calls).toHaveLength(0);
    expect(await connection(t)).toBeNull();
  });

  test("a token pasted into orgId is refused with fixed text before any validator can print it", async () => {
    const { t, owner } = await setup();
    const attempts = [
      () => owner.action(api.ads.metaConnection.connect, { orgId: SYNTHETIC_TOKEN, token: SYNTHETIC_TOKEN }),
      () => owner.query(internal.ads.metaConnectionInternal.authorizeConnect, { orgId: SYNTHETIC_TOKEN }),
    ];
    for (const attempt of attempts) {
      const error = await attempt().then(
        () => null,
        (e: unknown) => e
      );
      expect(`${String(error)} ${JSON.stringify((error as { data?: unknown }).data ?? "")}`).not.toContain(SYNTHETIC_TOKEN);
      expect(String(error)).toMatch(/token format is not valid/);
    }
    expect(logged.join("\n")).not.toContain(SYNTHETIC_TOKEN);
    expect(await connection(t)).toBeNull();
  });

  // The Convex client refuses a non-object request itself, before anything is sent, so the server-side
  // parser is exercised directly for these.
  test.each([
    ["an array", ["org", SYNTHETIC_TOKEN]],
    ["null", null],
    ["a bare string", SYNTHETIC_TOKEN],
    ["an object with a custom prototype", Object.assign(Object.create({ inherited: true }), { orgId: "o", token: SYNTHETIC_TOKEN })],
  ])("the parser refuses %s with fixed text", (_label, request) => {
    expect(() => parseConnectRequest(request)).toThrow("The Meta access token format is not valid.");
  });
});

describe("the permission list is read to its last page (I3)", () => {
  const nextUrl = `${GRAPH}/v25.0/me/permissions?after=p2`;

  test("ads_management that appears only on page 2 refuses the token", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(
      graphWithPermissions((call) =>
        call.url.searchParams.get("after") === "p2"
          ? { body: granted("ads_management") }
          : { body: { ...granted("ads_read"), paging: { next: nextUrl } } }
      )
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/more access than needed/);
    expect(await connection(t)).toBeNull();
  });

  test("a permission list that never ends is incomplete and refuses the token", async () => {
    const { t, orgId, owner } = await setup();
    let page = 0;
    const calls = mockGraph(
      graphWithPermissions(() => {
        page += 1;
        return { body: { ...granted("ads_read"), paging: { next: `${GRAPH}/v25.0/me/permissions?after=p${page}` } } };
      })
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(calls).toHaveLength(10); // guardrail-4-fixture: the reader's page bound, on a list that never ends
    expect(await connection(t)).toBeNull();
  });

  test("a permission page pointing off the Graph origin refuses, and the token is not sent there", async () => {
    const { t, orgId, owner } = await setup();
    const calls = mockGraph(
      graphWithPermissions(() => ({ body: { ...granted("ads_read"), paging: { next: "https://evil.example/v25.0/me/permissions?x=1" } } }))
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(calls.filter((c) => c.url.origin !== GRAPH)).toEqual([]);
    expect(await connection(t)).toBeNull();
  });

  test("an account page pointing off the Graph origin makes no request to it", async () => {
    const { orgId, owner } = await setup();
    const calls = mockGraph((call) =>
      call.url.pathname.endsWith("/me/permissions")
        ? { body: granted("ads_read") }
        : { body: { data: ACCOUNTS, paging: { next: "https://evil.example/v25.0/me/adaccounts" } } }
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(calls.filter((c) => c.url.origin !== GRAPH)).toEqual([]);
  });

  test("a status Meta does not document makes the list malformed, so a write permission cannot hide behind it", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(
      graphWithPermissions((call) =>
        call.url.searchParams.get("after") === "p2"
          ? { body: { data: [{ permission: "ads_management", status: "GRANTED" }] } }
          : { body: { ...granted("ads_read"), paging: { next: nextUrl } } }
      )
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(await connection(t)).toBeNull();
  });

  test("declined and expired are documented statuses and do not refuse the token", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(
      graphWithPermissions(() => ({
        body: {
          data: [
            ...granted("ads_read").data,
            { permission: "ads_management", status: "declined" },
            { permission: "business_management", status: "expired" },
          ],
        },
      }))
    );
    await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
    expect(await connection(t)).toMatchObject({ status: "healthy" });
  });

  test("a permission page pointing to the account edge refuses the token", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph((call) => {
      if (call.url.searchParams.get("after") === "other") return { body: { data: [] } };
      if (!call.url.pathname.endsWith("/me/permissions")) return { body: { data: ACCOUNTS } };
      return { body: { ...granted("ads_read"), paging: { next: `${GRAPH}/v25.0/me/adaccounts?after=other` } } };
    });
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(await connection(t)).toBeNull();
  });

  test("an account page pointing to the permission edge is malformed and changes no account", async () => {
    const { t, orgId, owner, generation } = await connected();
    await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "1002"] });
    const before = await accountRows(t);
    mockGraph((call) =>
      call.url.searchParams.get("after") === "other"
        ? { body: { data: [] } }
        : { body: { data: [acct("1001")], paging: { next: `${GRAPH}/v25.0/me/permissions?after=other` } } }
    );
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed", reasonCode: "malformed" });
    expect(await accountRows(t)).toEqual(before);
  });

  test("a next page that names the user by numeric id instead of `me` is still followed", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph((call) => {
      const edge = call.url.pathname.split("/").pop();
      if (call.url.searchParams.get("after") === "p2") {
        return { body: edge === "permissions" ? granted("public_profile") : { data: [ACCOUNTS[1]] } };
      }
      const paging = { next: `${GRAPH}/v25.0/1234567/${edge}?after=p2` };
      return { body: edge === "permissions" ? { ...granted("ads_read"), paging } : { data: [ACCOUNTS[0]], paging } };
    });
    await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
    expect((await connection(t))?.pendingAccounts).toHaveLength(2);
  });

  test("business_management can write to Business Manager, so it refuses the token", async () => {
    const { orgId, owner } = await setup();
    mockGraph(graphWithPermissions(() => ({ body: granted("ads_read", "business_management") })));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/more access than needed/);
  });
});

describe("a paging value of the wrong shape is malformed, never the last page", () => {
  const bad: [string, unknown][] = [
    ["null", null],
    ["a string", "page-2"],
    ["an array", [`${GRAPH}/x`]],
    ["a number", 2],
    ["next null", { next: null }],
    ["next a number", { next: 2 }],
    ["next an object", { next: { url: "x" } }],
  ];

  test.each(bad)("on the account list: %s", async (_label, paging) => {
    const { t, orgId } = await connected();
    mockGraph(() => ({ body: { data: [acct("1001")], paging } }));
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed", reasonCode: "malformed" });
  });

  test.each(bad)("on the permission list: %s", async (_label, paging) => {
    const { t, orgId, owner } = await setup();
    mockGraph(graphWithPermissions(() => ({ body: { ...granted("ads_read"), paging } })));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(await connection(t)).toBeNull();
  });

  test("a paging object with no next is the last page", async () => {
    const { t, orgId } = await connected();
    mockGraph(() => ({ body: { data: ACCOUNTS, paging: { cursors: { after: "z" } } } }));
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "healthy" });
  });
});

describe("disconnect before the first connect finishes (I6)", () => {
  test("it leaves a disconnected marker so the connect in flight is refused and stores no token", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(graphDuringAccounts(() => owner.mutation(api.ads.metaConnection.disconnect, { orgId })));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/connection changed/);
    const row = await connection(t);
    expect(row).toMatchObject({ status: "disconnected", generation: 1, pendingAccounts: [] });
    expect(row?.ciphertext).toBeUndefined();
    expect(await owner.query(api.ads.metaConnection.getConnectionStatus, { orgId })).toMatchObject({ status: "disconnected", generation: 1 });
    await expect(t.query(internal.ads.metaConnectionInternal.listOrgsToCheck, {})).resolves.toEqual([]);
  });
});

describe("a health result is re-checked when it is written (I7)", () => {
  test.each([
    ["the org leaves the pilot", async () => void vi.stubEnv("META_ADS_PILOT_ORG_IDS", "")],
    ["the org is suspended", async (t: Harness, orgId: Id<"organizations">) => void (await t.run((ctx) => ctx.db.patch(orgId, { suspended: true })))],
    ["the org is deleted", async (t: Harness, orgId: Id<"organizations">) => void (await t.run((ctx) => ctx.db.delete(orgId)))],
  ])("%s during the Graph call: nothing is applied", async (_label, change) => {
    const { t, orgId } = await connected();
    mockGraph(
      graphDuringAccounts(
        () => change(t, orgId),
        () => ({ status: 400, body: { error: { code: 190 } } })
      )
    );
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    expect(await connection(t)).toMatchObject({ status: "healthy" });
  });

  test.each([
    ["not in the pilot", async () => void vi.stubEnv("META_ADS_PILOT_ORG_IDS", "")],
    ["suspended", async (t: Harness, orgId: Id<"organizations">) => void (await t.run((ctx) => ctx.db.patch(orgId, { suspended: true })))],
  ])("an org that is %s is never decrypted or sent to Meta", async (_label, change) => {
    const { t, orgId } = await connected();
    await change(t, orgId);
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    expect(calls).toHaveLength(0);
  });
});

describe("selection follows the current enumeration (A3)", () => {
  test("an account that vanished cannot be picked from a stale picker and stays lost", async () => {
    const { t, orgId, owner, generation } = await connected();
    await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "1002"] });
    mockGraph(healthyGraph([acct("1001", "Bloom Renamed")]));
    await runCheck(t, orgId);
    expect((await connection(t))?.pendingAccounts).toEqual([{ accountId: "1001", name: "Bloom Renamed", currency: "USD" }]);
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "1002"] })
    ).rejects.toThrow(/not valid for this connection/);
    expect((await accountRows(t)).find((a) => a.metaAccountId === "1002")).toMatchObject({ status: "lost", reasonCode: "account_unavailable" });
  });

  test.each([
    ["lost", { status: 400, body: { error: { code: 190 } } }],
    ["failed", { status: 500, body: {} }],
  ])("selection on a %s connection is refused and writes nothing", async (_label, reply) => {
    const { t, orgId, owner, generation } = await connected();
    mockGraph(() => reply);
    await runCheck(t, orgId);
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001"] })
    ).rejects.toThrow(/not valid for this connection/);
    expect(await accountRows(t)).toEqual([]);
  });
});

describe("a reconnect applies its account list to the selected accounts (A3)", () => {
  async function selected() {
    const s = await connected();
    const { orgId, owner, generation } = s;
    await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "1002"] });
    await s.t.run(async (ctx) => {
      for (const a of await ctx.db.query("metaAdAccounts").collect()) await ctx.db.patch(a._id, { lastSpendSyncAt: 1_000 });
    });
    return s;
  }
  const reconnect = async (s: Awaited<ReturnType<typeof selected>>, accounts: unknown[]) => {
    mockGraph(healthyGraph(accounts));
    await s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: `${SYNTHETIC_TOKEN}2` });
  };
  const byMetaId = async (t: Harness) => Object.fromEntries((await accountRows(t)).map((a) => [a.metaAccountId, a]));

  test("a token that can no longer read a selected account loses it at once", async () => {
    const s = await selected();
    const before = await byMetaId(s.t);
    await reconnect(s, [acct("1001", "Bloom Renamed", "USD", 2)]);
    const after = await byMetaId(s.t);
    expect(after["1001"]).toMatchObject({
      _id: before["1001"]!._id,
      status: "healthy",
      name: "Bloom Renamed",
      metaAccountStatus: 2,
      lastSpendSyncAt: 1_000,
    });
    expect(after["1002"]).toMatchObject({
      _id: before["1002"]!._id,
      status: "lost",
      reasonCode: "account_unavailable",
      lastSpendSyncAt: 1_000,
    });
  });

  test("a reconnect after `lost` restores a found account", async () => {
    const s = await selected();
    mockGraph(() => ({ status: 400, body: { error: { code: 190 } } }));
    await runCheck(s.t, s.orgId);
    await reconnect(s, ACCOUNTS);
    for (const row of await accountRows(s.t)) {
      expect(row.status).toBe("healthy");
      expect(row.reasonCode).toBeUndefined();
    }
  });

  test("a deselected account stays deselected", async () => {
    const s = await selected();
    await s.owner.mutation(api.ads.metaConnection.selectAccounts, {
      orgId: s.orgId,
      generation: s.generation,
      accountIds: ["1001"],
    });
    await reconnect(s, ACCOUNTS);
    expect((await byMetaId(s.t))["1002"]).toMatchObject({ status: "lost", reasonCode: "deselected" });
  });
});

describe("authority is re-checked where it is written", () => {
  test("an owner who loses the role during the Graph call stores no token", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(
      graphDuringAccounts(() =>
        t.run(async (ctx) => {
          const role = await ctx.db.query("roles").filter((q) => q.eq(q.field("orgId"), orgId)).first();
          await ctx.db.patch(role!._id, { isSystemOwnerRole: false });
        })
      )
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/Only the organization owner/);
    expect(await connection(t)).toBeNull();
  });

  test("an org removed from the pilot during the Graph call stores no token", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(graphDuringAccounts(async () => void vi.stubEnv("META_ADS_PILOT_ORG_IDS", "")));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/not available/);
    expect(await connection(t)).toBeNull();
  });

  test("a member with the ads permission but not the owner cannot disconnect", async () => {
    const { t, orgId } = await connected();
    await addMember(t, orgId, "ads_viewer", ADS_VIEWER);
    await expect(t.withIdentity({ subject: "ads_viewer" }).mutation(api.ads.metaConnection.disconnect, { orgId })).rejects.toThrow(
      /Only the organization owner/
    );
    expect(await connection(t)).toMatchObject({ status: "healthy", generation: 1 });
  });
});

describe("audit trail", () => {
  test("connect, reconnect, select and disconnect each write one row with no secret", async () => {
    const { t, orgId, owner, generation } = await connected();
    await owner.action(api.ads.metaConnection.connect, { orgId, token: `${SYNTHETIC_TOKEN}2` });
    await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation: generation + 1, accountIds: ["1001"] });
    const sealed = await connection(t);
    await owner.mutation(api.ads.metaConnection.disconnect, { orgId });
    const rows = await auditRows(t);
    expect(rows.map((r) => r.action)).toEqual(["metaAds.connect", "metaAds.reconnect", "metaAds.select_accounts", "metaAds.disconnect"]);
    expect(rows.map((r) => r.after)).toEqual([
      { status: "healthy", generation: 1, accountCount: 2 },
      { status: "healthy", generation: 2, accountCount: 2 },
      { status: "healthy", generation: 2, accountIds: ["1001"] },
      { status: "disconnected", generation: 3, accountCount: 2 },
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ orgId, actorEmail: "ads_owner@example.test", targetTable: "metaAdConnections", targetId: sealed?._id });
    }
    const text = JSON.stringify(rows);
    for (const secret of [SYNTHETIC_TOKEN, sealed!.ciphertext!, sealed!.iv!]) expect(text).not.toContain(secret);
  });

  test("a disconnect before any token was stored records that no account could be read", async () => {
    const { t, orgId, owner } = await setup();
    await owner.mutation(api.ads.metaConnection.disconnect, { orgId });
    expect((await auditRows(t)).map((r) => r.after)).toEqual([{ status: "disconnected", generation: 1, accountCount: 0 }]);
  });

  test("a refused selection and a stale connect leave no audit row", async () => {
    const { t, orgId, owner, generation } = await connected();
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["9999"] })
    ).rejects.toThrow();
    mockGraph(graphDuringAccounts(() => owner.mutation(api.ads.metaConnection.disconnect, { orgId })));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/connection changed/);
    expect((await auditRows(t)).map((r) => r.action)).toEqual(["metaAds.connect", "metaAds.disconnect"]);
  });
});

describe("the daily fan-out", () => {
  test("disconnected rows of other orgs cannot push a live pilot org out of the run", async () => {
    vi.useFakeTimers();
    const t = newHarness(modules);
    await t.run(async (ctx) => {
      for (let i = 0; i < 500; i += 1) {
        const other = await ctx.db.insert("organizations", { name: `Bulk ${i}`, createdAt: 1 });
        await ctx.db.insert("metaAdConnections", { orgId: other, generation: 1, status: "disconnected", pendingAccounts: [], updatedAt: 1 });
      }
    });
    const orgId = await seedOrg(t, "ads_owner");
    await t.run((ctx) =>
      ctx.db.insert("metaAdConnections", { orgId, generation: 1, status: "healthy", ciphertext: "c", pendingAccounts: [], updatedAt: 1 })
    );
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", orgId);
    await expect(t.action(internal.ads.metaHealth.checkAll, {})).resolves.toEqual({ scheduled: 1 });
    const jobs = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
    expect(jobs.map((job) => job.args)).toEqual([[{ orgId }]]);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  });

  test("a connection whose last check failed is still checked", async () => {
    const { t, orgId } = await connected();
    mockGraph(() => ({ status: 500, body: {} }));
    await runCheck(t, orgId);
    expect(await connection(t)).toMatchObject({ status: "failed" });
    await expect(t.query(internal.ads.metaConnectionInternal.listOrgsToCheck, {})).resolves.toEqual([orgId]);
  });

  test("an invalid or repeated id in the pilot list neither throws nor schedules an org twice", async () => {
    const { t, orgId } = await connected();
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", `not-an-id, ${orgId},${orgId}`);
    await expect(t.query(internal.ads.metaConnectionInternal.listOrgsToCheck, {})).resolves.toEqual([orgId]);
  });
});

describe("log hygiene", () => {
  const CANARY = "CANARY-ciphertext-or-arguments";

  test("an unexpected connect error is logged by class name only", async () => {
    const { orgId, owner } = await setup();
    mockGraph(healthyGraph(ACCOUNTS));
    vi.spyOn(crypto.subtle, "encrypt").mockRejectedValue(new TypeError(CANARY));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/unexpected error/);
    expect(logged).toEqual(["Meta ads connect failed TypeError"]);
  });

  test("an unexpected fan-out error is logged by class name only", async () => {
    const { t } = await connected();
    vi.stubGlobal("setTimeout", () => {
      throw new TypeError(CANARY);
    });
    await expect(t.action(internal.ads.metaHealth.checkAll, {})).resolves.toEqual({ scheduled: 0 });
    // The harness hands a failed syscall back to the action as a plain `Error`.
    expect(logged).toEqual(["Meta ads health fan-out failed Error"]);
  });

  test("an unexpected health error is logged by class name only", async () => {
    const { t, orgId } = await connected();
    vi.stubGlobal(
      "AbortController",
      class {
        constructor() {
          throw new TypeError(CANARY);
        }
      }
    );
    await expect(runCheck(t, orgId)).resolves.toEqual({ applied: false });
    expect(logged).toEqual(["Meta ads health check failed TypeError"]);
  });
});
