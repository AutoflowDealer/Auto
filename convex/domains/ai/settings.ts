import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { AppErrorCode, throwAppError } from "../../utils/errors";
import { writeAuditLog as logAdminAction } from "../../utils/auditLog";
import { getValidatedEnv } from "../../utils/env";
import { isEncryptionConfigured } from "./keyCrypto";
import { isProviderKeySet, readProviderStatuses } from "./keyStore";

const ENABLED_ORGS_LIMIT = 100;

export async function readMasterSwitch(ctx: QueryCtx): Promise<boolean> {
  const row = await ctx.db.query("aiSettings").first();
  return row?.draftsEnabled ?? false;
}

async function orgSwitchRow(ctx: QueryCtx, orgId: Id<"organizations">) {
  return await ctx.db
    .query("aiOrgSettings")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

export async function readOrgAiSettings(ctx: QueryCtx, orgId: Id<"organizations">) {
  const row = await orgSwitchRow(ctx, orgId);
  return {
    draftsEnabled: row?.draftsEnabled ?? false,
    leadAgentShadowEnabled: row?.leadAgentShadowEnabled ?? false,
  };
}

export function isBeingDeleted(org: Doc<"organizations">): boolean {
  return org.deletionRequestedAt !== undefined || org.destructivePurgeStartedAt !== undefined;
}

/** For super-admin writes to a dealership's AI rows: it must exist and not be on its way out. */
export async function assertOrgAcceptsAiWrites(ctx: QueryCtx, orgId: Id<"organizations">): Promise<void> {
  const org = await ctx.db.get(orgId);
  if (!org) throwAppError(AppErrorCode.ORG_NOT_FOUND, "Organization not found.");
  // A deletion in progress must not gain a row the purge may already have passed.
  if (isBeingDeleted(org)) throwAppError(AppErrorCode.VALIDATION_FAILED, "This organization is being deleted.");
}

/** Everything the /admin AI page shows. No secret material. */
export async function readAiControlState(ctx: QueryCtx) {
  const enabledRows = await ctx.db
    .query("aiOrgSettings")
    .withIndex("by_draftsEnabled", (q) => q.eq("draftsEnabled", true))
    // One row more than the limit: its presence is how the page knows the list was cut.
    .take(ENABLED_ORGS_LIMIT + 1);
  const truncated = enabledRows.length > ENABLED_ORGS_LIMIT;
  const enabledOrgs: { orgId: Id<"organizations">; name: string }[] = [];
  for (const row of enabledRows.slice(0, ENABLED_ORGS_LIMIT)) {
    const org = await ctx.db.get(row.orgId);
    if (org) enabledOrgs.push({ orgId: org._id, name: org.name });
  }
  return {
    encryptionConfigured: isEncryptionConfigured(getValidatedEnv().AI_KEY_ENCRYPTION_KEY),
    draftsEnabled: await readMasterSwitch(ctx),
    providers: await readProviderStatuses(ctx),
    enabledOrgs,
    truncated,
  };
}

export async function setMasterSwitch(ctx: MutationCtx, actor: Doc<"users">, enabled: boolean): Promise<void> {
  const row = await ctx.db.query("aiSettings").first();
  const before = row?.draftsEnabled ?? false;
  if (row && before === enabled) return;
  if (!row && !enabled) return;
  const fields = { draftsEnabled: enabled, updatedAt: Date.now(), updatedBy: actor._id };
  let rowId: Id<"aiSettings">;
  if (row) {
    await ctx.db.patch(row._id, fields);
    rowId = row._id;
  } else {
    rowId = await ctx.db.insert("aiSettings", fields);
  }
  await logAdminAction(ctx, actor, {
    action: "ai_drafts.master_switch",
    targetTable: "aiSettings",
    targetId: rowId,
    before: { draftsEnabled: before },
    after: { draftsEnabled: enabled },
  });
}

type OrgSwitchField = "draftsEnabled" | "leadAgentShadowEnabled";

/** Turns one per-dealership switch and leaves the other as it is. */
async function writeOrgSwitch(
  ctx: MutationCtx,
  actor: Doc<"users">,
  orgId: Id<"organizations">,
  { field, action, enabled }: { field: OrgSwitchField; action: string; enabled: boolean }
): Promise<void> {
  await assertOrgAcceptsAiWrites(ctx, orgId);
  const row = await orgSwitchRow(ctx, orgId);
  const before = row?.[field] ?? false;
  if (row && before === enabled) return;
  if (!row && !enabled) return;
  // Spelled out per switch: a computed key would widen the payload to any string key.
  const value = field === "draftsEnabled" ? { draftsEnabled: enabled } : { leadAgentShadowEnabled: enabled };
  const fields = { ...value, updatedAt: Date.now(), updatedBy: actor._id };
  let rowId: Id<"aiOrgSettings">;
  if (row) {
    await ctx.db.patch(row._id, fields);
    rowId = row._id;
  } else {
    rowId = await ctx.db.insert("aiOrgSettings", { orgId, draftsEnabled: false, ...fields });
  }
  await logAdminAction(ctx, actor, {
    action,
    targetTable: "aiOrgSettings",
    targetId: rowId,
    orgId,
    before: { [field]: before },
    after: { [field]: enabled },
  });
}

export async function setOrgSwitch(
  ctx: MutationCtx,
  actor: Doc<"users">,
  orgId: Id<"organizations">,
  enabled: boolean
): Promise<void> {
  await writeOrgSwitch(ctx, actor, orgId, { field: "draftsEnabled", action: "ai_drafts.org_switch", enabled });
}

export async function setOrgLeadAgentShadow(
  ctx: MutationCtx,
  actor: Doc<"users">,
  orgId: Id<"organizations">,
  enabled: boolean
): Promise<void> {
  await writeOrgSwitch(ctx, actor, orgId, { field: "leadAgentShadowEnabled", action: "lead_agent.shadow_switch", enabled });
}

/** The dealership's shadow switch alone: one indexed read, for the inbound message handlers. */
export async function isLeadShadowSwitchOn(ctx: QueryCtx, orgId: Id<"organizations">): Promise<boolean> {
  return (await orgSwitchRow(ctx, orgId))?.leadAgentShadowEnabled ?? false;
}

/** Platform switch on AND the dealership's shadow switch on. A missing row reads as off. */
export async function isLeadShadowEnabledForOrg(ctx: QueryCtx, orgId: Id<"organizations">): Promise<boolean> {
  return (await readMasterSwitch(ctx)) && (await isLeadShadowSwitchOn(ctx, orgId));
}

/**
 * The one gate for AI drafts: platform switch on AND dealership switch on AND
 * an Anthropic key stored. A missing row at any step reads as off.
 */
export async function isAiDraftEnabledForOrg(ctx: QueryCtx, orgId: Id<"organizations">): Promise<boolean> {
  if (!(await readMasterSwitch(ctx))) return false;
  if (!(await orgSwitchRow(ctx, orgId))?.draftsEnabled) return false;
  return await isProviderKeySet(ctx, "anthropic");
}
