import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { startOfCalendarDateInZone } from "../utils/orgBusinessDay";
import { readBoundedStream } from "../utils/transactionReadHeadroom";
import { metaAdId } from "../utils/metaText";
import { isMetaAdsPilotOrg } from "./metaPilot";

type Attribution = NonNullable<Doc<"leads">["adAttribution"]>;
const QUALIFIED_STAGES: ReadonlySet<string> = new Set(["TEST_DRIVE", "NEGOTIATION", "RESERVED", "WON"]);
const MAX_COHORT_LEADS = 500;
const MAX_LEAD_ACTIVITIES = 100;
export type LeadReadBudget = { remaining: number };

/** Capture first touch only when an inbound event creates a lead. */
export function firstMetaTouch(orgId: Id<"organizations">, candidate: string | undefined, source: Attribution["source"]): Attribution | undefined {
  const adId = metaAdId(candidate);
  return adId && isMetaAdsPilotOrg(orgId) ? { adId, source, capturedAt: Date.now() } : undefined;
}

function dateStart(date: string, timeZone: string, offset = 0): number {
  const [year, month, day] = date.split("-").map((part) => Number(part));
  const at = new Date(Date.UTC(year, month - 1, day + offset));
  return startOfCalendarDateInZone(timeZone, { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() });
}

async function qualified(ctx: QueryCtx, lead: Doc<"leads">, budget: LeadReadBudget) {
  if (budget.remaining <= MAX_LEAD_ACTIVITIES) return null;
  budget.remaining -= MAX_LEAD_ACTIVITIES + 1;
  const activities = await ctx.db.query("leadActivities")
    .withIndex("by_org_lead", (q) => q.eq("orgId", lead.orgId).eq("leadId", lead._id))
    .take(MAX_LEAD_ACTIVITIES + 1);
  budget.remaining += MAX_LEAD_ACTIVITIES + 1 - activities.length;
  if (activities.some((activity) => activity.field === "stage" &&
    (activity.action === "CREATED" || activity.action === "STAGE_CHANGED") &&
    QUALIFIED_STAGES.has(activity.toValue ?? ""))) return true;
  return activities.length > MAX_LEAD_ACTIVITIES ? null : false;
}

export async function readTrackedCampaignLeads(ctx: QueryCtx, account: Doc<"metaAdAccounts">, budget: LeadReadBudget) {
  const { spendWindow: window, spendAttribution: attribution } = account;
  if (!window || !attribution?.mappingComplete) return null;
  // Both bounds are ISO calendar strings in the account's reporting zone.
  let since = window.since;
  if (attribution.trackingSince > since) since = attribution.trackingSince;
  if (since > window.until) return null;
  const from = dateStart(since, attribution.timeZone);
  const to = dateStart(window.until, attribution.timeZone, 1);
  if (budget.remaining <= MAX_COHORT_LEADS) return null;
  budget.remaining -= MAX_COHORT_LEADS + 1;
  const leads = await ctx.db.query("leads")
    .withIndex("by_org", (q) => q.eq("orgId", account.orgId).gte("_creationTime", from).lt("_creationTime", to))
    .take(MAX_COHORT_LEADS + 1);
  budget.remaining += MAX_COHORT_LEADS + 1 - leads.length;
  if (leads.length > MAX_COHORT_LEADS) return null;
  const byAd = new Map(attribution.ads.map(({ adId, campaignId }) => [adId, campaignId]));
  return {
    since,
    leads: leads.flatMap((lead) => {
      if (lead.isDeleted) return [];
      const campaignId = byAd.get(lead.adAttribution?.adId ?? "");
      return campaignId ? [{ lead, campaignId }] : [];
    }),
  };
}

// Attribute only a completed, live sale with an explicit link to this customer's lead.
// Sale date can follow the spend window. A reopened or cancelled deal no longer counts.
async function linkedSales(ctx: QueryCtx, lead: Doc<"leads">) {
  const limit = 10;
  const source = ctx.db.query("sales").withIndex("by_lead", (q) => q.eq("leadId", lead._id));
  const { docs, outOfHeadroom } = await readBoundedStream(ctx, source, limit);
  if (outOfHeadroom || docs.length > limit) return null;
  return docs.filter((sale) => sale.orgId === lead.orgId && sale.customerId === lead.customerId &&
    !sale.isDeleted && sale.status === "COMPLETED").length;
}

type CampaignCounts = { leads: number; qualified: number; sales: number | null };

export async function readCampaignLeadCohort(ctx: QueryCtx, account: Doc<"metaAdAccounts">, budget: LeadReadBudget) {
  const cohort = await readTrackedCampaignLeads(ctx, account, budget);
  if (!cohort) return null;
  const counts = new Map<Id<"adCampaigns">, CampaignCounts>();
  for (const { lead, campaignId } of cohort.leads) {
    const tally = counts.get(campaignId) ?? { leads: 0, qualified: 0, sales: 0 };
    tally.leads++;
    const reached = await qualified(ctx, lead, budget);
    if (reached === null) return null;
    if (reached) tally.qualified++;
    if (tally.sales !== null) {
      const sold = await linkedSales(ctx, lead);
      tally.sales = sold === null ? null : tally.sales + sold;
    }
    counts.set(campaignId, tally);
  }
  return { since: cohort.since, counts };
}
