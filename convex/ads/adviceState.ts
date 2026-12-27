import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isAiDraftEnabledForOrg, isBeingDeleted } from "../domains/ai";
import { resolveOrgTimeZone } from "../utils/orgBusinessDay";
import { isMetaAdsPilotOrg } from "./metaPilot";
import type { Signal } from "./adSignals";

type Connection = Doc<"metaAdConnections">;

export async function adviceClock(ctx: QueryCtx, connection: Connection) {
  const { orgId } = connection;
  if (!isMetaAdsPilotOrg(orgId)) return null;
  const org = await ctx.db.get(orgId);
  if (!org || org.suspended || isBeingDeleted(org) || !(await isAiDraftEnabledForOrg(ctx, orgId))) return null;
  const settings = await ctx.db.query("orgSettings").withIndex("by_org", q => q.eq("orgId", orgId)).unique();
  if (settings?.ads?.aiSummaryEnabled === false) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: resolveOrgTimeZone(settings?.timezone), year: "numeric", month: "2-digit", day: "2-digit",
    hourCycle: "h23", hour: "2-digit",
  }).formatToParts(new Date(Date.now()));
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return { day: [part("year"), part("month"), part("day")].join("-"), due: Number(part("hour")) >= 8 };
}

export function today(connection: Connection, day: string) {
  const cache = connection.dailyAdvice;
  return cache?.day === day && cache.generation === connection.generation &&
    cache.identityVersion === connection.identityVersion ? cache : undefined;
}

// Never serve stale facts from a previous sync. Same direction, campaign and window are required.
// Wording contains no figures. Amounts, sample and benchmark always come from the visible report.
export function visibleAdvice(connection: Connection, day: string, current: Signal[]) {
  const items: Signal[] = [];
  for (const saved of today(connection, day)?.items ?? []) {
    const live = current.find(s => s.campaignId === saved.campaignId && s.kind === saved.kind && s.phone === saved.phone &&
      s.since === saved.since && s.until === saved.until);
    if (live) items.push(saved.copy ? { ...live, copy: saved.copy, experiment: saved.experiment } : live);
  }
  return items;
}
