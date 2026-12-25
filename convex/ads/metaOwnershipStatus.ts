import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { adOwnershipCountFields } from "../schema/ads.schema";
import { sealedTokenOf } from "./metaConnectionInternal";

/**
 * SCRUM-1171 S3a: the ownership part of `getConnectionStatus`. The owner sees the confirmed ids, the
 * Page prefill and the numbers of the unknown ads; a holder of `view:ads_performance` sees counts only.
 */

export const ownershipStatusFields = {
  identityConfirmed: v.boolean(),
  identity: v.union(v.object({ pageId: v.string(), instagramId: v.union(v.string(), v.null()) }), v.null()),
  pagePrefill: v.union(v.object({ pageId: v.string(), pageName: v.union(v.string(), v.null()) }), v.null()),
};

export const accountOwnershipFields = {
  ownership: v.union(
    v.object({
      ...adOwnershipCountFields,
      checkedAt: v.number(),
      outOfDate: v.boolean(),
    }),
    v.null()
  ),
  ownershipFailure: v.union(v.object({ reasonCode: v.string(), at: v.number() }), v.null()),
};

type Connection = Doc<"metaAdConnections"> | null;

/** Whether a stored result was produced by the connection and identity that are in force now. */
export function isCurrent(row: Connection, result: { generation: number; identityVersion: number }): boolean {
  return (
    row !== null &&
    sealedTokenOf(row) !== null &&
    row.generation === result.generation &&
    row.identityVersion === result.identityVersion
  );
}

export function accountOwnership(row: Connection, account: Doc<"metaAdAccounts">, isOwner: boolean) {
  const deselected = account.reasonCode === "deselected";
  const check = deselected ? undefined : account.ownershipCheck;
  const failure = deselected ? undefined : account.ownershipFailure;
  const current = check !== undefined && isCurrent(row, check);
  return {
    ownership: check
      ? {
          oursCount: check.oursCount,
          notOursCount: check.notOursCount,
          unknownCount: check.unknownCount,
          // Ads stored under another identity are not listed until they are classified again.
          unknownAdIds: isOwner && current ? check.unknownAdIds : [],
          checkedAt: check.checkedAt,
          outOfDate: !current,
        }
      : null,
    ownershipFailure: failure && isCurrent(row, failure) ? { reasonCode: failure.reasonCode, at: failure.at } : null,
  };
}

export async function ownershipStatus(ctx: QueryCtx, orgId: Doc<"organizations">["_id"], row: Connection, isOwner: boolean) {
  const pageId = row?.identityPageId;
  const settings = isOwner
    ? await ctx.db.query("orgSettings").withIndex("by_org", (q) => q.eq("orgId", orgId)).first()
    : null;
  return {
    identityConfirmed: pageId !== undefined,
    identity: isOwner && pageId !== undefined ? { pageId, instagramId: row?.identityInstagramId ?? null } : null,
    // Only these two fields leave the row: it also holds the Page access token.
    pagePrefill: settings?.facebookPageId
      ? { pageId: settings.facebookPageId, pageName: settings.facebookPageName ?? null }
      : null,
  };
}
