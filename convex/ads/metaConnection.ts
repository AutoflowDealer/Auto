import { ConvexError, v } from "convex/values";
import { action, query } from "../_generated/server";
import { mutation } from "../functions";
import { internal } from "../_generated/api";
import { getValidatedEnv } from "../utils/env";
import {
  metaAdAccountStatusValidator,
  metaAdConnectionStatusValidator,
  pendingAdAccountValidator,
} from "../schema/ads.schema";
import { requireOwner, requireTenantAuth } from "../utils/tenancy";
import { PERMISSIONS, isSystemOwnerRole } from "../utils/permissions";
import { checkReadOnlyPermissions, enumerateAdAccounts } from "./metaGraph";
import { isMetaAdsEncryptionConfigured, sealMetaAdsToken } from "./metaAdsCrypto";
import { META_ADS_MESSAGES, rethrowFixed, throwBadSelection } from "./metaConnectionErrors";
import { ownershipStatus, ownershipStatusFields, accountOwnership, accountOwnershipFields } from "./metaOwnershipStatus";
import { MAX_ACCOUNT_ROWS, auditConnection, findConnection, orgAccounts, toPendingAccounts } from "./metaConnectionInternal";
import { isMetaAdsPilotOrg, requireMetaAdsPilotOrg } from "./metaPilot";
import { isCurrentSpendFence } from "./metaSpendData";

/**
 * SCRUM-1171 S2: the owner-facing surface of the Meta ads connection (docs/adr/2026-12-21-scrum1171-s2-*).
 * The owner pastes one read-only system-user token. There is no OAuth callback and no write endpoint.
 */

const TOKEN_MIN = 20;
const TOKEN_MAX = 600;
// Printable ASCII without space: Meta tokens contain nothing else.
const TOKEN_SHAPE = /^[\x21-\x7E]+$/;

/** Trims and shape-checks the pasted token. The refusal never echoes any part of it. */
function parseToken(raw: unknown): string {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (trimmed.length < TOKEN_MIN || trimmed.length > TOKEN_MAX || !TOKEN_SHAPE.test(trimmed)) {
    throw new ConvexError(META_ADS_MESSAGES.tokenFormat);
  }
  return trimmed;
}

/** Exactly `{ orgId, token }`, both strings. The refusal is fixed text that carries no part of the request. */
export function parseConnectRequest(request: unknown): { orgId: string; token: string } {
  const refuse = (): never => {
    throw new ConvexError(META_ADS_MESSAGES.tokenFormat);
  };
  if (typeof request !== "object" || request === null || Array.isArray(request)) return refuse();
  const prototype: unknown = Object.getPrototypeOf(request);
  if (prototype !== Object.prototype && prototype !== null) return refuse();
  const keys = Object.keys(request);
  if (keys.length !== 2 || !keys.includes("orgId") || !keys.includes("token")) return refuse();
  const { orgId, token } = request as { orgId?: unknown; token?: unknown };
  if (typeof orgId !== "string" || typeof token !== "string") return refuse();
  return { orgId, token };
}

/**
 * Connects (or reconnects) the org's Meta ads account. The WHOLE request is `v.any()` and parsed by hand:
 * an object validator still refuses a missing or extra field with a platform error that prints the whole
 * argument object, token included. The token is sealed here, in the action, before any mutation is called.
 */
export const connect = action({
  args: v.any(),
  returns: v.object({ generation: v.number(), accountCount: v.number() }),
  handler: async (ctx, request): Promise<{ generation: number; accountCount: number }> => {
    try {
      const { orgId: requested, token: pasted } = parseConnectRequest(request);
      const { orgId, generation } = await ctx.runQuery(internal.ads.metaConnectionInternal.authorizeConnect, { orgId: requested });
      const token = parseToken(pasted);
      const masterKey = getValidatedEnv().META_ADS_ENCRYPTION_KEY;
      if (!isMetaAdsEncryptionConfigured(masterKey)) throw new ConvexError(META_ADS_MESSAGES.notConfigured);

      const permissions = await checkReadOnlyPermissions(token);
      if (permissions.kind === "lost") throw new ConvexError(META_ADS_MESSAGES.tokenRejected);
      if (permissions.kind === "failed") {
        if (permissions.reasonCode === "not_read_only") throw new ConvexError(META_ADS_MESSAGES.notReadOnly);
        if (permissions.reasonCode === "missing_ads_read") throw new ConvexError(META_ADS_MESSAGES.missingAdsRead);
        throw new ConvexError(META_ADS_MESSAGES.metaUnavailable);
      }
      const accounts = await enumerateAdAccounts(token);
      if (accounts.kind === "lost") throw new ConvexError(META_ADS_MESSAGES.tokenRejected);
      if (accounts.kind === "failed") throw new ConvexError(META_ADS_MESSAGES.metaUnavailable);

      const sealed = await sealMetaAdsToken({ orgId, plaintext: token, masterKey });
      const saved = await ctx.runMutation(internal.ads.metaConnectionInternal.saveConnection, {
        orgId,
        expectedGeneration: generation,
        ciphertext: sealed.ciphertext,
        iv: sealed.iv,
        keyVersion: sealed.keyVersion,
        accounts: accounts.value,
      });
      return { generation: saved.generation, accountCount: accounts.value.length };
    } catch (error) {
      return rethrowFixed("Meta ads connect failed", error);
    }
  },
});

/**
 * Chooses which discovered ad accounts AutoFlow reads. Every id must be in the pending list of the
 * current generation or nothing is written. Existing account rows keep their ids so history stays
 * valid; accounts left out are kept as `lost` / `deselected`, never deleted.
 */
export const selectAccounts = mutation({
  args: { orgId: v.id("organizations"), generation: v.number(), accountIds: v.array(v.string()) },
  returns: v.object({ selected: v.number() }),
  handler: async (ctx, args): Promise<{ selected: number }> => {
    try {
      const { user } = await requireOwner(ctx, args.orgId);
      requireMetaAdsPilotOrg(args.orgId);
      const row = await findConnection(ctx, args.orgId);
      if (!row || row.status !== "healthy" || row.generation !== args.generation) throwBadSelection();
      const wanted = [...new Set(args.accountIds)];
      const pending = new Map(row.pendingAccounts.map((a) => [a.accountId, a]));
      if (wanted.length === 0 || wanted.some((id) => !pending.has(id))) throwBadSelection();

      const now = Date.now();
      const existing = await orgAccounts(ctx, args.orgId);
      const byMeta = new Map(existing.map((a) => [a.metaAccountId, a]));
      // Refused before any write: a row past the limit would be invisible to later reads.
      const added = wanted.filter((id) => !byMeta.has(id)).length;
      if (existing.length + added > MAX_ACCOUNT_ROWS) throw new ConvexError(META_ADS_MESSAGES.accountLimit);
      for (const id of wanted) {
        const found = pending.get(id)!;
        const have = byMeta.get(id);
        if (have) {
          await ctx.db.patch(have._id, { name: found.name, currency: found.currency, status: "healthy", reasonCode: undefined, updatedAt: now });
        } else {
          await ctx.db.insert("metaAdAccounts", {
            orgId: args.orgId,
            metaAccountId: id,
            name: found.name,
            currency: found.currency,
            status: "healthy",
            createdAt: now,
            updatedAt: now,
          });
        }
      }
      for (const have of existing) {
        if (!wanted.includes(have.metaAccountId)) {
          await ctx.db.patch(have._id, {
            status: "lost", reasonCode: "deselected", updatedAt: now,
            selectionVersion: (have.selectionVersion ?? 0) + (have.reasonCode === "deselected" ? 0 : 1),
          });
        }
      }
      await auditConnection(ctx, user, "select_accounts", row._id, args.orgId, {
        status: row.status,
        generation: row.generation,
        accountIds: wanted,
      });
      return { selected: wanted.length };
    } catch (error) {
      return rethrowFixed("Meta ads account selection failed", error);
    }
  },
});

/**
 * Clears the sealed token and bumps the generation so any result already in flight is dropped. With no
 * row yet it still writes a `disconnected` row, because a first connect may be in flight. `true` means
 * the org is now disconnected, whether or not a token was stored.
 */
export const disconnect = mutation({
  args: { orgId: v.id("organizations") },
  returns: v.object({ disconnected: v.boolean() }),
  handler: async (ctx, args): Promise<{ disconnected: boolean }> => {
    try {
      const { user } = await requireOwner(ctx, args.orgId);
      requireMetaAdsPilotOrg(args.orgId);
      const row = await findConnection(ctx, args.orgId);
      const fields = {
        orgId: args.orgId,
        generation: (row?.generation ?? 0) + 1,
        status: "disconnected" as const,
        pendingAccounts: [],
        // The confirmed ids are released; the version is kept so it never goes back.
        identityVersion: row?.identityVersion,
        updatedAt: Date.now(),
      };
      let connectionId = row?._id;
      if (connectionId) await ctx.db.replace(connectionId, fields);
      else connectionId = await ctx.db.insert("metaAdConnections", fields);
      await auditConnection(ctx, user, "disconnect", connectionId, args.orgId, {
        status: fields.status,
        generation: fields.generation,
        // How many accounts the removed token could read.
        accountCount: row?.pendingAccounts.length ?? 0,
      });
      return { disconnected: true };
    } catch (error) {
      return rethrowFixed("Meta ads disconnect failed", error);
    }
  },
});

/** The page can explain a closed pilot without requesting any account data.
 * This is only a display hint. Status reads and writes keep their own pilot checks. */
export const getAvailability = query({
  args: { orgId: v.id("organizations") },
  returns: v.boolean(),
  handler: async (ctx, { orgId }) => {
    try {
      await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_ADS_PERFORMANCE]);
      return isMetaAdsPilotOrg(orgId);
    } catch (error) {
      return rethrowFixed("Meta ads availability read failed", error);
    }
  },
});

/**
 * Allowlisted projection for the settings card and, later, the dashboard. The owner and holders of
 * `view:ads_performance` read status and accounts; only the owner also sees the pending picker list.
 * Never returns ciphertext, iv, key version or anything else outside this list.
 */
export const getConnectionStatus = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    status: metaAdConnectionStatusValidator,
    reasonCode: v.union(v.string(), v.null()),
    generation: v.number(),
    connectedAt: v.union(v.number(), v.null()),
    lastCheckedAt: v.union(v.number(), v.null()),
    pendingAccounts: v.array(pendingAdAccountValidator),
    accounts: v.array(
      v.object({
        accountId: v.string(),
        name: v.string(),
        currency: v.string(),
        status: metaAdAccountStatusValidator,
        reasonCode: v.union(v.string(), v.null()),
        metaAccountStatus: v.union(v.number(), v.null()),
        lastSpendSyncAt: v.union(v.number(), v.null()),
        lastLeadsSyncAt: v.union(v.number(), v.null()),
        ...accountOwnershipFields,
      })
    ),
    ...ownershipStatusFields,
  }),
  handler: async (ctx, args) => {
    try {
      const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_ADS_PERFORMANCE]);
      requireMetaAdsPilotOrg(args.orgId);
      const row = await findConnection(ctx, args.orgId);
      const accounts = await orgAccounts(ctx, args.orgId);
      const isOwner = isSystemOwnerRole(role);
      return {
        status: row?.status ?? ("disconnected" as const),
        reasonCode: row?.reasonCode ?? null,
        generation: row?.generation ?? 0,
        connectedAt: row?.connectedAt ?? null,
        lastCheckedAt: row?.lastCheckedAt ?? null,
        pendingAccounts: isOwner ? toPendingAccounts(row?.pendingAccounts ?? []) : [],
        accounts: accounts.map((a) => ({
          accountId: a.metaAccountId,
          name: a.name,
          currency: a.currency,
          status: a.status,
          reasonCode: a.reasonCode ?? null,
          metaAccountStatus: a.metaAccountStatus ?? null,
          lastSpendSyncAt: a.spendWindow &&
            (!isCurrentSpendFence(row, a, a.spendWindow) || a.currency !== a.spendWindow.currency)
            ? null : a.lastSpendSyncAt ?? null,
          lastLeadsSyncAt: a.lastLeadsSyncAt ?? null,
          ...accountOwnership(row, a, isOwner),
        })),
        ...(await ownershipStatus(ctx, args.orgId, row, isOwner)),
      };
    } catch (error) {
      return rethrowFixed("Meta ads status read failed", error);
    }
  },
});
