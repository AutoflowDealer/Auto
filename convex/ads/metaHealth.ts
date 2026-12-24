import { v, type Infer } from "convex/values";
import type { healthOutcomeValidator } from "./metaConnectionInternal";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { getValidatedEnv } from "../utils/env";
import { enumerateAdAccounts } from "./metaGraph";
import { openMetaAdsToken } from "./metaAdsCrypto";
import { logMetaAdsFailure } from "./metaConnectionErrors";

/**
 * SCRUM-1171 S2 (I6, I7): daily Meta ads connection health.
 *
 * `checkAll` only lists orgs and schedules one `healthCheckOrg` each, so one org's failure (or
 * a timeout) cannot stop the rest. Each check decrypts in memory, enumerates the ad accounts
 * completely, and writes through `recordHealth`, which drops the result if the generation moved.
 * Docs: https://docs.convex.dev/scheduling/scheduled-functions and /scheduling/cron-jobs.
 */

type HealthOutcome = Infer<typeof healthOutcomeValidator>;

export const checkAll = internalAction({
  args: {},
  handler: async (ctx): Promise<{ scheduled: number }> => {
    try {
      const orgIds = await ctx.runQuery(internal.ads.metaConnectionInternal.listOrgsToCheck, {});
      for (const orgId of orgIds) {
        await ctx.scheduler.runAfter(0, internal.ads.metaHealth.healthCheckOrg, { orgId });
      }
      return { scheduled: orgIds.length };
    } catch (error) {
      logMetaAdsFailure("Meta ads health fan-out failed", error);
      return { scheduled: 0 };
    }
  },
});

export const healthCheckOrg = internalAction({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args): Promise<{ applied: boolean }> => {
    try {
      const sealed = await ctx.runQuery(internal.ads.metaConnectionInternal.readSealedForHealth, { orgId: args.orgId });
      if (!sealed) return { applied: false };
      const record = async (outcome: HealthOutcome) =>
        await ctx.runMutation(internal.ads.metaConnectionInternal.recordHealth, {
          orgId: args.orgId,
          generation: sealed.generation,
          outcome,
        });

      const masterKey = getValidatedEnv().META_ADS_ENCRYPTION_KEY;
      let token: string;
      try {
        token = await openMetaAdsToken({
          orgId: args.orgId,
          ciphertext: sealed.ciphertext,
          iv: sealed.iv,
          keyVersion: sealed.keyVersion,
          masterKey,
        });
      } catch {
        // A config or decrypt failure is ours, not Meta's: `failed`, never `lost`.
        return await record({ kind: "failed", reasonCode: masterKey ? "decrypt_failed" : "not_configured" });
      }
      const result = await enumerateAdAccounts(token);
      if (result.kind === "ok") {
        return await record({
          kind: "ok",
          accounts: result.value.map((a) => ({ accountId: a.accountId, name: a.name, currency: a.currency, accountStatus: a.accountStatus })),
        });
      }
      return await record({ kind: result.kind, reasonCode: result.reasonCode });
    } catch (error) {
      logMetaAdsFailure("Meta ads health check failed", error);
      return { applied: false };
    }
  },
});
