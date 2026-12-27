import { ConvexError, v } from "convex/values";
import { internalQuery, type QueryCtx } from "../_generated/server";
import type { Infer } from "convex/values";
import { internalMutation } from "../functions";
import { requireOwnedRow, requireOwner } from "../utils/tenancy";
import { META_ADS_MESSAGES } from "./metaConnectionErrors";
import { findConnection, isCheckableOrg, orgAccounts, sealedTokenOf } from "./metaConnectionInternal";
import { isCurrent } from "./metaOwnershipStatus";
import { requireMetaAdsPilotOrg } from "./metaPilot";
import { adOwnershipCountFields } from "../schema/ads.schema";

/**
 * SCRUM-1171 S3a: the two writes of an ownership check, reachable only from `metaOwnershipCheck.ts`.
 * No argument or result carries ad identity other than the numbers of the `unknown` ads.
 */

/** Longer than a run can read (`CHECK_BUDGET_MS`), so two runs of one identity never overlap. */
export const CHECK_COOLDOWN_MS = 10 * 60_000;

/**
 * Admits one run and returns everything it works from, read in one transaction: the sealed token, the
 * identity, the fence pair and the selected accounts. The same identity on the same connection may not
 * start again within the cooldown.
 */
export const startOwnershipCheck = internalMutation({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireOwner(ctx, args.orgId);
    requireMetaAdsPilotOrg(args.orgId);
    const row = await findConnection(ctx, args.orgId);
    const sealed = sealedTokenOf(row);
    if (!row || !sealed) throw new ConvexError(META_ADS_MESSAGES.notConnected);
    const { identityPageId, identityVersion } = row;
    if (identityPageId === undefined || identityVersion === undefined) throw new ConvexError(META_ADS_MESSAGES.identityMissing);
    const accounts = (await orgAccounts(ctx, args.orgId)).filter((account) => account.reasonCode !== "deselected");
    if (accounts.length === 0) throw new ConvexError(META_ADS_MESSAGES.noAccounts);

    const now = Date.now();
    // A reconnect replaces the row, so a new generation has no stamp.
    if (row.ownershipCheckIdentityVersion === identityVersion && now - (row.ownershipCheckStartedAt ?? 0) < CHECK_COOLDOWN_MS) {
      throw new ConvexError(META_ADS_MESSAGES.checkTooSoon);
    }
    await ctx.db.patch(row._id, { ownershipCheckStartedAt: now, ownershipCheckIdentityVersion: identityVersion });
    return {
      generation: row.generation,
      identityVersion,
      identity: { pageId: identityPageId, instagramId: row.identityInstagramId },
      sealed,
      accounts: accounts.map((account) => ({ accountId: account._id, metaAccountId: account.metaAccountId })),
    };
  },
});

export const ownershipOutcomeValidator = v.union(
  v.object({ kind: v.literal("ok"), ...adOwnershipCountFields }),
  v.object({ kind: v.literal("failed"), reasonCode: v.string() })
);

const ownershipScope = {
  orgId: v.id("organizations"),
  accountId: v.id("metaAdAccounts"),
  generation: v.number(),
  identityVersion: v.number(),
};
const ownershipScopeValidator = v.object(ownershipScope);
const OWNERSHIP_ACCOUNT_NOT_FOUND = "Ad account not found.";

async function checkScope(ctx: QueryCtx, scope: Infer<typeof ownershipScopeValidator>) {
  if (!isCurrent(await findConnection(ctx, scope.orgId), scope)) return { kind: "stop" } as const;
  if (!(await isCheckableOrg(ctx, scope.orgId))) return { kind: "stop" } as const;
  try {
    const account = await requireOwnedRow(ctx, scope.orgId, "metaAdAccounts", scope.accountId, OWNERSHIP_ACCOUNT_NOT_FOUND);
    if (account.reasonCode !== "deselected") return { kind: "current", account } as const;
  } catch (error) {
    if (!(error instanceof ConvexError && error.data === OWNERSHIP_ACCOUNT_NOT_FOUND)) throw error;
  }
  return { kind: "drop" } as const;
}

export const canReadOwnershipPage = internalQuery({
  args: ownershipScope,
  returns: v.boolean(),
  handler: async (ctx, scope) => (await checkScope(ctx, scope)).kind === "current",
});

/**
 * Writes one account's result. Dropped unless the connection, the identity, the pilot list, the org and
 * the account's selection are still what the run started from. A failure stores no counts.
 */
export const recordOwnership = internalMutation({
  args: {
    // Declare tenant and row IDs here so the tenant-write audit includes this mutation.
    orgId: v.id("organizations"),
    accountId: v.id("metaAdAccounts"),
    generation: ownershipScope.generation,
    identityVersion: ownershipScope.identityVersion,
    outcome: ownershipOutcomeValidator,
  },
  handler: async (ctx, args): Promise<{ applied: boolean; stop?: true }> => {
    const scope = await checkScope(ctx, args);
    if (scope.kind === "stop") return { applied: false, stop: true };
    if (scope.kind === "drop") return { applied: false };
    const { account } = scope;
    const fence = { generation: args.generation, identityVersion: args.identityVersion };

    const now = Date.now();
    const outcome = args.outcome;
    if (outcome.kind === "failed") {
      await ctx.db.patch(account._id, { ownershipFailure: { reasonCode: outcome.reasonCode, at: now, ...fence } });
    } else {
      const { kind: _kind, ...counts } = outcome;
      const revision = (account.ownershipCheck?.revision ?? 0) + 1;
      await ctx.db.patch(account._id, { ownershipCheck: { ...counts, checkedAt: now, revision, ...fence }, ownershipFailure: undefined });
    }
    return { applied: true };
  },
});
