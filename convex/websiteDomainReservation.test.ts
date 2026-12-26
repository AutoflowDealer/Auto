import { expect, test, vi } from "vitest";
import { api, internal } from "./_generated/api";
import { HOST, publishedDealer } from "../test-utils/websiteDoorFixture";
import { WEBSITE_DOMAIN_TARGET, normalizedWebsiteHost, validateCustomDomain, validateSubdomainSlug } from "./websiteConfig";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const modules = import.meta.glob("./**/*.*s");

test("registrar searches still remove paths without changing exact website routing", () => {
  expect(validateCustomDomain(" www.Dealer.Example/inventory/details ")).toEqual({ ok: true, domain: "dealer.example" });
  expect(validateCustomDomain("https://cars.example/inventory")).toEqual({ ok: true, domain: "cars.example" });
  expect(validateCustomDomain("https://sites.autoflowdealer.com/page").ok).toBe(false);
  expect(normalizedWebsiteHost("www.dealer.example")).toBe("www.dealer.example");
});

test("platform services and the dealer fallback cannot become free dealer addresses", () => {
  for (const slug of ["sites", " SiTeS ", "convex", "convex-site", "clerk", "accounts", "clkmail"]) {
    expect(validateSubdomainSlug(slug), slug).toEqual({ ok: false, error: "This subdomain is reserved." });
  }
  expect(validateCustomDomain(WEBSITE_DOMAIN_TARGET).ok).toBe(false);
  expect(validateSubdomainSlug(" Sites-Motors ")).toEqual({ ok: true, slug: "sites-motors" });
});

test("checking or saving the fallback address leaves the existing published site intact", async () => {
  const { t, asSeedOwner, orgId } = await publishedDealer(modules);
  const domains = () => t.run(ctx => ctx.db.query("websiteDomains")
    .withIndex("by_org", q => q.eq("orgId", orgId)).collect());
  const before = await domains();
  expect(before.some(row => row.domain === HOST && row.isPrimary)).toBe(true);
  const slug = " SiTeS ";
  const check = await asSeedOwner.mutation(api.websites.checkSubdomain, { orgId, slug });
  expect(check).toEqual({ available: false, error: "This subdomain is reserved.", previewUrl: null });
  await expect(asSeedOwner.mutation(api.websites.saveDraft, { orgId, subdomainSlug: slug }))
    .rejects.toThrow("This subdomain is reserved.");
  expect(await domains()).toEqual(before);
  expect(await t.query(api.websites.resolveDomain, { host: HOST })).toBeTruthy();
  expect(await t.query(api.websites.resolveDomain, { host: WEBSITE_DOMAIN_TARGET })).toBeNull();
});

test("analytics coalesces the platform redirect only, preserving exact dealer hosts", () => {
  expect(normalizedWebsiteHost("WWW.AutoFlowDealer.com:443")).toBe("autoflowdealer.com");
  expect(normalizedWebsiteHost("autoflowdealer.com")).toBe("autoflowdealer.com");
  expect(normalizedWebsiteHost("www.bloomcars.autoflowdealer.com")).toBe("www.bloomcars.autoflowdealer.com");
  expect(normalizedWebsiteHost("www.dealer.example")).toBe("www.dealer.example");
});

test("public pages and analytics only resolve the exact deployed host", async () => {
  const { t, orgId } = await publishedDealer(modules);
  const apex = "dealer.example";
  const www = "www." + apex;
  const resolve = (host: string) => t.query(api.websites.resolveDomain, { host });
  const analytics = (host: string) => t.query(internal.websites.resolveOrgIdForHost, { host });
  const domain = await t.run(ctx => ctx.db.query("websiteDomains")
    .withIndex("by_domain", q => q.eq("domain", HOST)).unique());
  const published = domain?.publishedSnapshotId;
  if (!domain || !published) throw new Error("Expected published dealer fixture");
  for (const [live, other] of [[apex, www], [www, apex]] as const) {
    await t.run(async ctx => {
      await ctx.db.patch(domain._id, { domain: live, type: "external_custom_domain" });
      await ctx.db.patch(published, { domain: live });
    });
    const mixedCase = live.toUpperCase() + ":443";
    expect((await resolve(mixedCase))?.publishedSnapshot.domain).toBe(live);
    expect(await analytics(mixedCase)).toBe(orgId);
    expect(await resolve(other)).toBeNull();
    expect(await analytics(other)).toBeNull();
  }
});
