import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { query, type QueryCtx } from "../_generated/server";
import { internalMutation, mutation } from "../functions";
import { hasPlanFeature } from "../utils/subscriptionFeatures";
import { conversationFields, leadConversation, platform, recentThreads, restoreDelivery } from "./adConversations";
import { recordLeadActivity } from "../utils/leadActivity";
import { readOpenLeads } from "../utils/leadStageHelpers";
import { PERMISSIONS } from "../utils/permissions";
import { requireOwnedRow, requireTenantAuth } from "../utils/tenancy";
import { hasReadHeadroom, readBoundedStream } from "../utils/transactionReadHeadroom";
import { findConnection, isCheckableOrg, orgAccounts } from "./metaConnectionInternal";
import { rethrowFixed } from "./metaConnectionErrors";
import { readTrackedCampaignLeads } from "./metaLeadAttribution";
import { requireMetaAdsPilotOrg } from "./metaPilot";
import { isCurrentSpendFence } from "./metaSpendData";
import { readyAccount } from "./metaSpendInternal";

const leadAccess = [PERMISSIONS.VIEW_ADS_PERFORMANCE, PERMISSIONS.VIEW_LEADS];
const MAX_FOLLOW_UP_READS = 40;
const MAX_CONTACT_EVENTS = 20;
const MAX_CAMPAIGN_PAGE_SIZE = 50;
const outcome = v.union(v.literal("no_answer"), v.literal("contacted"));
const unavailable = "Ad lead details are unavailable.";
const leadSummary = { conversation: v.union(v.null(), v.object(conversationFields)), leadId: v.id("leads"), name: v.union(v.string(), v.null()) };
const pageFields = { page: v.number(), lastPage: v.number() };

function currentSnapshot(connection: Doc<"metaAdConnections"> | null, account: Doc<"metaAdAccounts">) {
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

async function describeLead(ctx: QueryCtx, lead: Doc<"leads">, inbox: boolean) {
  const customer = await ctx.db.get(lead.customerId);
  const active = customer?.orgId === lead.orgId && !customer.isDeleted;
  const name = active
    ? [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim()
    : "";
  const conversation = active && inbox ? await leadConversation(ctx, lead) : null;
  return { leadId: lead._id, name: name || null, conversation };
}

function pageNumber(page: number, lastPage: number) {
  return Number.isSafeInteger(page) ? Math.min(lastPage, Math.max(0, page)) : 0;
}

function manualContact(lead: Doc<"leads">) {
  return lead.adFollowUp?.customerId === lead.customerId ? lead.adFollowUp : undefined;
}

export const listCampaignLeads = query({
  args: { orgId: v.id("organizations"), campaignId: v.id("adCampaigns"), page: v.number() },
  returns: v.union(v.null(), v.object({
    ...pageFields, name: v.string(), since: v.string(), until: v.string(), count: v.number(),
    leads: v.array(v.object(leadSummary)),
  })),
  handler: async (ctx, { orgId, campaignId, page }) => {
    try {
      await requireTenantAuth(ctx, orgId, leadAccess);
      requireMetaAdsPilotOrg(orgId);
      const campaign = await requireOwnedRow(ctx, orgId, "adCampaigns", campaignId, unavailable);
      const account = await requireOwnedRow(ctx, orgId, "metaAdAccounts", campaign.accountId, unavailable);
      const mapping = currentSnapshot(await findConnection(ctx, orgId), account);
      if (!mapping?.attribution.mappingComplete || !mapping.attribution.ads.some((ad) => ad.campaignId === campaignId)) return null;
      const cohort = await readTrackedCampaignLeads(ctx, account, { remaining: 600 });
      if (!cohort) return null;

      const leads = cohort.leads.filter((item) => item.campaignId === campaignId);
      const lastPage = Math.max(0, Math.ceil(leads.length / MAX_CAMPAIGN_PAGE_SIZE) - 1);
      const currentPage = pageNumber(page, lastPage);
      const start = currentPage * MAX_CAMPAIGN_PAGE_SIZE;
      const inbox = await hasPlanFeature(ctx, orgId, "socialInbox");
      const pageLeads = [];
      for (const { lead } of leads.slice(start, start + MAX_CAMPAIGN_PAGE_SIZE)) {
        if (!(await hasReadHeadroom(ctx))) return null;
        pageLeads.push(await describeLead(ctx, lead, inbox));
      }
      return {
        name: campaign.name,
        since: cohort.since,
        until: mapping.window.until,
        count: leads.length,
        page: currentPage,
        lastPage,
        leads: pageLeads,
      };
    } catch (error) {
      return rethrowFixed("Ads campaign lead list failed", error);
    }
  },
});

async function verifiedAds(ctx: QueryCtx, orgId: Id<"organizations">) {
  const connection = await findConnection(ctx, orgId);
  const accounts = (await orgAccounts(ctx, orgId)).filter((account) => account.reasonCode !== "deselected");
  if (connection?.status !== "healthy" || accounts.length === 0) return null;
  const ids = new Set<string>();
  let complete = true;
  for (const account of accounts) {
    const snapshot = currentSnapshot(connection, account);
    const owned = snapshot?.attribution.ownedAdIds;
    complete &&= snapshot?.attribution.ownedAdsComplete === true && owned !== undefined;
    for (const id of owned ?? snapshot?.attribution.ads.map((ad) => ad.adId) ?? []) ids.add(id);
  }
  return { ids, complete };
}

async function confirmedSocialContact(ctx: QueryCtx, lead: Doc<"leads">): Promise<boolean | null> {
  const ads = lead.adAttribution;
  if (!ads) return null;
  let complete = true;
  // In-app sends mark the newest customer DM. That DM may not carry a lead ID.
  for (const table of ["facebookEvents", "instagramEvents"] as const) {
    const read = await readBoundedStream(ctx, ctx.db.query(table)
      .withIndex("by_org_customer_kind", (q) => q.eq("orgId", lead.orgId).eq("customerId", lead.customerId).eq("kind", "dm"))
      .order("desc"), MAX_CONTACT_EVENTS);
    if (read.docs.some((event) => (!event.leadId || event.leadId === lead._id) &&
      event.manualRepliedByUserId && (event.manualRepliedAt ?? 0) >= ads.capturedAt)) return true;
    complete &&= !read.outOfHeadroom && read.docs.length <= MAX_CONTACT_EVENTS;
  }
  return complete ? false : null;
}

export const followUpQueue = query({
  args: { orgId: v.id("organizations"), page: v.number() },
  returns: v.union(v.null(), v.object({
    ...pageFields, complete: v.boolean(), waiting: v.array(v.object({
      ...leadSummary, waitingSince: v.number(), attemptedAt: v.union(v.number(), v.null()),
    })),
  })),
  handler: async (ctx, { orgId, page }) => {
    try {
      await requireTenantAuth(ctx, orgId, leadAccess);
      requireMetaAdsPilotOrg(orgId);
      const verification = await verifiedAds(ctx, orgId);
      if (!verification) return null;
      const open = await readOpenLeads(ctx, orgId);
      const candidates = open.rows.filter((lead) => lead.adAttribution && verification.ids.has(lead.adAttribution.adId))
        .sort((a, b) => a._creationTime - b._creationTime);
      const lastPage = Math.max(0, Math.ceil(candidates.length / MAX_FOLLOW_UP_READS) - 1);
      const currentPage = pageNumber(page, lastPage);
      const start = currentPage * MAX_FOLLOW_UP_READS;
      let complete = verification.complete && open.complete;
      const inbox = await hasPlanFeature(ctx, orgId, "socialInbox");
      const waiting = [];
      for (const lead of candidates.slice(start, start + MAX_FOLLOW_UP_READS)) {
        const manual = manualContact(lead);
        if (manual?.contactedAt) continue;
        const contacted = await confirmedSocialContact(ctx, lead);
        if (contacted === null) complete = false;
        if (contacted !== false) continue;
        if (!(await hasReadHeadroom(ctx))) {
          complete = false;
          break;
        }
        waiting.push({ ...await describeLead(ctx, lead, inbox), waitingSince: lead._creationTime,
          attemptedAt: manual?.attemptedAt ?? null });
      }
      return { waiting, complete, page: currentPage, lastPage };
    } catch (error) {
      return rethrowFixed("Ads follow-up list failed", error);
    }
  },
});

export const recordFollowUp = mutation({
  args: { orgId: v.id("organizations"), leadId: v.id("leads"), outcome },
  returns: v.null(),
  handler: async (ctx, args) => {
    try {
      const { user } = await requireTenantAuth(ctx, args.orgId, [...leadAccess, PERMISSIONS.EDIT_LEADS]);
      requireMetaAdsPilotOrg(args.orgId);
      const lead = await requireOwnedRow(ctx, args.orgId, "leads", args.leadId, unavailable);
      const verification = await verifiedAds(ctx, args.orgId);
      if (lead.isDeleted || lead.stage === "LOST" || lead.stage === "WON" ||
          !lead.adAttribution || !verification?.ids.has(lead.adAttribution.adId)) throw new ConvexError(unavailable);
      const manual = manualContact(lead);
      if (manual?.contactedAt) return null;

      const now = Date.now();
      const status = args.outcome === "contacted" ? { contactedAt: now } : { attemptedAt: now };
      await ctx.db.patch(lead._id, { adFollowUp: { ...manual, customerId: lead.customerId, ...status } });
      await recordLeadActivity(ctx, {
        orgId: args.orgId, leadId: lead._id, actorUserId: user._id, action: "UPDATED",
        field: "adFollowUp", toValue: args.outcome,
      });
      return null;
    } catch (error) {
      return rethrowFixed("Ads follow-up record failed", error);
    }
  },
});

export const recentAdConversations = query({
  args: { orgId: v.id("organizations") },
  returns: v.union(v.null(), v.array(v.object({
    ...conversationFields, name: v.union(v.string(), v.null()), at: v.number(),
  }))),
  handler: async (ctx, { orgId }) => {
    try {
      await requireTenantAuth(ctx, orgId, leadAccess);
      requireMetaAdsPilotOrg(orgId);
      if (!(await hasPlanFeature(ctx, orgId, "socialInbox"))) return null;
      const verified = await verifiedAds(ctx, orgId);
      return verified ? await recentThreads(ctx, orgId, verified.ids) : null;
    } catch (error) {
      return rethrowFixed("Ads conversations failed", error);
    }
  },
});

export const restoreAdConversation = internalMutation({
  args: { orgId: v.id("organizations"), source: platform, hash: v.string() },
  returns: v.number(),
  handler: async (ctx, { orgId, source, hash }) => {
    try {
      if (!(await isCheckableOrg(ctx, orgId)) || !(await hasPlanFeature(ctx, orgId, "socialInbox"))) return 0;
      const connection = await findConnection(ctx, orgId);
      const verified = await verifiedAds(ctx, orgId);
      if (!connection?.identityPageId || !verified?.complete) return 0;
      return await restoreDelivery(ctx, orgId, source, hash, verified.ids, connection.identityPageId);
    } catch (error) {
      return rethrowFixed("Ads conversation recovery failed", error);
    }
  },
});
