import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { signalEvidence } from "../schema/ads.schema";
import { reportingWindow } from "./metaSpendData";

export type Signal = Infer<typeof signalEvidence>;
type Campaign = {
  id: Id<"adCampaigns">;
  spendMinor: number;
  conversations: number | null;
  ads?: { settings: Record<string, string>; events: Record<string, number>; spendMinor: number }[];
  attribution: { since: string; leads: number; qualified: number } | null;
};
type Window = { since: string; until: string };
type Sample = { campaignId: Id<"adCampaigns">; numerator: number; count: number };
type Metric = "qualifiedCost" | "qualification" | "conversation";

export function freshWindow(account: Doc<"metaAdAccounts">, now: number) {
  const { spendWindow, lastSpendSyncAt, spendAttribution } = account;
  if (!spendWindow || !lastSpendSyncAt || !spendAttribution ||
    now < lastSpendSyncAt || now - lastSpendSyncAt > 12 * 3600_000) return false;
  const expected = reportingWindow(spendAttribution.timeZone, now);
  return expected.since === spendWindow.since && expected.until === spendWindow.until;
}

// Review prompts only. Current 28-day costs cannot establish mature sales or justify budget changes.
// Compare like periods within one account, using total cost / total results (never mean of ratios).
function compare(rows: Sample[], metric: Metric, period: Window): Signal[] {
  if (rows.length < 3) return [];
  const sum = rows.reduce((n, row) => n + row.numerator, 0);
  const count = rows.reduce((n, row) => n + row.count, 0);
  if (![sum, count].every(Number.isSafeInteger) || sum <= 0 || count < (metric === "qualifiedCost" ? 10 : 20)) return [];
  const average = Math.round(sum / count);
  if (!average) return [];
  const results: Signal[] = [];
  for (const row of rows) {
    if (row.count === 0) continue;
    const value = Math.round(row.numerator / row.count);
    const item = { campaignId: row.campaignId, value, average, count: row.count, since: period.since, until: period.until };
    if (metric === "qualification") {
      if (row.count >= 5 && value * 2 <= average) results.push({ ...item, kind: "qualification" });
    } else if (row.count >= (metric === "conversation" ? 2 : 3) && value >= average * 2) {
      results.push({ ...item, kind: metric === "conversation" ? "expensive" : "qualifiedCost" });
    } else if (metric === "conversation" && row.count >= 10 && value > 0 && value * 2 <= average) {
      results.push({ ...item, kind: "efficient" });
    }
  }
  return results;
}

// Call campaigns are compared only against other confirmed call campaigns. Never combine
// duration buckets, Meta aliases, different windows or historical messaging starts.
function phoneComparison(paid: Campaign[], period: Window): Signal[] | null {
  const isPhone = (ad: NonNullable<Campaign["ads"]>[number]) =>
    ad.settings.set_optimization_goal === "QUALITY_CALL" || ad.settings.set_destination_type === "PHONE_CALL";
  if (!paid.some(c => c.ads?.some(isPhone))) return null;
  const samples: Sample[] = [];
  for (const { id, ads, spendMinor } of paid) {
    if (!ads?.length || !ads.every(isPhone)) continue;
    if (ads.reduce((sum, ad) => sum + ad.spendMinor, 0) !== spendMinor) return [];
    let count = 0;
    for (const ad of ads) {
      const calls = ad.events.click_to_call_native_60s_call_connect;
      if (!Number.isSafeInteger(calls) || calls < 0) return [];
      count += calls;
    }
    samples.push({ campaignId: id, numerator: spendMinor, count });
  }
  return compare(samples, "conversation", period).filter(item => item.count >= 10)
    .map(item => ({ ...item, phone: true as const }));
}

export function campaignSignals(campaigns: Campaign[], tracked: Map<Id<"adCampaigns">, number>, window: Window) {
  const paid = campaigns.filter(c => c.spendMinor > 0);
  const starts: Sample[] = [];
  const rates: Sample[] = [];
  const costs: Sample[] = [];
  const since = paid[0]?.attribution?.since;
  for (const { id: campaignId, spendMinor, conversations, attribution } of paid) {
    if (conversations !== null) starts.push({ campaignId, numerator: spendMinor, count: conversations });
    const numerator = tracked.get(campaignId);
    if (!attribution || attribution.since !== since || !numerator) continue;
    // Rate is in tenths of a percent. Include spend with zero qualifications in the cost baseline.
    rates.push({ campaignId, numerator: attribution.qualified * 1000, count: attribution.leads });
    costs.push({ campaignId, numerator, count: attribution.qualified });
  }
  const period = { since: since ?? window.since, until: window.until };
  return [
    ...compare(costs, "qualifiedCost", period),
    ...compare(rates, "qualification", period),
    ...(phoneComparison(paid, window) ?? (starts.length === paid.length ? compare(starts, "conversation", window) : [])),
  ];
}

const priority = { qualifiedCost: 0, qualification: 1, expensive: 2, efficient: 3 };

export function dailyPicks(candidates: Signal[]) {
  const picked: Signal[] = [];
  const distance = (s: Signal) => Math.abs(1 - s.value / s.average);
  for (const item of [...candidates].sort((a, b) => priority[a.kind] - priority[b.kind] ||
    distance(b) - distance(a) || b.count - a.count || a.campaignId.localeCompare(b.campaignId))) {
    if (!picked.some(p => p.campaignId === item.campaignId || p.kind === item.kind)) picked.push(item);
    if (picked.length === 3) break;
  }
  return picked;
}
