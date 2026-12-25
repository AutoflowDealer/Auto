import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { startOfCalendarDateInZone } from "../utils/orgBusinessDay";
import { metaAdId } from "../utils/metaText";
import { isMetaAdsPilotOrg } from "./metaPilot";

type Attribution = NonNullable<Doc<"leads">["adAttribution"]>;
const QUALIFIED_STAGES: ReadonlySet<string> = new Set(["TEST_DRIVE", "NEGOTIATION", "RESERVED", "WON"]);
const MAX_COHORT_LEADS = 500;
const MAX_LEAD_ACTIVITIES = 100;

/** Capture first touch only when an inbound event creates a lead. */
export function firstMetaTouch(orgId: Id<"organizations">, candidate: string | undefined, source: Attribution["source"]): Attribution | undefined {
  const adId = metaAdId(candidate);
  return adId && isMetaAdsPilotOrg(orgId) ? { adId, source, capturedAt: Date.now() } : undefined;
}

function dateStart(date: string, timeZone: string, offset = 0): number {
  const [year, month, day] = date.split("-").map(Number);
  const at = new Date(Date.UTC(year, month - 1, day + offset));
  return startOfCalendarDateInZone(timeZone, { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() });
}

async function qualified(ctx: QueryCtx, lead: Doc<"leads">) {
  const activities = await ctx.db.query("leadActivities")
    .withIndex("by_org_lead", (q) => q.eq("orgId", lead.orgId).eq("leadId", lead._id))
    .take(MAX_LEAD_ACTIVITIES + 1);
  if (activities.some((activity) => activity.field === "stage" &&
    (activity.action === "CREATED" || activity.action === "STAGE_CHANGED") &&
    QUALIFIED_STAGES.has(activity.toValue ?? ""))) return true;
  return activities.length > MAX_LEAD_ACTIVITIES ? null : false;
}

export async function readCampaignLeadCohort(ctx: QueryCtx, account: Doc<"metaAdAccounts">) {
  const { spendWindow: window, spendAttribution: attribution } = account;
  if (!window || !attribution) return null;
  const since = window.since > attribution.trackingSince ? window.since : attribution.trackingSince;
  if (since > window.until) return null;
  const from = dateStart(since, attribution.timeZone);
  const to = dateStart(window.until, attribution.timeZone, 1);
  const leads = await ctx.db.query("leads")
    .withIndex("by_org", (q) => q.eq("orgId", account.orgId).gte("_creationTime", from).lt("_creationTime", to))
    .take(MAX_COHORT_LEADS + 1);
  if (leads.length > MAX_COHORT_LEADS) return null;
  const byAd = new Map(attribution.ads.map(({ adId, campaignId }) => [adId, campaignId]));
  const counts = new Map<Id<"adCampaigns">, { leads: number; qualified: number }>();
  for (const lead of leads) {
    if (lead.isDeleted) continue;
    const campaignId = byAd.get(lead.adAttribution?.adId ?? "");
    if (!campaignId) continue;
    const tally = counts.get(campaignId) ?? { leads: 0, qualified: 0 };
    tally.leads++;
    const reached = await qualified(ctx, lead);
    if (reached === null) return null;
    if (reached) tally.qualified++;
    counts.set(campaignId, tally);
  }
  return { since, counts };
}
