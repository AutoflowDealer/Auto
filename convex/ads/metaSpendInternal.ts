import { adDetail } from "../schema/ads.schema";
import { v } from "convex/values";
import { internalQuery, type MutationCtx, type QueryCtx } from "../_generated/server";
import { internalMutation } from "../functions";
import type { Doc, Id } from "../_generated/dataModel";
import { requireOwnedRow } from "../utils/tenancy";
import { isCurrent } from "./metaOwnershipStatus";
import { findConnection, isCheckableOrg, orgAccounts, sealedTokenOf } from "./metaConnectionInternal";
import { campaignDayValidator, isCurrentSpendFence, MAX_SPEND_ROWS, spendWindowValidator, type SpendWindow } from "./metaSpendData";

const fenceFields = { generation: v.number(), identityVersion: v.number() };
const targetFields = { orgId: v.id("organizations"), accountId: v.id("metaAdAccounts") };
const attemptFields = { ...fenceFields, selectionVersion: v.number(), startedAt: v.number(), currency: v.string(),
  ownershipRevision: v.optional(v.number()) };
type SpendAttempt = {
  orgId: Id<"organizations">;
  accountId: Id<"metaAdAccounts">;
  generation: number;
  identityVersion: number;
  selectionVersion: number;
  startedAt: number;
  currency: string;
  ownershipRevision?: number;
};

export function readyAccount(account: Doc<"metaAdAccounts">, connection: Doc<"metaAdConnections">): boolean {
  return account.status === "healthy" && account.reasonCode !== "deselected" &&
    account.ownershipCheck !== undefined && isCurrent(connection, account.ownershipCheck) &&
    !(account.ownershipFailure && isCurrent(connection, account.ownershipFailure));
}

export function currentSnapshot(connection: Doc<"metaAdConnections"> | null, account: Doc<"metaAdAccounts">) {
  const window = account.spendWindow;
  const attribution = account.spendAttribution;
  const verifiedAt = account.ownershipCheck?.checkedAt;
  const syncedAt = account.lastSpendSyncAt;
  const failure = account.spendFailure;
  const verifiedWithSnapshot = attribution?.ownershipRevision === undefined
    ? verifiedAt !== undefined && syncedAt !== undefined && syncedAt > verifiedAt
    : attribution.ownershipRevision === (account.ownershipCheck?.revision ?? 0);
  if (connection?.status !== "healthy" || !readyAccount(account, connection) || !window || !attribution ||
      !isCurrentSpendFence(connection, account, window) || window.currency !== account.currency ||
      !verifiedWithSnapshot ||
      (failure?.reason === "ownership_unavailable" && isCurrentSpendFence(connection, account, failure))) return null;
  return { window, attribution };
}

export const listVerifiedAccounts = internalQuery({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    if (!(await isCheckableOrg(ctx, orgId))) return [];
    const connection = await findConnection(ctx, orgId);
    if (connection?.status !== "healthy") return [];
    return (await orgAccounts(ctx, orgId)).filter((account) => readyAccount(account, connection)).map((account) => account._id);
  },
});

export const readSpendStart = internalQuery({
  args: targetFields,
  handler: async (ctx, { orgId, accountId }) => {
    if (!(await isCheckableOrg(ctx, orgId))) return null;
    const account = await requireOwnedRow(ctx, orgId, "metaAdAccounts", accountId, "Ad account unavailable.");
    const connection = await findConnection(ctx, orgId);
    const sealed = sealedTokenOf(connection);
    if (connection?.status !== "healthy" || !sealed || connection.identityVersion === undefined ||
        !connection.identityPageId || !readyAccount(account, connection)) return null;
    return { sealed, account: { metaAccountId: account.metaAccountId, currency: account.currency },
      generation: connection.generation, identityVersion: connection.identityVersion, selectionVersion: account.selectionVersion ?? 0,
      ownershipRevision: account.ownershipCheck?.revision ?? 0,
      identity: { pageId: connection.identityPageId, instagramId: connection.identityInstagramId } };
  },
});

async function isCurrentAttempt(ctx: QueryCtx, attempt: SpendAttempt, account: Doc<"metaAdAccounts">): Promise<boolean> {
  const row = await findConnection(ctx, attempt.orgId);
  return row?.status === "healthy" && isCurrent(row, attempt) && await isCheckableOrg(ctx, attempt.orgId) &&
    readyAccount(account, row) && account.currency === attempt.currency &&
    (account.ownershipCheck?.revision ?? 0) === (attempt.ownershipRevision ?? 0) &&
    (account.selectionVersion ?? 0) === attempt.selectionVersion &&
    (account.lastSpendAttemptStartedAt ?? 0) < attempt.startedAt;
}

export const canReadSpend = internalQuery({
  args: { ...targetFields, ...attemptFields },
  handler: async (ctx, args) => {
    const account = await requireOwnedRow(ctx, args.orgId, "metaAdAccounts", args.accountId, "Ad account unavailable.");
    return await isCurrentAttempt(ctx, args, account);
  },
});

export async function windowRows(ctx: QueryCtx, orgId: Id<"organizations">, accountId: Id<"metaAdAccounts">, window: SpendWindow) {
  return await ctx.db.query("adInsightsDaily")
    .withIndex("by_org_account_date", (q) => q.eq("orgId", orgId).eq("accountId", accountId)
      .gte("date", window.since).lte("date", window.until))
    .take(MAX_SPEND_ROWS + 1);
}

async function campaignRow(ctx: MutationCtx, args: SpendAttempt, metaCampaignId: string, name: string, now: number) {
  const campaign = await ctx.db.query("adCampaigns").withIndex("by_org_account_metaCampaign", (q) =>
    q.eq("orgId", args.orgId).eq("accountId", args.accountId).eq("metaCampaignId", metaCampaignId)).unique();
  if (campaign) {
    if (campaign.name !== name) await ctx.db.patch(campaign._id, { name, updatedAt: now });
    return campaign._id;
  }
  return await ctx.db.insert("adCampaigns", { orgId: args.orgId, accountId: args.accountId,
    metaCampaignId, name, status: "UNKNOWN", createdAt: now, updatedAt: now });
}

export const publishSpend = internalMutation({
  args: {
    orgId: v.id("organizations"),
    accountId: v.id("metaAdAccounts"),
    ...attemptFields,
    result: v.union(v.object({ kind: v.literal("failed"), reason: v.string() }),
      v.object({ kind: v.literal("ok"), details: v.optional(v.array(adDetail)), window: spendWindowValidator, days: v.array(campaignDayValidator),
        timeZone: v.string(), trackingSince: v.string(), mappingComplete: v.boolean(),
        ownedAdIds: v.optional(v.array(v.string())), ownedAdsComplete: v.optional(v.boolean()),
        links: v.array(v.object({ adId: v.string(), metaCampaignId: v.string() })) })),
  },
  handler: async (ctx, args) => {
    const account = await requireOwnedRow(ctx, args.orgId, "metaAdAccounts", args.accountId, "Ad account unavailable.");
    if (!(await isCurrentAttempt(ctx, args, account))) return false;
    const now = Date.now();
    const fence = { generation: args.generation, identityVersion: args.identityVersion, selectionVersion: args.selectionVersion };
    const fail = async (reason: string) => {
      await ctx.db.patch(account._id, {
        lastSpendAttemptStartedAt: args.startedAt, spendFailure: { ...fence, reason, at: now },
      });
      return false;
    };
    const { result } = args;
    if (result.kind === "failed") return await fail(result.reason);
    const previous = await windowRows(ctx, args.orgId, args.accountId, result.window);
    if (previous.length > MAX_SPEND_ROWS || result.days.length > MAX_SPEND_ROWS) return await fail("incomplete");
    const remaining = new Map(previous.map((row) => [`${row.campaignId}:${row.date}`, row]));
    const campaigns = new Map<string, Id<"adCampaigns">>();
    for (const day of [...result.days].sort((a, b) => b.date.localeCompare(a.date))) {
      let campaignId = campaigns.get(day.metaCampaignId);
      if (!campaignId) {
        campaignId = await campaignRow(ctx, args, day.metaCampaignId, day.name, now);
        campaigns.set(day.metaCampaignId, campaignId);
      }
      const key = `${campaignId}:${day.date}`;
      const existing = remaining.get(key);
      const values = { spendMinor: day.spendMinor, conversations: day.conversations, currency: args.currency, fetchedAt: now };
      if (existing) await ctx.db.patch(existing._id, values);
      else await ctx.db.insert("adInsightsDaily", { ...values, orgId: args.orgId, accountId: args.accountId,
        campaignId, date: day.date, metaLeads: 0 });
      remaining.delete(key);
    }
    for (const previousRow of remaining.values()) {
      // Keep other consumers' lead history. Only this run's rows appear in the spend report.
      await ctx.db.patch(previousRow._id, { spendMinor: 0, conversations: undefined });
    }
    const previousAttribution = account.spendAttribution;
    const prior = account.spendWindow;
    const sameScope = prior?.generation === fence.generation && prior.identityVersion === fence.identityVersion &&
      prior.selectionVersion === fence.selectionVersion;
    const trackingSince = sameScope && previousAttribution?.timeZone === result.timeZone ?
      previousAttribution.trackingSince : result.trackingSince;
    const ads = result.links.flatMap(({ adId, metaCampaignId }) => {
      const campaignId = campaigns.get(metaCampaignId);
      return campaignId ? [{ adId, campaignId }] : [];
    });
    await ctx.db.patch(account._id, {
      details: result.details,
      lastSpendSyncAt: now,
      lastSpendAttemptStartedAt: args.startedAt,
      spendWindow: { ...fence, ...result.window, currency: args.currency },
      spendAttribution: { timeZone: result.timeZone, trackingSince, mappingComplete: result.mappingComplete, ads,
        ownedAdIds: result.ownedAdIds, ownedAdsComplete: result.ownedAdsComplete, ownershipRevision: args.ownershipRevision },
      spendFailure: undefined,
    });
    return true;
  },
});
