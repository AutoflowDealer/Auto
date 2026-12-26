/** When a lead counts as quiet; used by the Leads screen and convex/dashboardShowroom.ts. */
const DAY_MS = 24 * 60 * 60 * 1000;
export const QUIET_LEAD_DAYS = 7;

export const quietAt = (workedAt: number) => workedAt + QUIET_LEAD_DAYS * DAY_MS;

type LeadActivity = { stage: string; workedAt: number };

export function daysSinceLeadActivity(workedAt: number, now: number): number {
  return Math.max(0, Math.floor((now - workedAt) / DAY_MS));
}

export function isStaleLead(lead: LeadActivity, now: number): boolean {
  return lead.stage !== "WON" && lead.stage !== "LOST" && now >= quietAt(lead.workedAt);
}
