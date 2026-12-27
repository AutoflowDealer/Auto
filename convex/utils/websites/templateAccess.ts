import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { ConvexError, v } from "convex/values";
import { DEFAULT_ENABLED_WEBSITE_SECTIONS, DEFAULT_WEBSITE_SECTION_KEYS } from "../../websiteConfig";

export async function getSettingsByOrg(ctx: QueryCtx | MutationCtx, orgId: Id<"organizations">) {
  return await ctx.db
    .query("websiteSettings")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

export async function requireWebsiteSettings(ctx: QueryCtx | MutationCtx, orgId: Id<"organizations">) {
  const settings = await getSettingsByOrg(ctx, orgId);
  if (!settings) throw new ConvexError("Create the website setup first.");
  return settings;
}

export async function activePrimaryDomain(ctx: QueryCtx | MutationCtx, orgId: Id<"organizations">) {
  return await ctx.db
    .query("websiteDomains")
    .withIndex("by_org_primary", (q) => q.eq("orgId", orgId).eq("isPrimary", true))
    .first();
}

// One deployment-specific tenant. Never authorize by display name, host or client input.
export function canUseBloom(orgId: string) {
  return Boolean(orgId) && orgId === process.env.BLOOM_SHOWROOM_ORG_ID;
}

export function requireTemplateAccess(orgId: string, template: string | undefined) {
  if (template === "bloom-showroom" && !canUseBloom(orgId)) throw new ConvexError("Template unavailable.");
}

export const sectionInputValidator = v.object({
  sectionKey: v.string(),
  enabled: v.boolean(),
  configJson: v.optional(v.any()),
});

export const routingInputValidator = v.object({
  formType: v.string(),
  routeToUserId: v.optional(v.id("users")),
  routeToRole: v.optional(v.string()),
  routeToBranchId: v.optional(v.id("branches")),
  createTask: v.boolean(),
  notifyByEmail: v.boolean(),
  notifyByWhatsApp: v.boolean(),
  configJson: v.optional(v.any()),
});

export function sectionDefaults() {
  return DEFAULT_WEBSITE_SECTION_KEYS.map((sectionKey) => ({
    sectionKey,
    enabled: DEFAULT_ENABLED_WEBSITE_SECTIONS.has(sectionKey),
    configJson: undefined,
  }));
}

export function optionalRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function snapshotSectionMap(snapshotJson: unknown): Record<string, boolean> {
  const root = optionalRecord(snapshotJson);
  const sections = optionalRecord(root?.sections);
  const result: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(sections ?? {})) {
    if (typeof value === "boolean") result[key] = value;
  }
  return result;
}

function templateAvailable(snapshot: Doc<"websitePublishSnapshots">) {
  const template = optionalRecord(optionalRecord(snapshot.snapshotJson)?.settings)?.templateId;
  return template !== "bloom-showroom" || canUseBloom(snapshot.orgId);
}

/** A new draft can change the primary address. Follow the actual publication, even beyond the domain list. */
export async function publishedWebsiteAddress(ctx: QueryCtx, settings: Doc<"websiteSettings">) {
  return (await publishedWebsiteSnapshot(ctx, settings))?.domain ?? null;
}

async function publishedWebsiteSnapshot(ctx: QueryCtx, settings: Doc<"websiteSettings">) {
  const snapshotId = settings.publishedSnapshotId;
  if (!snapshotId || settings.status !== "active" || !settings.enabled) return null;
  const snapshot = await ctx.db.get(snapshotId);
  if (!snapshot || snapshot.orgId !== settings.orgId || snapshot.websiteSettingsId !== settings._id) return null;
  const host = snapshot.domain;
  if (!host?.trim() || !templateAvailable(snapshot)) return null;
  const domain = await ctx.db.query("websiteDomains").withIndex("by_domain", q => q.eq("domain", host)).unique();
  if (!domain || domain.orgId !== settings.orgId || domain.websiteSettingsId !== settings._id || domain.status !== "active") return null;
  if ((domain.publishedSnapshotId ?? settings.publishedSnapshotId) !== snapshotId) return null;
  return snapshot;
}

export function usableHost(domain: Doc<"websiteDomains"> | null) {
  if (!domain || domain.status !== "active") return false;
  if (domain.registrarProvider !== "cloudflare-saas") return true;
  return domain.type === "external_custom_domain" && !domain.isPrimary && Boolean(domain.registrarDomainId)
    && domain.sslStatus === "active" && domain.dnsStatus === "configured" && (domain.aliasExpiresAt ?? 0) > Date.now();
}

export async function activePublishedSnapshot(
  ctx: QueryCtx | MutationCtx,
  domain: Doc<"websiteDomains">,
  settings: Doc<"websiteSettings">,
) {
  if (!usableHost(domain) || domain.orgId !== settings.orgId || domain.websiteSettingsId !== settings._id) return null;
  if (domain.registrarProvider === "cloudflare-saas") {
    const claim = settings.ownedDomain;
    if (claim?.state !== "active" || claim.hostname !== domain.domain || !settings.publishedSnapshotId) return null;
    const published = await publishedWebsiteSnapshot(ctx, settings);
    return published && published.domain !== domain.domain ? published : null;
  }
  const snapshotId = domain.publishedSnapshotId ?? settings.publishedSnapshotId;
  if (!snapshotId) return null;

  const snapshot = await ctx.db.get(snapshotId);
  if (!snapshot) return null;
  if (snapshot.orgId !== domain.orgId) return null;
  if (snapshot.websiteSettingsId !== settings._id) return null;
  if (snapshot.domain !== domain.domain) return null;
  return templateAvailable(snapshot) ? snapshot : null;
}
