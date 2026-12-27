import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { PERMISSIONS } from "./utils/permissions";
import { zoneBinding } from "./utils/websites/ownedHost";
import { HOST, publishedDealer, seedWebsiteCell, setPlan } from "../test-utils/websiteDoorFixture";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true }),
}));
const modules = import.meta.glob("./**/*.*s");
const host = "www.dealer.example";
const ref = "7".repeat(32);
const provider = vi.fn();
let proof = "";
let usage: number | undefined = 0;
let hardCap = 100;
let tls = "active";
let cname = "sites.autoflowdealer.com.";
const json = (result: unknown) => Response.json({ success: true, result });

beforeEach(() => {
  vi.stubEnv("CF_SAAS_ZONE_ID", "1".repeat(32));
  vi.stubEnv("CF_SAAS_API_TOKEN", "fixture");
  vi.stubEnv("DEALER_DOMAIN_ROUTING_READY", "true");
  usage = 0;
  hardCap = 100;
  tls = "active";
  cname = "sites.autoflowdealer.com.";
  proof = "";
  provider.mockReset().mockImplementation(async (input: string, init: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "cloudflare-dns.com") {
      const txt = url.searchParams.get("type") === "TXT";
      return Response.json({ Status: 0, Answer: [{ name: (txt ? "_autoflow." : "") + host + ".",
        type: txt ? 16 : 5, data: txt ? '"' + proof + '"' : cname }] });
    }
    if (url.pathname.endsWith("/quota")) return json({ allocated: 100, used: usage, exceeded: (usage ?? 0) >= 100, hard_cap: hardCap });
    if (init.method === "DELETE") return json({ id: ref });
    if (init.method === "POST" || url.pathname.endsWith("/" + ref)) {
      return json({ id: ref, hostname: host, status: "active", ssl: { status: tls } });
    }
    throw new Error("Unexpected provider call");
  });
  vi.stubGlobal("fetch", provider);
});
afterEach(() => vi.unstubAllEnvs().unstubAllGlobals());

async function fixture() {
  const cell = await publishedDealer(modules);
  const { orgId, asSeedOwner, t } = cell;
  const read = async () => (await asSeedOwner.query(api.websites.getStatus, { orgId })).settings?.ownedDomain;
  const start = (hostname: string) => asSeedOwner.mutation(api.ownedDomains.start, { orgId, hostname });
  const visit = () => t.query(api.websites.resolveDomain, { host });
  const manage = (token: string, remove = false) => asSeedOwner.action(api.ownedDomains.manage, { orgId, token, remove });
  return { ...cell, read, start, visit, manage };
}

test("blocks platform and malformed addresses, and checks authorization before any provider call", async () => {
  const { start, orgId, t, read } = await fixture();
  await expect(t.mutation(api.ownedDomains.start, { orgId, hostname: host })).rejects.toThrow();
  for (const invalid of ["dealer.example", "sites.autoflowdealer.com", "www.autoflowdealer.com", "https://www.dealer.example", "*.dealer.example", "localhost", "example.com/stock"]) {
    await expect(start(invalid)).rejects.toThrow();
  }
  expect(await read()).toBeUndefined();
  expect(provider).not.toHaveBeenCalled();
});

test("proof precedes allocation, pending hostnames count and missing usage fails closed", async () => {
  const { start, read, manage, visit } = await fixture();
  await start(host);
  const claim = await read();
  if (!claim) throw new Error("claim missing");
  await manage(claim.token);
  expect(await visit()).toBeNull();
  proof = claim.token;
  hardCap = 500;
  await manage(proof);
  expect((await read())?.state).toBe("full");
  hardCap = 100;
  usage = 100;
  await manage(proof);
  expect((await read())?.state).toBe("full");
  usage = undefined;
  await manage(proof);
  expect(provider.mock.calls.filter(([url]) => url.endsWith("/quota"))).toHaveLength(3);
  expect(provider.mock.calls.some(([, init]) => init.method === "POST")).toBe(false);
});

test.each([
  { scenario: "in-flight create", status: "pending", used: 0, count: 1 },
  { scenario: "lost create response", status: "pending", used: 0, count: 1, old: true },
  { scenario: "lost delete response", status: "suspended", used: 0, count: 1, identified: true },
  { scenario: "prior zone", status: "active", used: 0, count: 1, identified: true, priorZone: true },
  { scenario: "pending certificate", status: "pending", used: 1, count: 1, identified: true },
  { scenario: "last available slot", status: "pending", used: 0, count: 99 },
  { scenario: "local ceiling", status: "pending", used: 0, count: 100 },
  { scenario: "provider ceiling", status: "suspended", used: 100, count: 1, identified: true },
] as const)("keeps a second dealership's quota independent of $scenario", async row => {
  const { t, rivalOrgId, rivalSettingsId, start, read, manage } = await fixture();
  const zone = "priorZone" in row ? "other-zone" : await zoneBinding();
  const createdAt = Date.now() - ("old" in row ? 360_000 : 0);
  const rivalIds = await t.run(async ctx => {
    const ids = [];
    for (let i = 0; i < row.count; i++) {
      ids.push(await ctx.db.insert("websiteDomains", {
        orgId: rivalOrgId, websiteSettingsId: rivalSettingsId, domain: "rival" + i + ".dealer.example",
        type: "external_custom_domain", isPrimary: false, registrarProvider: "cloudflare-saas",
        providerZoneBinding: zone, registrarDomainId: "identified" in row ? "8".repeat(32) : undefined,
        status: row.status, dnsStatus: "pending", sslStatus: "pending", autoRenew: false,
        createdAt, updatedAt: createdAt,
      }));
    }
    return ids;
  });
  const rivals = () => t.run(ctx => Promise.all(rivalIds.map(id => ctx.db.get(id))));
  const before = await rivals();
  usage = row.used;
  await start(host);
  proof = (await read())?.token ?? "";
  await manage(proof);
  const blocked = row.count === 100 || row.used === 100;
  expect((await read())?.state).toBe(blocked ? "full" : "active");
  expect(provider.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(blocked ? 0 : 1);
  expect(await rivals()).toEqual(before);
});

test("turning enrollment off still permits verified removal without creating another record", async () => {
  const { manage, read, start } = await activated();
  vi.stubEnv("DEALER_DOMAIN_ROUTING_READY", "false");
  provider.mockClear();
  await expect(manage(proof)).rejects.toThrow();
  await manage(proof, true);
  expect(await read()).toBeUndefined();
  await expect(start(host)).rejects.toThrow();
  expect(provider.mock.calls.map(([, init]) => init.method)).toEqual(["GET", "DELETE"]);
});

test("exact verified alias follows publication, requires TLS and DNS, and can be removed independently", async () => {
  const { start, read, manage, visit, t, asSeedOwner, orgId } = await fixture();
  await start(" WWW.Dealer.Example ");
  const claim = await read();
  if (!claim) throw new Error("claim missing");
  proof = claim.token;
  tls = "pending_validation";
  await manage(proof);
  expect(await visit()).toBeNull();
  expect(await t.query(internal.websites.resolveOrgIdForHost, { host })).toBeNull();
  tls = "active";
  cname = "other.example.";
  await manage(proof);
  expect(await visit()).toBeNull();
  cname = "sites.autoflowdealer.com.";
  await manage(proof);
  const first = await visit();
  expect(first).toBeTruthy();
  expect(await t.query(internal.websites.resolveOrgIdForHost, { host })).toBe(orgId);
  expect(await t.query(api.websites.resolveDomain, { host: "dealer.example" })).toBeNull();
  await asSeedOwner.mutation(api.websites.publish, { orgId });
  expect((await visit())?.publishedSnapshot.id).not.toBe(first?.publishedSnapshot.id);
  expect(await visit()).toBeTruthy();
  await manage(proof, true);
  expect(await visit()).toBeNull();
  expect(await read()).toBeUndefined();
  expect(await t.query(api.websites.resolveDomain, { host: HOST })).toBeTruthy();
  expect(provider.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  expect(provider.mock.calls.filter(([, init]) => init.method === "DELETE")).toHaveLength(1);
});

test("readiness requires explicit routing and both provider settings", async () => {
  const { orgId, asSeedOwner, start } = await fixture();
  for (const name of ["CF_SAAS_ZONE_ID", "CF_SAAS_API_TOKEN", "DEALER_DOMAIN_ROUTING_READY"]) {
    const value = process.env[name];
    vi.stubEnv(name, undefined);
    expect((await asSeedOwner.query(api.websites.getStatus, { orgId })).domainConnectionReady).toBe(false);
    await expect(start(host)).rejects.toThrow();
    vi.stubEnv(name, value);
  }
  expect((await asSeedOwner.query(api.websites.getStatus, { orgId })).domainConnectionReady).toBe(true);
});

async function activated() {
  const cell = await fixture();
  await cell.start(host);
  const claim = await cell.read();
  if (!claim) throw new Error("claim missing");
  proof = claim.token;
  await cell.manage(proof);
  const alias = await cell.t.run(ctx => ctx.db.query("websiteDomains").withIndex("by_domain", q => q.eq("domain", host)).unique());
  if (!alias) throw new Error("alias missing");
  return { ...cell, alias };
}

test("alias routing, attribution and lead creation require current verified non-primary records", async () => {
  const { t, alias, orgId } = await activated();
  const resolveDomain = () => t.query(api.websites.resolveDomain, { host });
  const resolveOrgIdForHost = () => t.query(internal.websites.resolveOrgIdForHost, { host });
  const createPublicLead = () => t.mutation(internal.websites.createPublicLead, {
    host, formType: "contact", firstName: "Lina", clientFingerprint: "v123", email: "l@example.com",
  });
  expect(await resolveDomain()).toBeTruthy();
  expect(await resolveOrgIdForHost()).toEqual(orgId);
  expect((await createPublicLead()).success).toBe(true);
  for (const patch of [
    { status: "suspended" }, { type: "platform_subdomain" }, { isPrimary: true },
    { registrarDomainId: undefined }, { sslStatus: "pending" }, { dnsStatus: "failed" },
    { aliasExpiresAt: undefined }, { aliasExpiresAt: Date.now() - 1 },
  ] as const) {
    await t.run(ctx => ctx.db.patch(alias._id, patch));
    expect(await resolveDomain()).toBeNull();
    expect(await resolveOrgIdForHost()).toBeNull();
    await expect(createPublicLead()).rejects.toThrow();
    await t.run(ctx => ctx.db.replace(alias._id, alias));
  }
  const settings = await t.run(ctx => ctx.db.get(alias.websiteSettingsId));
  const claim = settings?.ownedDomain;
  if (!settings || !claim) throw new Error("settings missing");
  for (const patch of [
    { ownedDomain: { ...claim, state: "removing" } }, { ownedDomain: { ...claim, hostname: "other.example" } },
    { publishedSnapshotId: undefined },
  ] as const) {
    await t.run(ctx => ctx.db.patch(settings._id, patch));
    expect(await resolveDomain()).toBeNull();
    await expect(createPublicLead()).rejects.toThrow();
    await t.run(ctx => ctx.db.replace(settings._id, settings));
  }
  expect(await t.query(api.websites.resolveDomain, { host: HOST })).toBeTruthy();
  expect(await t.query(internal.websites.resolveOrgIdForHost, { host: "missing.example" })).toBeNull();
});

test("plan loss and an unavailable provider do not prevent local suspension, confirmed absence allows completion", async () => {
  const { t, orgId, manage, read, alias, asSeedOwner } = await activated();
  await expect(t.action(api.ownedDomains.manage, { orgId, token: proof, remove: true })).rejects.toThrow();
  await expect(t.query(api.ownedDomains.removalInfo, { orgId })).rejects.toThrow();
  await expect(asSeedOwner.mutation(api.organizations.remove, { orgId })).rejects.toThrow(/Disconnect the website domain/);
  expect((await read())?.state).toBe("active");
  await setPlan(t, orgId, { kind: "expired" });
  const info = () => asSeedOwner.query(api.ownedDomains.removalInfo, { orgId });
  expect((await info())?.hostname).toBe(host);
  await expect(manage(proof)).rejects.toThrow();
  vi.stubEnv("CF_SAAS_API_TOKEN", undefined);
  await expect(manage(proof, true)).rejects.toThrow();
  expect((await info())?.removing).toBe(true);
  expect((await t.run(ctx => ctx.db.get(alias._id)))?.status).toBe("suspended");
  vi.stubEnv("CF_SAAS_API_TOKEN", "fixture");
  provider.mockRejectedValueOnce(new Error("missing")).mockResolvedValueOnce(
    Response.json({ success: true, result: [], result_info: { total_count: 0 } }),
  );
  await manage(proof, true);
  expect(await info()).toBeNull();
  expect(await t.run(ctx => ctx.db.get(alias._id))).toBeNull();
});

test("unknown create outcome is quarantined and never repeats the request or takes a provider record by name", async () => {
  const { t, start, manage, read } = await fixture();
  await start(host);
  proof = (await read())?.token ?? "";
  const impl = provider.getMockImplementation();
  if (!impl) throw new Error("fixture missing");
  provider.mockImplementation(async (url: string, init: RequestInit) => {
    if (init.method === "POST") throw new Error("response lost");
    return impl(url, init);
  });
  await expect(manage(proof)).rejects.toThrow();
  expect((await read())?.state).toBe("support");
  await expect(manage(proof, true)).rejects.toThrow();
  await t.run(async ctx => {
    const alias = await ctx.db.query("websiteDomains").withIndex("by_domain", q => q.eq("domain", host)).unique();
    if (!alias) throw new Error("missing reservation");
    await ctx.db.patch(alias._id, { createdAt: Date.now() - 360_000 });
  });
  vi.stubEnv("CF_SAAS_ZONE_ID", "2".repeat(32));
  const calls = provider.mock.calls.length;
  await expect(manage(proof, true)).rejects.toThrow();
  expect(provider).toHaveBeenCalledTimes(calls);
  vi.stubEnv("CF_SAAS_ZONE_ID", "1".repeat(32));
  provider.mockResolvedValueOnce(Response.json({ success: true, result: [{ id: ref, hostname: host }], result_info: { total_count: 1 } }));
  await expect(manage(proof, true)).rejects.toThrow();
  provider.mockResolvedValueOnce(Response.json({ success: true, result: [], result_info: { total_count: 0 } }));
  await manage(proof, true);
  expect(await read()).toBeUndefined();
  expect(provider.mock.calls.filter(([, init]) => init.method === "POST")).toHaveLength(1);
  expect(provider.mock.calls.some(([, init]) => init.method === "DELETE")).toBe(false);
});

test("a stale observation cannot reactivate a domain after recheck, and expiry retires the displayed connection", async () => {
  const { t, read, manage, orgId, visit, alias } = await activated();
  const claim = await read();
  if (!claim?.attempt) throw new Error("missing attempt");
  const work = { orgId, token: proof, attempt: claim.attempt };
  provider.mockRejectedValueOnce(new Error("offline"));
  await expect(manage(proof)).rejects.toThrow();
  await expect(t.mutation(internal.ownedDomains.finish, { ...work, providerId: ref, state: "active" })).rejects.toThrow();
  const next = await read();
  if (!next?.attempt) throw new Error("missing retry");
  await t.mutation(internal.ownedDomains.refresh, { ...work, attempt: next.attempt, retry: 0 });
  const validUntil = Date.now() - 1;
  await t.run(async ctx => {
    await ctx.db.patch(alias.websiteSettingsId, { ownedDomain: { ...next, validUntil } });
    await ctx.db.patch(alias._id, { aliasExpiresAt: validUntil });
  });
  expect(await visit()).toBeNull();
  await t.mutation(internal.ownedDomains.expire, { orgId, token: proof, validUntil });
  expect((await read())?.state).toBe("dns");
});

test("foreign website settings cannot receive alias leads or authorize operations", async () => {
  const { t, alias, rivalOrgId, manage } = await activated();
  await t.run(ctx => ctx.db.patch(alias.websiteSettingsId, { orgId: rivalOrgId }));
  expect(await t.query(api.websites.resolveDomain, { host })).toBeNull();
  await expect(t.mutation(internal.websites.createPublicLead, {
    host, formType: "contact", firstName: "Lina", clientFingerprint: "v456", email: "l@example.com",
  })).rejects.toThrow();
  await expect(manage(proof, true)).rejects.toThrow();
  expect(provider.mock.calls.some(([, init]) => init.method === "DELETE")).toBe(false);
});

test("an empty replacement zone cannot retire an existing provider identifier", async () => {
  const { manage, visit, read } = await activated();
  vi.stubEnv("CF_SAAS_ZONE_ID", "2".repeat(32));
  const calls = provider.mock.calls.length;
  await expect(manage(proof, true)).rejects.toThrow();
  expect(provider).toHaveBeenCalledTimes(calls);
  expect(await visit()).toBeNull();
  expect((await read())?.state).toBe("removing");
  vi.stubEnv("CF_SAAS_ZONE_ID", "1".repeat(32));
  await manage(proof, true);
  expect(await read()).toBeUndefined();
});

test("the domain role matrix checks non-owners before allocation and after downgrade", async () => {
  for (const allowed of [false, true]) {
    const permissions = allowed ? [PERMISSIONS.WEBSITE_DOMAIN_MANAGE] : [PERMISSIONS.WEBSITE_VIEW];
    const { t, orgId, as, asSeedOwner } = await seedWebsiteCell(modules, {
      caller: { kind: "role", name: "Custom", label: "Domain role", permissions, owner: false },
    });
    const start = () => as.mutation(api.ownedDomains.start, { orgId, hostname: host });
    if (allowed) await start();
    else {
      await expect(start()).rejects.toThrow();
      await asSeedOwner.mutation(api.ownedDomains.start, { orgId, hostname: host });
    }
    if (allowed) await expect(as.query(api.websites.getStatus, { orgId })).rejects.toThrow();
    else await expect(as.query(api.ownedDomains.connectionInfo, { orgId })).rejects.toThrow();
    const claim = allowed ? (await as.query(api.ownedDomains.connectionInfo, { orgId })).claim
      : (await as.query(api.websites.getStatus, { orgId })).settings?.ownedDomain;
    if (!claim) throw new Error("expected claim");
    proof = claim.token;
    const manage = (remove: boolean) => as.action(api.ownedDomains.manage, { orgId, token: proof, remove });
    if (allowed) await manage(false);
    else await expect(manage(false)).rejects.toThrow();
    await setPlan(t, orgId, { kind: "expired" });
    await expect(as.query(api.ownedDomains.connectionInfo, { orgId })).rejects.toThrow();
    const info = () => as.query(api.ownedDomains.removalInfo, { orgId });
    if (allowed) {
      expect((await info())?.hostname).toBe(host);
      await manage(true);
      expect(await info()).toBeNull();
    } else {
      await expect(info()).rejects.toThrow();
      await expect(manage(true)).rejects.toThrow();
      expect(provider).not.toHaveBeenCalled();
      expect((await asSeedOwner.query(api.ownedDomains.removalInfo, { orgId }))?.hostname).toBe(host);
    }
  }
});
