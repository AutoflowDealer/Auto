import { ConvexError } from "convex/values";
import { getValidatedEnv } from "../utils/env";

/** One fixed refusal for every entry point, so a response never says why an org is excluded. */
export const META_ADS_NOT_AVAILABLE = "Meta ads is not available for this organization.";

/**
 * SCRUM-1171 S2 (I5, design attack A10): server-side pilot allowlist. `META_ADS_PILOT_ORG_IDS` is a
 * comma-separated list of organization ids; unset or empty admits nobody. The check is exact string
 * equality on the id, so the UI can neither widen nor bypass it.
 */
export function isMetaAdsPilotOrg(orgId: string): boolean {
  return metaAdsPilotOrgIds().includes(orgId);
}

/** The listed entries as written, not yet proven to be organization ids. */
export function metaAdsPilotOrgIds(): string[] {
  let raw: string | undefined;
  try {
    raw = getValidatedEnv().META_ADS_PILOT_ORG_IDS;
  } catch {
    return [];
  }
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

export function requireMetaAdsPilotOrg(orgId: string): void {
  if (!isMetaAdsPilotOrg(orgId)) throw new ConvexError(META_ADS_NOT_AVAILABLE);
}
