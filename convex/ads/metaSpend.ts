import { campaignSignals, freshWindow, type Signal } from "./adSignals";
import { adviceClock, visibleAdvice } from "./adviceState";
import { adDetail, signalEvidence } from "../schema/ads.schema";
import { v } from "convex/values";
import { internalAction, query, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { getValidatedEnv } from "../utils/env";
import { supportedCurrencyScale } from "../utils/money";
import { PERMISSIONS } from "../utils/permissions";
import { requireTenantAuth } from "../utils/tenancy";
import { classifyById } from "./metaAdOwnership";
import { openStoredMetaAdsToken } from "./metaAdsCrypto";
import { logMetaAdsFailure, rethrowFixed } from "./metaConnectionErrors";
import { findConnection, orgAccounts } from "./metaConnectionInternal";
import { readAdDetails, enumerateAccountAds, readAdsAccountTimeZone, readVerifiedAdSpend } from "./metaGraph";
import { requireMetaAdsPilotOrg } from "./metaPilot";
import { groupCampaignDays, isCurrentSpendFence, MAX_SPEND_ROWS, reportingWindow, sumConversations, type DailySpend } from "./metaSpendData";
import { hasReadHeadroom } from "../utils/transactionReadHeadroom";
import { currentSnapshot, windowRows } from "./metaSpendInternal";
import { readCampaignLeadCohort, type LeadReadBudget } from "./metaLeadAttribution";

export const syncAll = internalAction({
  args: {},
  handler: async (ctx) => {
    try {
      const orgIds = await ctx.runQuery(internal.ads.metaConnectionInternal.listOrgsToCheck, {});
      for (const orgId of orgIds) {
        const accountIds = await ctx.runQuery(internal.ads.metaSpendInternal.listVerifiedAccounts, { orgId });
        for (const accountId of accountIds) {
          await ctx.scheduler.runAfter(0, internal.ads.metaSpend.syncAccount, { orgId, accountId });
        }
      }
    } catch (error) {
      logMetaAdsFailure("Meta ads spend scheduling failed", error);
    }
  },
});

export const syncAccount = internalAction({
  args: { orgId: v.id("organizations"), accountId: v.id("metaAdAccounts") },
  handler: async (ctx, args): Promise<boolean> => {
    const startedAt = Date.now();
    try {
      const scope = await ctx.runQuery(internal.ads.metaSpendInternal.readSpendStart, args);
      if (!scope) return false;
      const { metaAccountId, currency } = scope.account;
      const attempt = { ...args, generation: scope.generation, identityVersion: scope.identityVersion,
        selectionVersion: scope.selectionVersion, startedAt, currency, ownershipRevision: scope.ownershipRevision };
      const deadline = startedAt + 8 * 60_000;
      const canRead = () => ctx.runQuery(internal.ads.metaSpendInternal.canReadSpend, attempt);
      const fail = async (reason: string) => await ctx.runMutation(internal.ads.metaSpendInternal.publishSpend, {
        ...attempt, result: { kind: "failed", reason },
      });
      if (supportedCurrencyScale(currency) === null) return await fail("unsupported_currency");
      const opened = await openStoredMetaAdsToken({
        orgId: args.orgId, ...scope.sealed, masterKey: getValidatedEnv().META_ADS_ENCRYPTION_KEY,
      });
      if (opened.kind !== "ok") return await fail(opened.reasonCode);
      const ads = await enumerateAccountAds(opened.token, metaAccountId, deadline, canRead, true);
      if (ads.kind !== "ok") return await fail(ads.reasonCode);
      if (!(await canRead())) return false;
      const zone = await readAdsAccountTimeZone(opened.token, metaAccountId, currency);
      if (zone.kind !== "ok") return await fail(zone.reasonCode);
      let window: ReturnType<typeof reportingWindow>;
      try {
        window = reportingWindow(zone.value, startedAt);
      } catch (error) {
        logMetaAdsFailure("Meta ads reporting time zone unavailable", error);
        return await fail("reporting_zone_unavailable");
      }
      const classified = classifyById(ads.value, scope.identity);
      const owned = [...classified].filter(([, owner]) => owner === "ours").map(([adId]) => adId);
      const ownedAdsComplete = ![...classified.values()].includes("unknown");
      if (owned.length === 0 && !ownedAdsComplete) return await fail("ownership_unavailable");
      const rows: DailySpend[] = [];
      for (let offset = 0; offset < owned.length; offset += 20) {
        const response = await readVerifiedAdSpend(opened.token, {
          accountId: metaAccountId, currency, adIds: owned.slice(offset, offset + 20), window,
        }, deadline, canRead);
        if (response.kind !== "ok") return await fail(response.reasonCode);
        rows.push(...response.value);
        if (rows.length > MAX_SPEND_ROWS * 3) return await fail("incomplete");
      }
      const days = groupCampaignDays(rows);
      if (!days) return await fail("incomplete");
      const timeZone = zone.value;
      const nextDay = new Date(Date.parse(window.until + "T00:00:00Z") + 2 * 86400000).toISOString().slice(0, 10);
      const links = new Map<string, string>();
      for (const ad of ads.value) {
        if (classified.get(ad.adId) !== "ours" || !ad.campaignId) continue;
        const campaign = links.get(ad.adId);
        links.set(ad.adId, campaign === undefined || campaign === ad.campaignId ? ad.campaignId : "");
      }
      const shared = new Set(ads.value.filter(ad => !links.get(ad.adId)).map(ad => ad.campaignId ?? "*"));
      const details = await readAdDetails(opened.token, { accountId: metaAccountId, currency, window }, rows,
        links, shared, Math.min(deadline, Date.now() + 75_000), canRead).catch(error => {
        logMetaAdsFailure("Meta ad details unavailable", error);
        return undefined;
      });
      const resolved = [...links].filter(([, campaign]) => campaign !== "");
      return await ctx.runMutation(internal.ads.metaSpendInternal.publishSpend, {
        ...attempt, result: { kind: "ok", window, days, details, timeZone, trackingSince: nextDay,
          mappingComplete: resolved.length === owned.length,
          ownedAdIds: owned, ownedAdsComplete,
          links: resolved.map(([adId, metaCampaignId]) => ({ adId, metaCampaignId })) },
      });
    } catch (error) {
      logMetaAdsFailure("Meta ads spend sync failed", error);
      return false;
    }
  },
});

function costPerResult(spendMinor: number, count: number | null) {
  return count !== null && count > 0 ? Math.round(spendMinor / count) : null;
}

type Cohort = Awaited<ReturnType<typeof readCampaignLeadCohort>>;

function campaignAttribution(cohort: Cohort, id: Id<"adCampaigns">, trackedSpend: number) {
  if (!cohort) return null;
  const { leads, qualified, sales } = cohort.counts.get(id) ?? { leads: 0, qualified: 0, sales: 0 };
  return {
    since: cohort.since, leads, qualified, sales,
    qualificationRate: leads > 0 ? Math.round(1000 * qualified / leads) / 10 : null,
    costPerQualifiedMinor: costPerResult(trackedSpend, qualified),
    costPerSaleMinor: costPerResult(trackedSpend, sales),
  };
}

function campaignTotals(daily: readonly Doc<"adInsightsDaily">[], fetchedAt: number, currency: string, cohort: Cohort) {
  const byCampaign = new Map<Id<"adCampaigns">, { spendMinor: number; conversations?: number }>();
  const cohortSpend = new Map<Id<"adCampaigns">, number>();
  let totalMinor = 0;
  for (const row of daily) {
    if (row.fetchedAt !== fetchedAt || row.currency !== currency) continue;
    totalMinor += row.spendMinor;
    const prior = byCampaign.get(row.campaignId);
    byCampaign.set(row.campaignId, {
      spendMinor: (prior?.spendMinor ?? 0) + row.spendMinor,
      conversations: prior ? sumConversations(prior.conversations, row.conversations) : row.conversations,
    });
    if (cohort && row.date >= cohort.since) {
      cohortSpend.set(row.campaignId, (cohortSpend.get(row.campaignId) ?? 0) + row.spendMinor);
    }
  }
  return { totalMinor, byCampaign, cohortSpend };
}

async function accountSpend(ctx: QueryCtx, account: Doc<"metaAdAccounts">, connection: Doc<"metaAdConnections">, budget: LeadReadBudget) {
  const window = account.spendWindow;
  const fetchedAt = account.lastSpendSyncAt;
  const failure = account.spendFailure;
  const current = (fence: { generation: number; identityVersion: number; selectionVersion: number }) =>
    isCurrentSpendFence(connection, account, fence);
  const syncFailed = account.status !== "healthy" || connection.status !== "healthy" || Boolean(failure && current(failure));
  const state = { accountId: account.metaAccountId, name: account.name, currency: account.currency, syncFailed, candidates: [] as Signal[] };
  if (!window || fetchedAt === undefined || window.currency !== account.currency || !current(window) || !(await hasReadHeadroom(ctx))) {
    return { ...state, report: null };
  }
  const daily = await windowRows(ctx, account.orgId, account._id, window);
  if (daily.length > MAX_SPEND_ROWS) return { ...state, report: null };
  const snapshot = currentSnapshot(connection, account);
  const details = snapshot && !syncFailed && freshWindow(account, Date.now()) ? account.details : undefined;
  const cohort = snapshot ? await readCampaignLeadCohort(ctx, account, budget) : null;
  const { totalMinor, byCampaign, cohortSpend } = campaignTotals(daily, fetchedAt, account.currency, cohort);
  if (!Number.isSafeInteger(totalMinor)) return { ...state, report: null };
  const campaigns = [];
  for (const [id, totals] of byCampaign) {
    if (!(await hasReadHeadroom(ctx))) return { ...state, report: null };
    const campaign = await ctx.db.get(id);
    if (campaign?.orgId !== account.orgId || campaign.accountId !== account._id) return { ...state, report: null };
    const { spendMinor, conversations = null } = totals;
    const ads = details?.filter(ad => ad.metaCampaignId === campaign.metaCampaignId &&
      snapshot?.attribution.ads.some(link => link.campaignId === id && link.adId === ad.adId));
    campaigns.push({
      ads: ads?.length && ads.reduce((sum, ad) => sum + ad.spendMinor, 0) === spendMinor ? ads : undefined,
      id, name: campaign.name, spendMinor, conversations,
      costPerConversationMinor: costPerResult(spendMinor, conversations),
      attribution: campaignAttribution(cohort, id, cohortSpend.get(id) ?? 0),
    });
  }
  campaigns.sort((a, b) => b.spendMinor - a.spendMinor);
  const candidates = !syncFailed && currentSnapshot(connection, account) && freshWindow(account, Date.now())
    ? campaignSignals(campaigns, cohortSpend, window) : [];
  return { ...state, candidates, report: { since: window.since, until: window.until, fetchedAt, totalMinor, campaigns } };
}

export async function accountReports(ctx: QueryCtx, connection: Doc<"metaAdConnections">) {
  const accounts = (await orgAccounts(ctx, connection.orgId)).filter(account => account.reasonCode !== "deselected");
  const budget = { remaining: 1800 };
  // Sales and activity reads share one transaction's budget across accounts.
  const reports = [];
  for (const account of accounts) reports.push(await accountSpend(ctx, account, connection, budget));
  return reports;
}

export const dashboardSpend = query({
  args: { orgId: v.id("organizations") },
  returns: v.array(v.object({
    accountId: v.string(),
    name: v.string(),
    currency: v.string(),
    syncFailed: v.boolean(),
    advice: v.union(v.null(), v.array(signalEvidence)),
    callAdvice: v.optional(v.array(signalEvidence)),
    report: v.union(v.null(), v.object({
      since: v.string(),
      until: v.string(),
      fetchedAt: v.number(),
      totalMinor: v.number(),
      campaigns: v.array(v.object({ ads: v.optional(v.array(adDetail)), id: v.id("adCampaigns"), name: v.string(), spendMinor: v.number(),
        conversations: v.union(v.number(), v.null()), costPerConversationMinor: v.union(v.number(), v.null()),
        attribution: v.union(v.null(), v.object({ since: v.string(), leads: v.number(), qualified: v.number(),
          qualificationRate: v.union(v.number(), v.null()), sales: v.union(v.number(), v.null()),
          costPerSaleMinor: v.union(v.number(), v.null()),
          costPerQualifiedMinor: v.union(v.number(), v.null()) })) })),
    })),
  })),
  handler: async (ctx, { orgId }) => {
    try {
      await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_ADS_PERFORMANCE]);
      requireMetaAdsPilotOrg(orgId);
      const connection = await findConnection(ctx, orgId);
      if (!connection || connection.status === "disconnected") return [];
      const clock = await adviceClock(ctx, connection);
      const reports = await accountReports(ctx, connection);
      return reports.map(({ candidates, ...report }) => {
        if (!clock) return { ...report, advice: null };
        const advice = visibleAdvice(connection, clock.day, candidates);
        // Older clients only know how to label messaging results. Keep the channels separate.
        return { ...report, advice: advice.filter(item => !item.phone), callAdvice: advice.filter(item => item.phone) };
      });
    } catch (error) {
      return rethrowFixed("Meta ads spend report failed", error);
    }
  },
});
