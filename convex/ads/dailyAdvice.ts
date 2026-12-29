import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { internalMutation } from "../functions";
import { writeDailyAdvice, readSealedProviderKey, type SealedProviderKey } from "../domains/ai";
import { sinkEgress } from "../utils/egressSink";
import { type Context, explain, writingInstructions, writingRequest } from "./adExplanation";
import { dailyPicks, type Signal } from "./adSignals";
import { adviceClock, today } from "./adviceState";
import { logMetaAdsFailure } from "./metaConnectionErrors";
import { findConnection } from "./metaConnectionInternal";
import { accountReports } from "./metaSpend";

type Campaign = NonNullable<Awaited<ReturnType<typeof accountReports>>[number]["report"]>["campaigns"][number];
type EvidenceReport = { report: { since: string; until: string; campaigns: Pick<Campaign, "id" | "ads" | "conversations" | "attribution">[] } | null };
export function evidenceFor(reports: EvidenceReport[], signal: Signal): Context {
  const report = reports.find(r => r.report?.campaigns.some(c => c.id === signal.campaignId))?.report;
  if (!report || report.until !== signal.until) return {};
  const campaign = report.campaigns.find(c => c.id === signal.campaignId);
  const ad = campaign?.ads?.length === 1 ? campaign.ads[0] : undefined;
  const enumValue = (value?: string) => value && /^[A-Z_]{2,48}$/.test(value) ? value : undefined;
  return {
    delivery: enumValue(ad?.settings.set_destination_type),
    optimization: enumValue(ad?.settings.set_optimization_goal),
    ...(report.since === signal.since ? {
      impressions: ad?.metrics.impressions, linkClicks: ad?.metrics.inline_link_clicks,
      ...(signal.phone ? { minuteCalls: signal.count, placed: ad?.events.click_to_call_native_call_placed,
        connected20s: ad?.events.click_to_call_native_20s_call_connect } : { conversations: campaign?.conversations ?? undefined }),
    } : {}),
    ...(campaign?.attribution?.since === signal.since ? {
      qualified: campaign.attribution.qualified, leads: campaign.attribution.leads,
    } : {}),
  };
}

type Job = { evidence: Context[]; startedAt: number; items: Signal[]; sealed: SealedProviderKey };
const scope = { orgId: v.id("organizations"), manualDay: v.optional(v.string()) };

// Reserve in a single mutation before external I/O. A worker that crashes leaves useful rule
// evidence behind. One retry after the lease expires, never a call per dashboard view.
export const claim = internalMutation({
  args: { orgId: v.id("organizations"), manualDay: v.optional(v.string()) },
  handler: async (ctx, { orgId, manualDay }): Promise<Job | null> => {
    const connection = await findConnection(ctx, orgId);
    if (connection?.status !== "healthy" || connection.identityVersion === undefined) return null;
    const clock = await adviceClock(ctx, connection);
    if (!clock) return null;
    // Expire yesterday's copy even for an idle tab with no new sync to invalidate its subscription.
    if (connection.dailyAdvice && connection.dailyAdvice.day !== clock.day) {
      await ctx.db.patch(connection._id, { dailyAdvice: undefined });
    }
    // The scheduler supplies no date. An operator can request today's report early,
    // never a different day or an extra generation after a completed claim.
    if (manualDay === undefined ? !clock.due : manualDay !== clock.day) return null;
    const startedAt = Date.now();
    const prior = today(connection, clock.day);
    if (prior && (prior.items.every(s => s.copy && (manualDay === undefined || s.experiment)) || prior.attempts >= 2 ||
      startedAt - prior.startedAt < 15 * 60_000)) return null;
    const reports = await accountReports(ctx, connection);
    const items = dailyPicks(reports.flatMap(r => r.candidates));
    if (!items.length) return null;
    const sealed = await readSealedProviderKey(ctx, "anthropic");
    if (!sealed) return null;
    await ctx.db.patch(connection._id, { dailyAdvice: {
      day: clock.day, generation: connection.generation, identityVersion: connection.identityVersion,
      startedAt, items, attempts: (prior?.attempts ?? 0) + 1,
    } });
    return { startedAt, items, sealed, evidence: items.map(item => evidenceFor(reports, item)) };
  },
});

export const finish = internalMutation({
  args: { orgId: v.id("organizations"), startedAt: v.number(), text: v.string() },
  handler: async (ctx, { orgId, startedAt, text }): Promise<boolean> => {
    const connection = await findConnection(ctx, orgId);
    if (connection?.status !== "healthy") return false;
    const clock = await adviceClock(ctx, connection);
    const current = clock && today(connection, clock.day);
    if (!current || current.startedAt !== startedAt || current.items.some(s => s.copy)) return false;
    const items = explain(current.items, text);
    if (!items) return false;
    await ctx.db.patch(connection._id, { dailyAdvice: { ...current, items } });
    return true;
  },
});

export const generate = internalAction({
  args: scope,
  handler: async (ctx, args): Promise<string> => {
    try {
      if (sinkEgress("ai", "ads.dailyAdvice.generate")) return "preview";
      const job: Job | null = await ctx.runMutation(internal.ads.dailyAdvice.claim, args);
      if (!job) return "skipped";
      const { user, schema } = writingRequest(job.items, job.evidence);
      const result = await writeDailyAdvice(job.sealed, writingInstructions, user, schema);
      if (!result.ok) return "rules_only";
      const saved: boolean = await ctx.runMutation(internal.ads.dailyAdvice.finish,
        { orgId: args.orgId, startedAt: job.startedAt, text: result.text });
      return saved ? "explained" : "discarded";
    } catch (error) {
      logMetaAdsFailure("Daily ads explanation failed", error);
      return "unavailable";
    }
  },
});

export const schedule = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    try {
      const orgIds = await ctx.runQuery(internal.ads.metaConnectionInternal.listOrgsToCheck, {});
      for (const orgId of orgIds) await ctx.scheduler.runAfter(0, internal.ads.dailyAdvice.generate, { orgId });
    } catch (error) {
      logMetaAdsFailure("Daily ads schedule failed", error);
    }
  },
});
