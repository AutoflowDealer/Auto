import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { internalMutation } from "../functions";
import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireOwner } from "../utils/tenancy";
import { writeAuditLog } from "../utils/auditLog";
import { pendingAdAccountValidator } from "../schema/ads.schema";
import { isMetaAdsPilotOrg, requireMetaAdsPilotOrg } from "./metaPilot";
import { throwStaleConnection } from "./metaConnectionErrors";

/**
 * SCRUM-1171 S2: the internal half of the Meta ads connection. Every function here is reachable only
 * from the actions in `metaConnection.ts` / `metaHealth.ts`. None receives a plaintext token: the
 * connect action seals it first, so a mutation argument holds only ciphertext, iv and key version.
 */

const MAX_ACCOUNT_ROWS = 2000;
const MAX_CONNECTION_ROWS = 500;

export async function findConnection(ctx: QueryCtx, orgId: Doc<"organizations">["_id"]): Promise<Doc<"metaAdConnections"> | null> {
  return await ctx.db.query("metaAdConnections").withIndex("by_org", (q) => q.eq("orgId", orgId)).unique();
}

/** A health check may run, and write, only for a pilot org that exists and is not suspended. */
async function isCheckableOrg(ctx: QueryCtx, orgId: Doc<"organizations">["_id"]): Promise<boolean> {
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
  after: { status: Doc<"metaAdConnections">["status"]; generation: number; accountCount?: number; accountIds?: string[] }
): Promise<void> {
  await writeAuditLog(ctx, actor, { action: `metaAds.${action}`, targetTable: "metaAdConnections", targetId: connectionId, orgId, after });
}

/** Owner and pilot admission for the connect action. Returns the generation the action started from. */
export const authorizeConnect = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args): Promise<{ generation: number }> => {
    await requireOwner(ctx, args.orgId);
    requireMetaAdsPilotOrg(args.orgId);
    const row = await findConnection(ctx, args.orgId);
    return { generation: row?.generation ?? 0 };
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
    pendingAccounts: v.array(pendingAdAccountValidator),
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
      pendingAccounts: args.pendingAccounts,
      connectedAt: now,
      lastCheckedAt: now,
      updatedAt: now,
    };
    let connectionId = row?._id;
    if (connectionId) await ctx.db.replace(connectionId, fields);
    else connectionId = await ctx.db.insert("metaAdConnections", fields);
    await auditConnection(ctx, user, row?.ciphertext ? "reconnect" : "connect", connectionId, args.orgId, {
      status: fields.status,
      generation: fields.generation,
      accountCount: args.pendingAccounts.length,
    });
    return { generation: current + 1 };
  },
});

/** The sealed token for a health check, or null when there is nothing to check. */
export const readSealedForHealth = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    if (!(await isCheckableOrg(ctx, args.orgId))) return null;
    const row = await findConnection(ctx, args.orgId);
    if (!row || !row.ciphertext || !row.iv || row.keyVersion === undefined) return null;
    if (row.status === "disconnected" || row.status === "lost") return null;
    return { generation: row.generation, ciphertext: row.ciphertext, iv: row.iv, keyVersion: row.keyVersion };
  },
});

/** Orgs the daily check should visit: one id per live connection, never a token. */
export const listOrgsToCheck = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("metaAdConnections").take(MAX_CONNECTION_ROWS + 1);
    if (rows.length > MAX_CONNECTION_ROWS) console.warn("Meta ads health check: more connections exist than one run can visit.");
    return rows
      .slice(0, MAX_CONNECTION_ROWS)
      .filter((row) => row.ciphertext !== undefined && (row.status === "healthy" || row.status === "failed"))
      .map((row) => row.orgId);
  },
});

export const healthOutcomeValidator = v.union(
  v.object({
    kind: v.literal("ok"),
    accounts: v.array(
      v.object({ accountId: v.string(), name: v.string(), currency: v.string(), accountStatus: v.number() })
    ),
  }),
  v.object({ kind: v.literal("lost"), reasonCode: v.string() }),
  v.object({ kind: v.literal("failed"), reasonCode: v.string() })
);

async function orgAccounts(ctx: QueryCtx | MutationCtx, orgId: Doc<"organizations">["_id"]) {
  return await ctx.db.query("metaAdAccounts").withIndex("by_org", (q) => q.eq("orgId", orgId)).take(MAX_ACCOUNT_ROWS);
}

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
    const accounts = await orgAccounts(ctx, args.orgId);
    if (outcome.kind === "lost") {
      await ctx.db.patch(row._id, { status: "lost", reasonCode: outcome.reasonCode, lastCheckedAt: now, updatedAt: now });
      for (const account of accounts) {
        if (account.reasonCode === "deselected") continue;
        await ctx.db.patch(account._id, { status: "lost", reasonCode: outcome.reasonCode, updatedAt: now });
      }
      return { applied: true };
    }
    const seen = new Map(outcome.accounts.map((a) => [a.accountId, a]));
    // The enumeration is complete, so it also replaces what the picker offers.
    const pendingAccounts = outcome.accounts.map((a) => ({ accountId: a.accountId, name: a.name, currency: a.currency }));
    await ctx.db.patch(row._id, { status: "healthy", reasonCode: undefined, pendingAccounts, lastCheckedAt: now, updatedAt: now });
    for (const account of accounts) {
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
        await ctx.db.patch(account._id, { status: "lost", reasonCode: "account_unavailable", updatedAt: now });
      }
    }
    return { applied: true };
  },
});
