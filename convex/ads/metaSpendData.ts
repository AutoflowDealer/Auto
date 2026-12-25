import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { supportedCurrencyScale } from "../utils/money";
import { calendarDateInTimeZone } from "../utils/orgBusinessDay";

export const MAX_SPEND_ROWS = 3000;
export type SpendWindow = { since: string; until: string };
export const spendWindowValidator = v.object({ since: v.string(), until: v.string() });
export const campaignDayValidator = v.object({
  metaCampaignId: v.string(),
  name: v.string(),
  date: v.string(),
  spendMinor: v.number(),
});
export type CampaignDay = { metaCampaignId: string; name: string; date: string; spendMinor: number };
export type DailySpend = CampaignDay & { adId: string };

export function isCurrentSpendFence(
  connection: Doc<"metaAdConnections"> | null,
  account: Doc<"metaAdAccounts">,
  fence: { generation: number; identityVersion: number; selectionVersion: number },
): boolean {
  return connection?.generation === fence.generation && connection.identityVersion === fence.identityVersion &&
    fence.selectionVersion === (account.selectionVersion ?? 0) && account.reasonCode !== "deselected";
}

/** Use the last 28 complete reporting dates in the Meta account's time zone. */
export function reportingWindow(timeZone: string, now: number): SpendWindow {
  const { year, month, day } = calendarDateInTimeZone(timeZone, now);
  const dayKey = (offset: number) => new Date(Date.UTC(year, month - 1, day + offset)).toISOString().slice(0, 10);
  return { since: dayKey(-28), until: dayKey(-1) };
}

function decimalToMinor(value: unknown, currency: string): number | null {
  const scale = supportedCurrencyScale(currency);
  if (scale === null || typeof value !== "string" || !/^\d{1,16}(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (/[1-9]/.test(fraction.slice(scale))) return null;
  const minor = Number(whole + fraction.slice(0, scale).padEnd(scale, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}

export function parseDailySpend(
  value: unknown,
  scope: { accountId: string; currency: string; window: SpendWindow },
  adIds: ReadonlySet<string>
): DailySpend | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const date = row.date_start;
  const spendMinor = decimalToMinor(row.spend, scope.currency);
  if (row.account_id !== scope.accountId || row.account_currency !== scope.currency ||
      typeof row.ad_id !== "string" || !adIds.has(row.ad_id) ||
      typeof row.campaign_id !== "string" || !/^\d+$/.test(row.campaign_id) ||
      typeof row.campaign_name !== "string" || !row.campaign_name.trim() || row.campaign_name.length > 1024 ||
      typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date !== row.date_stop ||
      date < scope.window.since || date > scope.window.until || spendMinor === null) return null;
  return { adId: row.ad_id, metaCampaignId: row.campaign_id, name: row.campaign_name, date, spendMinor };
}

/** A duplicated ad/day makes a full read ambiguous. Never double-count it. */
export function groupCampaignDays(rows: readonly DailySpend[]): CampaignDay[] | null {
  const seen = new Set<string>();
  const grouped = new Map<string, CampaignDay>();
  let total = 0;
  for (const { adId, metaCampaignId, name, date, spendMinor } of rows) {
    const adDay = `${adId}:${date}`;
    if (seen.has(adDay)) return null;
    seen.add(adDay);
    const campaignDay = `${metaCampaignId}:${date}`;
    const combined = (grouped.get(campaignDay)?.spendMinor ?? 0) + spendMinor;
    total += spendMinor;
    if (!Number.isSafeInteger(total) || grouped.size > MAX_SPEND_ROWS) return null;
    grouped.set(campaignDay, { metaCampaignId, name, date, spendMinor: combined });
  }
  return grouped.size <= MAX_SPEND_ROWS ? [...grouped.values()] : null;
}
