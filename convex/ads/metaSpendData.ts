import type { adDetail } from "../schema/ads.schema";
import { v, type Infer } from "convex/values";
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
  conversations: v.optional(v.number()),
});
export type CampaignDay = { metaCampaignId: string; name: string; date: string; spendMinor: number; conversations?: number };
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
  return scaledDecimal(value, supportedCurrencyScale(currency));
}

function scaledDecimal(value: unknown, scale: number | null) {
  if (scale === null || typeof value !== "string" || !/^\d{1,16}(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  if (/[1-9]/.test(fraction.slice(scale))) return null;
  const minor = Number(whole + fraction.slice(0, scale).padEnd(scale, "0"));
  return Number.isSafeInteger(minor) ? minor : null;
}

// Meta publisher splits may include millionths of a currency unit. Reconcile them exactly
// before assigning display pennies to the largest remainders. No account or ledger amount changes.
export function platformAmounts(micros: number[], currency: string, totalMinor: number) {
  const scale = supportedCurrencyScale(currency);
  if (scale === null || !micros.length || micros.length > 10) return null;
  const divisor = 10 ** (6 - scale);
  const total = micros.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(total) || total !== totalMinor * divisor) return null;
  const amounts = micros.map(value => Math.floor(value / divisor));
  const extra = totalMinor - amounts.reduce((a, b) => a + b, 0);
  const order = micros.map((value, index) => ({ index, fraction: value % divisor }));
  order.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order.slice(0, extra)) amounts[index]++;
  return amounts;
}

// Meta reports a sparse list of action types. Replies and welcome messages are not starts.
// Keep an unavailable action breakdown distinct from a measured list with no starts.
export function conversationStarts(actions: unknown): number | undefined {
  if (!Array.isArray(actions)) return undefined;
  let count: number | undefined;
  for (const action of actions) {
    if (!action || typeof action.action_type !== "string") return undefined;
    if (action.action_type !== "onsite_conversion.messaging_conversation_started_7d") continue;
    if (count !== undefined || typeof action.value !== "string" || !/^\d+$/.test(action.value)) return undefined;
    count = Number(action.value);
    if (!Number.isSafeInteger(count)) return undefined;
  }
  return count ?? 0;
}

export function sumConversations(a: number | undefined, b: number | undefined) {
  if (a === undefined || b === undefined || !Number.isSafeInteger(a + b)) return undefined;
  return a + b;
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
  return { adId: row.ad_id, metaCampaignId: row.campaign_id, name: row.campaign_name, date, spendMinor,
    conversations: conversationStarts(row.actions) };
}

/** A duplicated ad/day makes a full read ambiguous. Never double-count it. */
export function groupCampaignDays(rows: readonly DailySpend[]): CampaignDay[] | null {
  const seen = new Set<string>();
  const grouped = new Map<string, CampaignDay>();
  let total = 0;
  for (const { adId, metaCampaignId, name, date, spendMinor, conversations } of rows) {
    const adDay = `${adId}:${date}`;
    if (seen.has(adDay)) return null;
    seen.add(adDay);
    const campaignDay = `${metaCampaignId}:${date}`;
    const prior = grouped.get(campaignDay);
    const combined = (prior?.spendMinor ?? 0) + spendMinor;
    total += spendMinor;
    if (!Number.isSafeInteger(total) || grouped.size > MAX_SPEND_ROWS) return null;
    grouped.set(campaignDay, { metaCampaignId, name, date, spendMinor: combined,
      conversations: prior ? sumConversations(prior.conversations, conversations) : conversations });
  }
  return grouped.size <= MAX_SPEND_ROWS ? [...grouped.values()] : null;
}

export type AdDetail = Infer<typeof adDetail>;
type Row = Record<string, unknown>;
export function objectRow(raw: unknown): Row {
  return raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Row : {};
}

function metric(value: unknown) {
  if (typeof value !== "string" || !/^\d{1,15}(?:\.\d{1,12})?$/.test(value)) return undefined;
  return Number(value);
}

export const deliveryFields = [
  "impressions", "reach", "frequency", "clicks", "unique_clicks", "ctr", "cpc", "cpm", "cpp",
  "inline_link_clicks", "inline_link_click_ctr", "cost_per_inline_link_click", "inline_post_engagement",
  "unique_ctr", "cost_per_unique_click", "social_spend", "unique_inline_link_clicks",
];
export const videoFields = ["video_play_actions", "video_p25_watched_actions", "video_p50_watched_actions",
  "video_p75_watched_actions", "video_p95_watched_actions", "video_p100_watched_actions",
  "video_thruplay_watched_actions", "video_avg_time_watched_actions", "outbound_clicks"];

export function readMetrics(row: Row, detail: AdDetail) {
  for (const key of deliveryFields) {
    const n = metric(row[key]);
    if (n !== undefined) detail.metrics[key] = n;
  }
  for (const key of videoFields) {
    const list = row[key];
    if (!Array.isArray(list) || list.length !== 1) continue;
    const n = metric(objectRow(list[0]).value);
    if (n !== undefined) detail.metrics[key] = n;
  }
  if (!Array.isArray(row.actions)) return;
  for (const action of row.actions.slice(0, 65)) {
    const { action_type: key, value } = objectRow(action);
    const n = metric(value);
    if (typeof key === "string" && /^[a-z][a-z0-9_.]{0,75}$/.test(key) && !(key in detail.events) && n !== undefined) {
      detail.events[key] = n;
    }
  }
}

function pickSettings(out: AdDetail["settings"], data: Row, fields: string[], prefix = "") {
  for (const field of fields) {
    const value = data[field];
    const list = Array.isArray(value) ? value : [value];
    const parts = list.filter(x => typeof x === "string" || typeof x === "number" || typeof x === "boolean");
    if (parts.length) out[prefix + field] = parts.join(", ").slice(0, 180);
  }
}

// Only explicit display fields. No audience identifiers, custom coordinates, creative URLs or free-form targeting.
export function adSettings(raw: unknown, accountId: string, detail: AdDetail) {
  const row = objectRow(raw);
  const campaign = objectRow(row.campaign);
  const set = objectRow(row.adset);
  if (row.id !== detail.adId || row.account_id !== accountId || row.campaign_id !== detail.metaCampaignId ||
    campaign.id !== detail.metaCampaignId || !row.adset_id || row.adset_id !== set.id ||
    set.campaign_id !== detail.metaCampaignId) return;
  const out = detail.settings;
  pickSettings(out, row, ["name", "status", "effective_status", "created_time", "updated_time", "adset_id"]);
  pickSettings(out, objectRow(row.creative), ["call_to_action_type", "object_type"]);
  const shared = ["status", "effective_status", "daily_budget", "lifetime_budget", "bid_strategy"];
  pickSettings(out, campaign, [...shared, "objective", "buying_type", "special_ad_categories"], "campaign_");
  pickSettings(out, set, [...shared, "name", "optimization_goal", "billing_event", "destination_type",
    "start_time", "end_time", "bid_amount"], "set_");
  const target = objectRow(set.targeting);
  pickSettings(out, target, ["age_min", "age_max", "genders", "publisher_platforms", "device_platforms",
    "facebook_positions", "instagram_positions", "messenger_positions", "audience_network_positions"]);
  pickSettings(out, objectRow(target.targeting_automation), ["advantage_audience"]);
  const geo = objectRow(target.geo_locations);
  pickSettings(out, geo, ["countries", "location_types"]);
  for (const key of ["cities", "regions"]) {
    const locations = geo[key];
    if (Array.isArray(locations)) pickSettings(out, { [key]: locations.map(x => objectRow(x).name) }, [key]);
  }
}

export function periodRow(raw: unknown, scope: { accountId: string; currency: string; window: SpendWindow }, ads: AdDetail[], platform: boolean) {
  const row = objectRow(raw);
  const detail = ads.find(a => a.adId === row.ad_id && a.metaCampaignId === row.campaign_id);
  const amount = platform ? scaledDecimal(row.spend, 6) : decimalToMinor(row.spend, scope.currency);
  if (!detail || amount === null || row.account_id !== scope.accountId || row.account_currency !== scope.currency ||
    row.date_start !== scope.window.since || row.date_stop !== scope.window.until) return null;
  return { detail, row, amount };
}

export function platformTotals(rows: NonNullable<ReturnType<typeof periodRow>>[], detail: AdDetail, currency: string) {
  const parts = rows.filter(r => r.detail === detail);
  const amounts = platformAmounts(parts.map(part => part.amount), currency, detail.spendMinor);
  if (!amounts) return;
  const seen = new Set<string>();
  const platforms: AdDetail["platforms"] = [];
  for (const [index, { row }] of parts.entries()) {
    const name = row.publisher_platform;
    if (typeof name !== "string" || !/^[a-z_]{1,32}$/.test(name) || seen.has(name)) return;
    seen.add(name);
    const count = (n: unknown) => typeof n === "string" && /^\d{1,15}$/.test(n) ? Number(n) : undefined;
    platforms.push({ name, spendMinor: amounts[index], impressions: count(row.impressions), clicks: count(row.clicks),
      starts: conversationStarts(row.actions) });
  }
  detail.platforms = platforms;
}
