import { ConvexError, v, type Infer } from "convex/values";
import { action } from "../_generated/server";
import { mutation } from "../functions";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { requireOwner } from "../utils/tenancy";
import { writeAuditLog } from "../utils/auditLog";
import { getValidatedEnv } from "../utils/env";
import { openStoredMetaAdsToken } from "./metaAdsCrypto";
import { classifyAd, type AdOwnership, type ConfirmedIdentity } from "./metaAdOwnership";
import { META_ADS_MESSAGES, rethrowFixed } from "./metaConnectionErrors";
import { findConnection, sealedTokenOf } from "./metaConnectionInternal";
import { enumerateAccountAds, type AccountAd } from "./metaGraph";
import { requireMetaAdsPilotOrg } from "./metaPilot";

/**
 * SCRUM-1171 S3a: the owner confirms which Page is the dealership's, then checks which ads of the
 * selected accounts are theirs (docs/adr/2026-12-25-scrum1171-s3-ad-ownership.md). Reads Meta, never writes to it.
 */

const IDENTITY_ID = /^[0-9]{5,32}$/;
export const UNKNOWN_IDS_STORED = 100;
/** How long one run may keep starting reads; an action is stopped by Convex at ten minutes. */
export const CHECK_BUDGET_MS = 8 * 60_000;

function parseIdentityId(value: string): string {
  const trimmed = value.trim();
  if (!IDENTITY_ID.test(trimmed)) throw new ConvexError(META_ADS_MESSAGES.identityFormat);
  return trimmed;
}

/**
 * A Page belongs to one organization: refused when another one confirmed it here, or has it connected
 * to Facebook (the `assertFacebookPageFree` pattern, SCRUM-622). The refusal never says who holds it.
 */
async function assertAdsPageFree(ctx: MutationCtx, orgId: Id<"organizations">, pageId: string): Promise<void> {
  const claims = await ctx.db
    .query("metaAdConnections")
    .withIndex("by_identityPageId", (q) => q.eq("identityPageId", pageId))
    .take(2);
  const connected = await ctx.db
    .query("orgSettings")
    .withIndex("by_facebook_page_id", (q) => q.eq("facebookPageId", pageId))
    .take(2);
  if ([...claims, ...connected].some((holder) => holder.orgId !== orgId)) throw new ConvexError(META_ADS_MESSAGES.pageInUse);
}

/** Sets the whole identity: an omitted Instagram id removes it. The version moves only when an id changes. */
export const confirmIdentity = mutation({
  args: { orgId: v.id("organizations"), pageId: v.string(), instagramId: v.optional(v.string()) },
  returns: v.object({ identityVersion: v.number() }),
  handler: async (ctx, args): Promise<{ identityVersion: number }> => {
    try {
      const { user } = await requireOwner(ctx, args.orgId);
      requireMetaAdsPilotOrg(args.orgId);
      const row = await findConnection(ctx, args.orgId);
      if (!row || !sealedTokenOf(row)) throw new ConvexError(META_ADS_MESSAGES.notConnected);
      const pageId = parseIdentityId(args.pageId);
      const instagramId = args.instagramId === undefined ? undefined : parseIdentityId(args.instagramId);
      const version = row.identityVersion ?? 0;
      if (row.identityPageId === pageId && row.identityInstagramId === instagramId) return { identityVersion: version };
      await assertAdsPageFree(ctx, args.orgId, pageId);
      const identityVersion = version + 1;
      await ctx.db.patch(row._id, { identityPageId: pageId, identityInstagramId: instagramId, identityVersion, updatedAt: Date.now() });
      await writeAuditLog(ctx, user, {
        action: "metaAds.confirm_identity",
        targetTable: "metaAdConnections",
        targetId: row._id,
        orgId: args.orgId,
        after: { pageId, instagramId: instagramId ?? null, identityVersion },
      });
      return { identityVersion };
    } catch (error) {
      return rethrowFixed("Meta ads identity confirmation failed", error);
    }
  },
});

/** An ad listed twice with two answers is unknown. */
function classifyById(ads: readonly AccountAd[], identity: ConfirmedIdentity) {
  const byId = new Map<string, AdOwnership>();
  for (const { adId, signals } of ads) {
    const next = classifyAd(signals, identity);
    const seen = byId.get(adId);
    byId.set(adId, seen === undefined || seen === next ? next : "unknown");
  }
  return byId;
}

/** Three counts and the bounded numbers of the unknown ads. */
function tally(byId: ReadonlyMap<string, AdOwnership>) {
  const counts = { ours: 0, not_ours: 0, unknown: 0 };
  const unknownAdIds: string[] = [];
  for (const [adId, ownership] of byId) {
    counts[ownership] += 1;
    if (ownership === "unknown" && unknownAdIds.length < UNKNOWN_IDS_STORED) unknownAdIds.push(adId);
  }
  return { oursCount: counts.ours, notOursCount: counts.not_ours, unknownCount: counts.unknown, unknownAdIds };
}

const MAX_SAMPLE_ADS = 20;
const META_OBJECT_ID = /^[0-9]{1,32}$/;
const validationSample = v.object({
  metaAccountId: v.string(),
  expectedBloomIds: v.array(v.string()),
  expectedOtherIds: v.array(v.string()),
});
const sampleCounts = v.object({ ours: v.number(), not_ours: v.number(), unknown: v.number(), missing: v.number() });
const sampleResult = v.object({ expectedBloom: sampleCounts, expectedOther: sampleCounts });
const ownershipSummary = v.object({
  checked: v.number(),
  failed: v.number(),
  dropped: v.number(),
  sample: v.optional(sampleResult),
});

function validateSample(sample: Infer<typeof validationSample>): void {
  const count = sample.expectedBloomIds.length + sample.expectedOtherIds.length;
  if (count === 0 || count > MAX_SAMPLE_ADS) throw new ConvexError("Provide between 1 and 20 ad IDs to verify.");
  const ids = [...sample.expectedBloomIds, ...sample.expectedOtherIds];
  if (new Set(ids).size !== count) throw new ConvexError("Use each verification ad ID only once.");
  if (!META_OBJECT_ID.test(sample.metaAccountId) || !ids.every((id) => META_OBJECT_ID.test(id))) {
    throw new ConvexError("The verification account and ad IDs must contain only digits.");
  }
}

function countSample(ids: readonly string[], byId: ReadonlyMap<string, AdOwnership>): Infer<typeof sampleCounts> {
  const counts = { ours: 0, not_ours: 0, unknown: 0, missing: 0 };
  for (const id of ids) counts[byId.get(id) ?? "missing"] += 1;
  return counts;
}

/**
 * Checks every selected account, one after the other, and writes each result as it is read. An account
 * that cannot be read completely stores a reason code and keeps its earlier result. Nothing here changes
 * the connection: losing access to one account or ad is not losing the token.
 */
export const checkAdOwnership = action({
  args: { orgId: v.id("organizations"), sample: v.optional(validationSample) },
  returns: ownershipSummary,
  handler: async (ctx, args): Promise<Infer<typeof ownershipSummary>> => {
    try {
      if (args.sample) validateSample(args.sample);
      // Refuses a caller who is not the owner or a pilot org, before anything is read.
      const run = await ctx.runMutation(internal.ads.metaOwnershipInternal.startOwnershipCheck, { orgId: args.orgId });
      const deadline = Date.now() + CHECK_BUDGET_MS;
      const opened = await openStoredMetaAdsToken({
        orgId: args.orgId,
        ...run.sealed,
        masterKey: getValidatedEnv().META_ADS_ENCRYPTION_KEY,
      });
      const summary: Infer<typeof ownershipSummary> = { checked: 0, failed: 0, dropped: 0 };
      const runScope = { orgId: args.orgId, generation: run.generation, identityVersion: run.identityVersion };
      let sampledAccountId: Id<"metaAdAccounts"> | undefined;
      for (const [index, { accountId, metaAccountId }] of run.accounts.entries()) {
        const scope = { ...runScope, accountId };
        const read =
          opened.kind === "ok"
            ? await enumerateAccountAds(opened.token, metaAccountId, deadline, () =>
                ctx.runQuery(internal.ads.metaOwnershipInternal.canReadOwnershipPage, scope)
              )
            : opened;
        const classified = read.kind === "ok" ? { kind: "ok" as const, byId: classifyById(read.value, run.identity) } : read;
        const outcome = classified.kind === "ok"
          ? { kind: "ok" as const, ...tally(classified.byId) }
          : { kind: "failed" as const, reasonCode: classified.reasonCode };
        const { applied, stop } = await ctx.runMutation(internal.ads.metaOwnershipInternal.recordOwnership, {
          ...scope,
          outcome,
        });
        if (stop) {
          summary.dropped += run.accounts.length - index;
          break;
        }
        if (!applied) summary.dropped += 1;
        else if (classified.kind === "ok") {
          summary.checked += 1;
          if (args.sample?.metaAccountId === metaAccountId) {
            sampledAccountId = accountId;
            summary.sample = {
              expectedBloom: countSample(args.sample.expectedBloomIds, classified.byId),
              expectedOther: countSample(args.sample.expectedOtherIds, classified.byId),
            };
          }
        } else summary.failed += 1;
      }
      // Another account may have been read after the sample. Recheck the sampled account before returning proof.
      if (sampledAccountId) {
        const current = await ctx.runQuery(internal.ads.metaOwnershipInternal.canReadOwnershipPage, {
          ...runScope,
          accountId: sampledAccountId,
        });
        if (!current) delete summary.sample;
      }
      return summary;
    } catch (error) {
      return rethrowFixed("Meta ads ownership check failed", error);
    }
  },
});
