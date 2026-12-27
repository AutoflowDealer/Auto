import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../_generated/api";
import { ADS_VIEWER, SYNTHETIC_TOKEN, addMember, adsModules, captureConsole, setupAdsOrgs } from "../../test-utils/metaAdsFixtures";
import { OUR_IG, OUR_PAGE, THEIR_PAGE, adsGraph, connectedAdsOrg } from "../../test-utils/metaOwnershipFixtures";

// SCRUM-1171 S3a: the owner confirms which Page (and Instagram account) is the dealership's
// (docs/adr/2026-12-25-scrum1171-s3-ad-ownership.md).

const modules = adsModules(import.meta.glob("../**/*.*s"));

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

const rowOf = (s: Awaited<ReturnType<typeof connectedAdsOrg>>) =>
  s.t.run(async (ctx) => (await ctx.db.query("metaAdConnections").collect()).find((row) => row.orgId === s.orgId) ?? null);

const audits = (s: Awaited<ReturnType<typeof connectedAdsOrg>>) =>
  s.t.run(async (ctx) => (await ctx.db.query("adminAuditLog").collect()).filter((row) => row.action === "metaAds.confirm_identity"));

async function connectOther(s: Awaited<ReturnType<typeof connectedAdsOrg>>) {
  adsGraph({ "2002": [] });
  await s.otherOwner.action(api.ads.metaConnection.connect, { orgId: s.otherOrgId, token: SYNTHETIC_TOKEN });
}

describe("who may confirm", () => {
  test("a non-owner role is refused, with every ads permission or none", async () => {
    const s = await connectedAdsOrg(modules);
    await addMember(s.t, s.orgId, "ads_viewer", ADS_VIEWER);
    await addMember(s.t, s.orgId, "no_ads", []);
    for (const subject of ["ads_viewer", "no_ads"]) {
      await expect(
        s.t.withIdentity({ subject }).mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE })
      ).rejects.toThrow(/Only the organization owner/);
    }
    expect((await rowOf(s))?.identityPageId).toBeUndefined();
  });

  test("another organization's owner cannot confirm for us, and a signed-out caller cannot at all", async () => {
    const s = await connectedAdsOrg(modules);
    const args = { orgId: s.orgId, pageId: OUR_PAGE };
    await expect(s.otherOwner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, args)).rejects.toThrow();
    await expect(s.t.mutation(api.ads.metaOwnershipCheck.confirmIdentity, args)).rejects.toThrow();
    expect((await rowOf(s))?.identityPageId).toBeUndefined();
  });

  test("an organization outside the pilot is refused", async () => {
    const s = await connectedAdsOrg(modules);
    vi.stubEnv("META_ADS_PILOT_ORG_IDS", s.otherOrgId);
    await expect(s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE })).rejects.toThrow(
      /not available/
    );
    expect((await rowOf(s))?.identityPageId).toBeUndefined();
  });

  test("an organization with no connection, or a disconnected one, is refused", async () => {
    const fresh = await setupAdsOrgs(modules);
    const confirm = () => fresh.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: fresh.orgId, pageId: OUR_PAGE });
    await expect(confirm()).rejects.toThrow(/Connect Meta ads/);
    await fresh.owner.mutation(api.ads.metaConnection.disconnect, { orgId: fresh.orgId });
    await expect(confirm()).rejects.toThrow(/Connect Meta ads/);
  });
});

describe("what is confirmed", () => {
  test.each(["", "12", "page-one", "111000111 1", "1".repeat(33), SYNTHETIC_TOKEN])(
    "a Page id of %j is refused with fixed text that never repeats it",
    async (pageId) => {
      const s = await connectedAdsOrg(modules);
      const error = await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId }).catch((e: unknown) => e);
      expect(String(error)).toMatch(/digits only/);
      if (pageId.length > 3) expect(String(error)).not.toContain(pageId);
      expect((await rowOf(s))?.identityPageId).toBeUndefined();
    }
  );

  test.each(["", "ig", "1".repeat(33)])("an Instagram id of %j is refused", async (instagramId) => {
    const s = await connectedAdsOrg(modules);
    await expect(
      s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE, instagramId })
    ).rejects.toThrow(/digits only/);
    expect((await rowOf(s))?.identityPageId).toBeUndefined();
  });

  test("the version moves only when an id changes, and each change writes one audit row", async () => {
    const s = await connectedAdsOrg(modules);
    const confirm = (instagramId?: string) =>
      s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: ` ${OUR_PAGE} `, instagramId });
    await expect(confirm()).resolves.toEqual({ identityVersion: 1 });
    await expect(confirm()).resolves.toEqual({ identityVersion: 1 });
    await expect(confirm(OUR_IG)).resolves.toEqual({ identityVersion: 2 });
    await expect(confirm()).resolves.toEqual({ identityVersion: 3 });
    expect(await rowOf(s)).toMatchObject({ identityPageId: OUR_PAGE, identityVersion: 3 });
    expect((await rowOf(s))?.identityInstagramId).toBeUndefined();
    const rows = await audits(s);
    expect(rows.map((row) => row.after)).toEqual([
      { pageId: OUR_PAGE, instagramId: null, identityVersion: 1 },
      { pageId: OUR_PAGE, instagramId: OUR_IG, identityVersion: 2 },
      { pageId: OUR_PAGE, instagramId: null, identityVersion: 3 },
    ]);
    expect(rows.every((row) => row.orgId === s.orgId)).toBe(true);
  });

  test("a reconnect keeps the identity and its version; a disconnect clears it and never rewinds the version", async () => {
    const s = await connectedAdsOrg(modules);
    await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE, instagramId: OUR_IG });
    await s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN });
    expect(await rowOf(s)).toMatchObject({ identityPageId: OUR_PAGE, identityInstagramId: OUR_IG, identityVersion: 1 });
    await s.owner.mutation(api.ads.metaConnection.disconnect, { orgId: s.orgId });
    const row = await rowOf(s);
    expect(row?.identityPageId).toBeUndefined();
    expect(row?.identityInstagramId).toBeUndefined();
    expect(row?.identityVersion).toBe(1);
  });
});

describe("a Page belongs to one organization", () => {
  test("a Page another organization confirmed is refused without saying who holds it", async () => {
    const s = await connectedAdsOrg(modules);
    await s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId: OUR_PAGE });
    await connectOther(s);
    const claim = (pageId: string) =>
      s.otherOwner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.otherOrgId, pageId });
    const error = await claim(OUR_PAGE).catch((e: unknown) => e);
    expect(String(error)).toMatch(/already claimed by another organization/);
    expect(String(error)).not.toContain(s.orgId);
    expect(String(error)).not.toContain("Org ads_owner");
    await expect(claim(THEIR_PAGE)).resolves.toEqual({ identityVersion: 1 });
  });

  test("a Page another organization has connected to Facebook is refused; our own is not", async () => {
    const s = await connectedAdsOrg(modules);
    await s.t.run(async (ctx) => {
      const base = { currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: [] };
      await ctx.db.insert("orgSettings", { ...base, orgId: s.otherOrgId, facebookPageId: THEIR_PAGE });
      await ctx.db.insert("orgSettings", { ...base, orgId: s.orgId, facebookPageId: OUR_PAGE });
    });
    const confirm = (pageId: string) => s.owner.mutation(api.ads.metaOwnershipCheck.confirmIdentity, { orgId: s.orgId, pageId });
    await expect(confirm(THEIR_PAGE)).rejects.toThrow(/already claimed/);
    await expect(confirm(OUR_PAGE)).resolves.toEqual({ identityVersion: 1 });
  });
});
