import { expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { HOST, publishedDealer } from "../test-utils/websiteDoorFixture";
import { WEBSITE_DOMAIN_TARGET, validateCustomDomain, validateSubdomainSlug } from "./websiteConfig";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const modules = import.meta.glob("./**/*.*s");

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
