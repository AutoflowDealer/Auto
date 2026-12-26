import { ConvexError, v } from "convex/values";
import { DEFAULT_ENABLED_WEBSITE_SECTIONS, DEFAULT_WEBSITE_SECTION_KEYS } from "../../websiteConfig";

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
