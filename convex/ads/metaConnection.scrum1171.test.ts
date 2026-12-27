import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
  ADS_VIEWER,
  MASTER_KEY,
  SYNTHETIC_TOKEN,
  acct,
  adsModules,
  addMember,
  captureConsole,
  dumpEverything,
  granted,
  healthyGraph,
  mockGraph,
  newHarness,
  seedOrg,
  type Harness,
} from "../../test-utils/metaAdsFixtures";

// SCRUM-1171 S2 (docs/adr/2026-12-21-scrum1171-s2-meta-ads-token-connection.md): owner, pilot, secret
// handling, read-only permission check, selection and generation fencing of the connection flow.

// Vite lists this test's own directory with "./" keys; convex-test needs every key under one root,
// so those entries are rewritten to "../ads/".
const modules = adsModules(import.meta.glob("../**/*.*s"));

interface Setup {
  t: Harness;
  orgId: Id<"organizations">;
  otherOrgId: Id<"organizations">;
  owner: ReturnType<Harness["withIdentity"]>;
}

async function setup(pilot: "both" | "first" | "none" = "first"): Promise<Setup> {
  const t = newHarness(modules);
  const orgId = await seedOrg(t, "ads_owner");
  const otherOrgId = await seedOrg(t, "other_owner");
  const pilotLists = { both: `${orgId}, ${otherOrgId}`, first: ` ${orgId} `, none: "" };
  const ids = pilotLists[pilot];
  vi.stubEnv("META_ADS_PILOT_ORG_IDS", ids);
  vi.stubEnv("META_ADS_ENCRYPTION_KEY", MASTER_KEY);
  return { t, orgId, otherOrgId, owner: t.withIdentity({ subject: "ads_owner" }) };
}

let logged: string[] = [];

beforeEach(() => {
  logged = [];
  captureConsole(logged);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function rowCount(t: Harness): Promise<number> {
  return await t.run(async (ctx) => (await ctx.db.query("metaAdConnections").collect()).length);
}

const ACCOUNTS = [acct("1001", "Bloom Main"), acct("1002", "Bloom Used", "JOD")];

describe("owner and pilot gates (I1, I5)", () => {
  test("availability is a boolean only for an authorized ads viewer, before any account read", async () => {
    const { t, orgId, otherOrgId, owner } = await setup("first");
    await addMember(t, orgId, "ads_viewer", ADS_VIEWER);
    await addMember(t, otherOrgId, "no_ads", []);
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    const available = api.ads.metaConnection.getAvailability;
    await expect(owner.query(available, { orgId })).resolves.toBe(true);
    await expect(t.withIdentity({ subject: "ads_viewer" }).query(available, { orgId })).resolves.toBe(true);
    await expect(t.withIdentity({ subject: "other_owner" }).query(available, { orgId: otherOrgId })).resolves.toBe(false);
    await expect(t.withIdentity({ subject: "no_ads" }).query(available, { orgId: otherOrgId })).rejects.toThrow(
      /Missing required permissions/
    );
    await expect(owner.query(available, { orgId: otherOrgId })).rejects.toThrow();
    await expect(t.query(available, { orgId })).rejects.toThrow();
    expect(calls).toHaveLength(0);
    expect(await rowCount(t)).toBe(0);
  });

  test("an empty pilot list returns false even to the owner and does not enable connection reads", async () => {
    const { orgId, owner } = await setup("none");
    await expect(owner.query(api.ads.metaConnection.getAvailability, { orgId })).resolves.toBe(false);
    await expect(owner.query(api.ads.metaConnection.getConnectionStatus, { orgId })).rejects.toThrow(
      /Meta ads is not available for this organization/
    );
  });

  test("a non-owner, even with the ads permission, cannot connect and nothing is stored", async () => {
    const { t, orgId } = await setup();
    await addMember(t, orgId, "ads_viewer", ADS_VIEWER);
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    await expect(
      t.withIdentity({ subject: "ads_viewer" }).action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })
    ).rejects.toThrow(/Only the organization owner/);
    expect(calls).toHaveLength(0);
    expect(await rowCount(t)).toBe(0);
  });

  test("the owner of another org cannot connect this org, and an anonymous caller cannot connect at all", async () => {
    const { t, orgId } = await setup("both");
    mockGraph(healthyGraph(ACCOUNTS));
    await expect(
      t.withIdentity({ subject: "other_owner" }).action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })
    ).rejects.toThrow();
    await expect(t.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow();
    expect(await rowCount(t)).toBe(0);
  });

  test("a non-pilot org owner is refused with the fixed message on every entry, and no Graph call is made", async () => {
    const { t, otherOrgId } = await setup("first");
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    const asOther = t.withIdentity({ subject: "other_owner" });
    const fixed = /Meta ads is not available for this organization/;
    await expect(asOther.action(api.ads.metaConnection.connect, { orgId: otherOrgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(fixed);
    await expect(asOther.mutation(api.ads.metaConnection.disconnect, { orgId: otherOrgId })).rejects.toThrow(fixed);
    await expect(
      asOther.mutation(api.ads.metaConnection.selectAccounts, { orgId: otherOrgId, generation: 1, accountIds: ["1001"] })
    ).rejects.toThrow(fixed);
    await expect(asOther.query(api.ads.metaConnection.getConnectionStatus, { orgId: otherOrgId })).rejects.toThrow(fixed);
    expect(calls).toHaveLength(0);
    expect(await rowCount(t)).toBe(0);
  });

  test("an unset or empty pilot list admits nobody", async () => {
    const { orgId, owner } = await setup("none");
    mockGraph(healthyGraph(ACCOUNTS));
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/not available/);
  });
});

describe("secret handling (I2)", () => {
  test("the token reaches Meta only in the Bearer header and appears in no row, log, response or schedule", async () => {
    const { t, orgId, owner } = await setup();
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    const result = await owner.action(api.ads.metaConnection.connect, { orgId, token: `  ${SYNTHETIC_TOKEN}\n` });
    expect(result).toEqual({ generation: 1, accountCount: 2 });
    expect(calls.length).toBeGreaterThanOrEqual(2);
    for (const call of calls) {
      expect(call.method).toBe("GET");
      expect(call.authorization).toBe(`Bearer ${SYNTHETIC_TOKEN}`);
      expect(call.url.origin).toBe("https://graph.facebook.com");
      expect(call.url.toString()).not.toContain(SYNTHETIC_TOKEN);
      expect(call.url.searchParams.has("access_token")).toBe(false);
    }
    const stored = await t.run((ctx) => ctx.db.query("metaAdConnections").unique());
    expect(stored?.ciphertext).toBeTruthy();
    expect(stored?.ciphertext).not.toContain(SYNTHETIC_TOKEN);
    const status = await owner.query(api.ads.metaConnection.getConnectionStatus, { orgId });
    for (const surface of [JSON.stringify(result), JSON.stringify(status), await dumpEverything(t), logged.join("\n")]) {
      expect(surface).not.toContain(SYNTHETIC_TOKEN);
    }
    // Object keys are unique, so comparing them as sets loses nothing.
    expect(new Set(Object.keys(status))).toEqual(
      new Set([
        "accounts",
        "connectedAt",
        "generation",
        "identity",
        "identityConfirmed",
        "lastCheckedAt",
        "pagePrefill",
        "pendingAccounts",
        "reasonCode",
        "status",
      ])
    );
    expect(JSON.stringify(status)).not.toMatch(/ciphertext|"iv"|keyVersion/);
  });

  test("the internal save mutation takes no plaintext field: a token argument is refused by its validator", async () => {
    const { t, orgId } = await setup();
    await expect(
      t.mutation(internal.ads.metaConnectionInternal.saveConnection, {
        orgId,
        expectedGeneration: 0,
        ciphertext: "x",
        iv: "y",
        keyVersion: 1,
        pendingAccounts: [],
        token: SYNTHETIC_TOKEN,
      } as never)
    ).rejects.toThrow();
    expect(await rowCount(t)).toBe(0);
  });

  test("a malformed token, a missing key and a malformed key are refused with fixed text, write nothing and call no Graph endpoint", async () => {
    const { t, orgId, owner } = await setup();
    const calls = mockGraph(healthyGraph(ACCOUNTS));
    for (const bad of ["short", "has space inside the token value 123456789", 42, null, "x".repeat(700)]) {
      await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: bad })).rejects.toThrow(/token format is not valid/);
    }
    for (const badKey of [undefined, "", "not base64!!", btoa("short")]) {
      vi.stubEnv("META_ADS_ENCRYPTION_KEY", badKey as string);
      await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/not configured/);
    }
    expect(calls).toHaveLength(0);
    expect(await rowCount(t)).toBe(0);
    expect(logged.join("\n")).not.toContain(SYNTHETIC_TOKEN);
  });

  test("Meta failures surface only fixed text: the Graph body is never echoed or logged", async () => {
    const { t, orgId, owner } = await setup();
    const leak = "GRAPH-BODY-LEAK-MARKER";
    mockGraph(() => ({ status: 400, body: { error: { code: 190, message: leak, fbtrace_id: leak } } }));
    const error = await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN }).catch((e: unknown) => e);
    expect(String(error)).toMatch(/Meta did not accept this token/);
    expect(String(error)).not.toContain(leak);
    mockGraph(() => ({ status: 500, body: { error: { message: leak } } }));
    const error2 = await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN }).catch((e: unknown) => e);
    expect(String(error2)).toMatch(/could not be reached/);
    mockGraph(() => "throw");
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(logged.join("\n")).not.toContain(leak);
    expect(logged.join("\n")).not.toContain(SYNTHETIC_TOKEN);
    expect(await rowCount(t)).toBe(0);
  });
});

describe("read-only token (I3)", () => {
  test.each([
    ["ads_management", ["ads_read", "ads_management"], /more access than needed/],
    ["an unlisted permission", ["ads_read", "pages_manage_ads"], /more access than needed/],
    ["no ads_read", ["public_profile"], /does not include the ads_read/],
  ])("%s is refused and nothing is stored", async (_label, perms, message) => {
    const { t, orgId, owner } = await setup();
    const calls = mockGraph((call) =>
      call.url.pathname.endsWith("/me/permissions") ? { body: granted(...perms) } : { body: { data: ACCOUNTS } }
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(message);
    expect(calls.every((c) => c.url.pathname.endsWith("/me/permissions"))).toBe(true);
    expect(await rowCount(t)).toBe(0);
  });

  test("a declined ads_management does not count as granted; allowed extras are accepted", async () => {
    const { orgId, owner } = await setup();
    mockGraph((call) =>
      call.url.pathname.endsWith("/me/permissions")
        ? { body: { data: [...granted("ads_read", "public_profile").data, { permission: "ads_management", status: "declined" }] } }
        : { body: { data: ACCOUNTS } }
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).resolves.toMatchObject({ generation: 1 });
  });

  test("discovery follows paging.next on the Graph origin only, with the token stripped from the URL", async () => {
    const { orgId, owner } = await setup();
    const calls = mockGraph((call) => {
      if (call.url.pathname.endsWith("/me/permissions")) return { body: granted("ads_read") };
      if (call.url.searchParams.get("after") === "p2") return { body: { data: [acct("1003")] } };
      return {
        body: {
          data: [acct("1001")],
          paging: { next: "https://graph.facebook.com/v25.0/me/adaccounts?after=p2&access_token=LEAKED_IN_NEXT" },
        },
      };
    });
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).resolves.toMatchObject({ accountCount: 2 });
    expect(calls.every((c) => !c.url.searchParams.has("access_token"))).toBe(true);

    const offOrigin = mockGraph((call) =>
      call.url.pathname.endsWith("/me/permissions")
        ? { body: granted("ads_read") }
        : { body: { data: [acct("1001")], paging: { next: "https://evil.example/v25.0/me/adaccounts?x=1" } } }
    );
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/could not be reached/);
    expect(offOrigin.filter((c) => c.url.hostname === "evil.example")).toEqual([]);
  });
});

describe("selection (A3)", () => {
  async function connected(pilot: "first" | "both" = "first") {
    const s = await setup(pilot);
    mockGraph(healthyGraph(ACCOUNTS));
    const { generation } = await s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN });
    return { ...s, generation };
  }

  test("ids outside the pending list refuse the whole selection with zero partial writes", async () => {
    const { t, orgId, owner, generation } = await connected();
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "9999"] })
    ).rejects.toThrow(/not valid for this connection/);
    await expect(owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: [] })).rejects.toThrow();
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation: generation + 1, accountIds: ["1001"] })
    ).rejects.toThrow(/not valid for this connection/);
    expect(await t.run((ctx) => ctx.db.query("metaAdAccounts").collect())).toEqual([]);
  });

  test("a valid selection upserts, keeps existing row ids, and keeps unselected accounts as lost/deselected", async () => {
    const { t, orgId, owner, generation } = await connected();
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001", "1002", "1001"] })
    ).resolves.toEqual({ selected: 2 });
    const first = await t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
    const byAccountId = [...first].sort((a, b) => a.metaAccountId.localeCompare(b.metaAccountId));
    expect(byAccountId.map((a) => [a.metaAccountId, a.status])).toEqual([["1001", "healthy"], ["1002", "healthy"]]);
    const keptId = first.find((a) => a.metaAccountId === "1001")!._id;
    await t.run((ctx) => ctx.db.patch(keptId, { lastSpendSyncAt: 777 }));

    await owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001"] });
    const after = await t.run((ctx) => ctx.db.query("metaAdAccounts").collect());
    expect(after).toHaveLength(2);
    expect(after.find((a) => a.metaAccountId === "1001")).toMatchObject({ _id: keptId, status: "healthy", lastSpendSyncAt: 777 });
    expect(after.find((a) => a.metaAccountId === "1002")).toMatchObject({ status: "lost", reasonCode: "deselected" });
  });

  test("only the owner selects; a viewer reads status without the pending picker list", async () => {
    const { t, orgId, owner, generation } = await connected();
    await addMember(t, orgId, "ads_viewer", ADS_VIEWER);
    await addMember(t, orgId, "no_ads", []);
    const viewer = t.withIdentity({ subject: "ads_viewer" });
    await expect(
      viewer.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation, accountIds: ["1001"] })
    ).rejects.toThrow(/Only the organization owner/);
    const seenByViewer = await viewer.query(api.ads.metaConnection.getConnectionStatus, { orgId });
    expect(seenByViewer.pendingAccounts).toEqual([]);
    const seenByOwner = await owner.query(api.ads.metaConnection.getConnectionStatus, { orgId });
    expect(seenByOwner.pendingAccounts.map((a) => a.accountId)).toEqual(["1001", "1002"]);
    await expect(t.withIdentity({ subject: "no_ads" }).query(api.ads.metaConnection.getConnectionStatus, { orgId })).rejects.toThrow(
      /Missing required permissions/
    );
  });
});

describe("generation fence (I6, A4)", () => {
  test("disconnect clears the ciphertext, bumps the generation and drops pending accounts", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(healthyGraph(ACCOUNTS));
    await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
    await expect(owner.mutation(api.ads.metaConnection.disconnect, { orgId })).resolves.toEqual({ disconnected: true });
    const row = await t.run((ctx) => ctx.db.query("metaAdConnections").unique());
    expect(row).toMatchObject({ status: "disconnected", generation: 2, pendingAccounts: [] });
    expect(row?.ciphertext).toBeUndefined();
    expect(row?.iv).toBeUndefined();
    await expect(
      owner.mutation(api.ads.metaConnection.selectAccounts, { orgId, generation: 2, accountIds: ["1001"] })
    ).rejects.toThrow(/not valid for this connection/);
  });

  test("a connect admitted before a disconnect cannot restore a token afterwards", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(healthyGraph(ACCOUNTS));
    await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
    let disconnected = false;
    mockGraph(async (call) => {
      if (!disconnected && call.url.pathname.endsWith("/me/adaccounts")) {
        disconnected = true;
        await owner.mutation(api.ads.metaConnection.disconnect, { orgId });
      }
      return call.url.pathname.endsWith("/me/permissions") ? { body: granted("ads_read") } : { body: { data: ACCOUNTS } };
    });
    await expect(owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN })).rejects.toThrow(/connection changed/);
    const row = await t.run((ctx) => ctx.db.query("metaAdConnections").unique());
    expect(row).toMatchObject({ status: "disconnected", generation: 2 });
    expect(row?.ciphertext).toBeUndefined();
  });

  test("a reconnect replaces the sealed token under a new generation, keeping one row", async () => {
    const { t, orgId, owner } = await setup();
    mockGraph(healthyGraph(ACCOUNTS));
    await owner.action(api.ads.metaConnection.connect, { orgId, token: SYNTHETIC_TOKEN });
    const before = await t.run((ctx) => ctx.db.query("metaAdConnections").unique());
    await owner.action(api.ads.metaConnection.connect, { orgId, token: `${SYNTHETIC_TOKEN}2` });
    const rows = await t.run((ctx) => ctx.db.query("metaAdConnections").collect());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ generation: 2, _id: before?._id });
    expect(rows[0]?.ciphertext).not.toBe(before?.ciphertext);
  });
});
