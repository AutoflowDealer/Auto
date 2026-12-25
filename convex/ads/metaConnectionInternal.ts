import { ConvexError, v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { internalMutation } from "../functions";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireOwner } from "../utils/tenancy";
import { writeAuditLog } from "../utils/auditLog";
import { isMetaAdsPilotOrg, metaAdsPilotOrgIds, requireMetaAdsPilotOrg } from "./metaPilot";
import { META_ADS_MESSAGES, throwStaleConnection } from "./metaConnectionErrors";
import type { DiscoveredAdAccount, MetaAdsReasonCode } from "./metaGraph";

/**
 * SCRUM-1171 S2: the internal half of the Meta ads connection. Every function here is reachable only
 * from the actions in `metaConnection.ts` / `metaHealth.ts`. None receives a plaintext token: the
 * connect action seals it first, so a mutation argument holds only ciphertext, iv and key version.
 */

/** `selectAccounts`, the only inserter, refuses to pass this, so `orgAccounts` always reads every row. */
export const MAX_ACCOUNT_ROWS = 2000;

const discoveredAccountValidator = v.object({
  accountId: v.string(),
  name: v.string(),
  currency: v.string(),
  accountStatus: v.number(),
});

export async function orgAccounts(ctx: QueryCtx | MutationCtx, orgId: Doc<"organizations">["_id"]) {
  return await ctx.db.query("metaAdAccounts").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(MAX_ACCOUNT_ROWS);
}

/** What the picker stores and shows: an allowlist of an account's fields. */
export function toPendingAccounts(accounts: readonly { accountId: string; name: string; currency: string }[]) {
  return accounts.map((a) => ({ accountId: a.accountId, name: a.name, currency: a.currency }));
}

/**
 * Applies a COMPLETE account list to the already selected accounts: a listed one is healthy with its
 * current name and Meta status, an unlisted one is lost, a deselected one is left alone.
 */
async function applyAccountList(
  ctx: MutationCtx,
  orgId: Doc<"organizations">["_id"],
  listed: readonly DiscoveredAdAccount[],
  now: number
): Promise<void> {
  const seen = new Map(listed.map((a) => [a.accountId, a]));
  const unavailable: MetaAdsReasonCode = "account_unavailable";
  for (const account of await orgAccounts(ctx, orgId)) {
    if (account.reasonCode === "deselected") continue;
    const found = seen.get(account.metaAccountId);
    if (found) {
      await ctx.db.patch(account._id, {
        status: "healthy",
        reasonCode: undefined,
        metaAccountStatus: found.accountStatus,
        name: found.name,
        updatedAt: now,
      });
    } else {
      await ctx.db.patch(account._id, { status: "lost", reasonCode: unavailable, updatedAt: now });
    }
  }
}

export async function findConnection(ctx: QueryCtx, orgId: Doc<"organizations">["_id"]): Promise<Doc<"metaAdConnections"> | null> {
  return await ctx.db.query("metaAdConnections").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique();
}

/** A background read of Meta may run, and write, only for a pilot org that exists and is not suspended. */
export async function isCheckableOrg(ctx: QueryCtx, orgId: Doc<"organizations">["_id"]): Promise<boolean> {
  if (!isMetaAdsPilotOrg(orgId)) return false;
  const org = await ctx.db.get(orgId);
  return org !== null && !org.suspended;
}

/** One audit row per owner change, in the caller's transaction. `after` never holds the token, ciphertext or iv. */
export async function auditConnection(
  ctx: MutationCtx,
  actor: Doc<"users">,
  action: "connect" | "reconnect" | "select_accounts" | "disconnect",
  connectionId: Doc<"metaAdConnections">["_id"],
  orgId: Doc<"organizations">["_id"],
  after: { status: Doc<"metaAdConnections">["status"]; generation: number } & (
    | { accountCount: number }
    | { accountIds: string[] }
  )
): Promise<void> {
  await writeAuditLog(ctx, actor, { action: `metaAds.${action}`, targetTable: "metaAdConnections", targetId: connectionId, orgId, after });
}

/**
 * Owner and pilot admission for the connect action. Returns the org id and the generation the action
 * started from. `orgId` is a plain string here: a `v.id` validator error prints the value it refused,
 * which would print a token pasted into the wrong field.
 */
export const authorizeConnect = internalQuery({
  args: { orgId: v.string() },
  handler: async (ctx, args): Promise<{ orgId: Doc<"organizations">["_id"]; generation: number }> => {
    const orgId = ctx.db.normalizeId("organizations", args.orgId);
    if (!orgId) throw new ConvexError(META_ADS_MESSAGES.tokenFormat);
    await requireOwner(ctx, orgId);
    requireMetaAdsPilotOrg(orgId);
    const row = await findConnection(ctx, orgId);
    return { orgId, generation: row?.generation ?? 0 };
  },
});

/**
 * Stores the sealed token and the discovered accounts. Owner and pilot are re-checked here (the
 * action's check may be stale), and the write is dropped when the generation moved since the action
 * started, so a connect admitted before a disconnect cannot restore a token afterwards.
 */
export const saveConnection = internalMutation({
  args: {
    orgId: v.id("organizations"),
    expectedGeneration: v.number(),
    ciphertext: v.string(),
    iv: v.string(),
    keyVersion: v.number(),
    accounts: v.array(discoveredAccountValidator),
  },
  handler: async (ctx, args): Promise<{ generation: number }> => {
    const { user } = await requireOwner(ctx, args.orgId);
    requireMetaAdsPilotOrg(args.orgId);
    const row = await findConnection(ctx, args.orgId);
    const current = row?.generation ?? 0;
    if (current !== args.expectedGeneration) throwStaleConnection();
    const now = Date.now();
    const fields = {
      orgId: args.orgId,
      generation: current + 1,
      status: "healthy" as const,
      ciphertext: args.ciphertext,
      iv: args.iv,
      keyVersion: args.keyVersion,
      pendingAccounts: toPendingAccounts(args.accounts),
      connectedAt: now,
      lastCheckedAt: now,
      // The dealership's identity is not the token's: a reconnect keeps it.
      identityPageId: row?.identityPageId,
      identityInstagramId: row?.identityInstagramId,
      identityVersion: row?.identityVersion,
      updatedAt: now,
    };
    let connectionId = row?._id;
    if (connectionId) await ctx.db.replace(connectionId, fields);
    else connectionId = await ctx.db.insert("metaAdConnections", fields);
    await applyAccountList(ctx, args.orgId, args.accounts, now);
    await auditConnection(ctx, user, row?.ciphertext ? "reconnect" : "connect", connectionId, args.orgId, {
      status: fields.status,
      generation: fields.generation,
      accountCount: args.accounts.length,
    });
    return { generation: current + 1 };
  },
});

/** The sealed token a background read may use: stored complete, on a connection that is healthy or failed. */
export function sealedTokenOf(row: Doc<"metaAdConnections"> | null) {
  if (!row?.ciphertext || !row.iv || row.keyVersion === undefined) return null;
  if (row.status !== "healthy" && row.status !== "failed") return null;
  return { ciphertext: row.ciphertext, iv: row.iv, keyVersion: row.keyVersion };
}

/** The sealed token for a health check, or null when there is nothing to check. */
export const readSealedForHealth = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    if (!(await isCheckableOrg(ctx, args.orgId))) return null;
    const row = await findConnection(ctx, args.orgId);
    const sealed = sealedTokenOf(row);
    return row && sealed ? { generation: row.generation, ...sealed } : null;
  },
});

/** Orgs the daily check should visit: one id per live connection, never a token. */
export const listOrgsToCheck = internalQuery({
  args: {},
  handler: async (ctx) => {
    const orgIds: Doc<"organizations">["_id"][] = [];
    // Driven by the pilot list, so rows of other or disconnected orgs cannot push a live one out.
    for (const entry of new Set(metaAdsPilotOrgIds())) {
      const orgId = ctx.db.normalizeId("organizations", entry);
      if (!orgId) continue;
      const row = await findConnection(ctx, orgId);
      if (row?.ciphertext !== undefined && (row.status === "healthy" || row.status === "failed")) orgIds.push(orgId);
    }
    return orgIds;
  },
});

export const healthOutcomeValidator = v.union(
  v.object({ kind: v.literal("ok"), accounts: v.array(discoveredAccountValidator) }),
  v.object({ kind: v.literal("lost"), reasonCode: v.string() }),
  v.object({ kind: v.literal("failed"), reasonCode: v.string() })
);

/**
 * Writes one health result. Dropped when the generation moved (disconnect or reconnect since the
 * check started). Never touches campaigns, insights or the two sync clocks: a failed check must not
 * erase history (D9, D11).
 */
export const recordHealth = internalMutation({
  args: { orgId: v.id("organizations"), generation: v.number(), outcome: healthOutcomeValidator },
  handler: async (ctx, args): Promise<{ applied: boolean }> => {
    const row = await findConnection(ctx, args.orgId);
    if (!row || row.generation !== args.generation || row.status === "disconnected") return { applied: false };
    if (!(await isCheckableOrg(ctx, args.orgId))) return { applied: false };
    const now = Date.now();
    const outcome = args.outcome;
    if (outcome.kind === "failed") {
      await ctx.db.patch(row._id, { status: "failed", reasonCode: outcome.reasonCode, lastCheckedAt: now, updatedAt: now });
      return { applied: true };
    }
    if (outcome.kind === "lost") {
      await ctx.db.patch(row._id, { status: "lost", reasonCode: outcome.reasonCode, lastCheckedAt: now, updatedAt: now });
      for (const account of await orgAccounts(ctx, args.orgId)) {
        if (account.reasonCode === "deselected") continue;
        await ctx.db.patch(account._id, { status: "lost", reasonCode: outcome.reasonCode, updatedAt: now });
      }
      return { applied: true };
    }
    // The enumeration is complete, so it also replaces what the picker offers.
    const pendingAccounts = toPendingAccounts(outcome.accounts);
    await ctx.db.patch(row._id, { status: "healthy", reasonCode: undefined, pendingAccounts, lastCheckedAt: now, updatedAt: now });
    await applyAccountList(ctx, args.orgId, outcome.accounts, now);
    return { applied: true };
  },
});
