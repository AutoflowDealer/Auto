/**
 * SCRUM-1171 S2: the one read-only Meta Graph client for ads discovery and health.
 *
 * - Fixed origin and version; only GET exists here, so no write endpoint is reachable.
 * - The token travels in the `Authorization: Bearer` header (RFC 6750), never in the URL.
 * - A `paging.next` URL is accepted only on the fixed origin, and its `access_token` query is dropped.
 * - Errors are classified into fixed reason codes from the allowlisted `error.code` and
 *   `error.error_subcode` fields. The Graph body and the token are never returned, thrown or logged.
 *
 * Meta docs: https://developers.facebook.com/docs/graph-api/guides/error-handling/ (190 = token
 * invalid; 102 = session error, the subcode says why) and /docs/graph-api/results/ (cursor paging).
 */

import { parseCreativeSignals, type CreativeSignals } from "./metaAdOwnership";
import { adSettings, conversationStarts, decimalToMinor, scaledDecimal, platformAmounts, deliveryFields, objectRow, readMetrics, videoFields, type AdDetail, parseDailySpend, type DailySpend, type SpendWindow } from "./metaSpendData";

export const META_ADS_GRAPH_VERSION = "v25.0";
const GRAPH_ORIGIN = "https://graph.facebook.com";
const PAGE_LIMIT = 100;
export const META_ADS_MAX_PAGES = 10;
const REQUEST_TIMEOUT_MS = 10_000;

/** Permissions a read-only ads token may carry. `ads_management` or anything else refuses the token. */
export const META_ADS_ALLOWED_PERMISSIONS: readonly string[] = ["ads_read", "public_profile"];

type MalformedStage = "http" | "body" | "data" | "row" | "paging";

export type MetaAdsReasonCode =
  | "token_invalid"
  | "session_invalid"
  | "throttled"
  | "transient"
  | "malformed"
  | `malformed_${MalformedStage}`
  | "incomplete"
  | "not_read_only"
  | "missing_ads_read"
  | "decrypt_failed"
  | "not_configured"
  | "deselected"
  | "account_unavailable"
  | "access_missing"
  | "request_refused";

export type GraphResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "lost"; reasonCode: MetaAdsReasonCode }
  | { kind: "failed"; reasonCode: MetaAdsReasonCode };

export interface DiscoveredAdAccount {
  accountId: string;
  name: string;
  currency: string;
  /** Meta's own `account_status`, kept apart from the connection status. */
  accountStatus: number;
}

// Session subcodes under code 102 that mean the token is no longer valid for the user.
const INVALID_SESSION_SUBCODES: ReadonlySet<number> = new Set([458, 459, 460, 463, 467]);
const THROTTLE_CODES: ReadonlySet<number> = new Set([4, 17, 32, 341, 368, 613, 80000, 80003, 80004, 80014]);
const TEMPORARY_CODES: ReadonlySet<number> = new Set([1, 2]);

/** 10 and 200-299: the permission is not granted or was removed. */
function isMissingAccess(code: number): boolean {
  return code === 10 || (code >= 200 && code <= 299);
}

type GraphEnvelope = { error?: { code?: unknown; error_subcode?: unknown }; data?: unknown; paging?: unknown } | null;

/** The ads check can identify the failed stage without returning or storing Meta's response body. */
function malformedResponse(adsRead: boolean, stage: MalformedStage): GraphResult<never> {
  return { kind: "failed", reasonCode: adsRead ? `malformed_${stage}` : "malformed" };
}

function classifyErrorBody(status: number, body: GraphEnvelope, adsRead: boolean): GraphResult<never> {
  const code = body?.error?.code;
  const subcode = body?.error?.error_subcode;
  if (code === 190) return { kind: "lost", reasonCode: "token_invalid" };
  if (code === 102 && typeof subcode === "number" && INVALID_SESSION_SUBCODES.has(subcode)) {
    return { kind: "lost", reasonCode: "session_invalid" };
  }
  if (typeof code === "number" && isMissingAccess(code)) return { kind: "lost", reasonCode: "access_missing" };
  if (status === 429 || (typeof code === "number" && THROTTLE_CODES.has(code))) {
    return { kind: "failed", reasonCode: "throttled" };
  }
  if (typeof code === "number" && TEMPORARY_CODES.has(code)) return { kind: "failed", reasonCode: "transient" };
  // Meta refused a parameter or field: the request is ours to fix, which `malformed` would hide.
  if (code === 100) return { kind: "failed", reasonCode: "request_refused" };
  if (status >= 500) return { kind: "failed", reasonCode: "transient" };
  return malformedResponse(adsRead, "http");
}

async function getJson(url: URL, token: string, adsRead: boolean): Promise<GraphResult<GraphEnvelope>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as GraphEnvelope;
    if (!res.ok) return classifyErrorBody(res.status, body, adsRead);
    if (body === null || typeof body !== "object") return malformedResponse(adsRead, "body");
    return { kind: "ok", value: body };
  } catch {
    // Transport, timeout or redirect failure. The cause is dropped: it could echo request details.
    return { kind: "failed", reasonCode: "transient" };
  } finally {
    clearTimeout(timer);
  }
}

function graphUrl(path: string, params: Record<string, string>): URL {
  const url = new URL(`${GRAPH_ORIGIN}/${META_ADS_GRAPH_VERSION}${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

/** The list a URL reads: its last path segment. Meta may name the user by numeric id instead of `me` before it. */
function edgeOf(url: URL): string {
  return url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
}

/** Meta can return a different version or omit it. Keep the first request's version, account and fields. */
function nextAdsCursor(url: URL, first: URL): URL | "invalid" {
  const unversioned = first.pathname.slice(META_ADS_GRAPH_VERSION.length + 1);
  const nextEdge = url.pathname.replace(/^\/v\d+\.\d+(?=\/)/, "");
  if (nextEdge !== unversioned) return "invalid";
  const cursors = url.searchParams.getAll("after");
  if (cursors.length !== 1 || !cursors[0]) return "invalid";
  const next = new URL(first);
  next.searchParams.set("after", cursors[0]);
  return next;
}

/**
 * "none" only when there is no `paging`, or it is an object with no `next`. Any other shape is not a last
 * page. A `next` URL must stay on the fixed origin and on the edge being read.
 */
function nextPageUrl(paging: unknown, first: URL, adsRead: boolean): URL | "none" | "invalid" {
  if (paging === undefined) return "none";
  if (typeof paging !== "object" || paging === null || Array.isArray(paging)) return "invalid";
  const { next } = paging as { next?: unknown };
  if (next === undefined) return "none";
  if (typeof next !== "string") return "invalid";
  try {
    const url = new URL(next);
    if (url.origin !== GRAPH_ORIGIN) return "invalid";
    if (adsRead) return nextAdsCursor(url, first);
    if (edgeOf(url) !== edgeOf(first)) return "invalid";
    url.searchParams.delete("access_token");
    return url;
  } catch {
    return "invalid";
  }
}

/**
 * Reads a Graph list completely or not at all. Hitting the page bound, a broken page or a malformed row
 * returns a failure, never a partial list, so a caller cannot mistake an unread row for an absent one.
 */
async function readAllPages<T>(
  first: URL,
  token: string,
  parseRow: (row: unknown) => T | null,
  {
    maxPages = META_ADS_MAX_PAGES,
    deadline = Number.POSITIVE_INFINITY,
    adsRead = false,
    canRead = async () => true,
  }: { maxPages?: number; deadline?: number; adsRead?: boolean; canRead?: () => Promise<boolean> } = {}
): Promise<GraphResult<T[]>> {
  const rows: T[] = [];
  let url = first;
  for (let page = 0; page < maxPages; page += 1) {
    if (!(await canRead()) || Date.now() >= deadline) return { kind: "failed", reasonCode: "incomplete" };
    const res = await getJson(url, token, adsRead);
    if (res.kind !== "ok") return res;
    const data = res.value?.data;
    if (!Array.isArray(data)) return malformedResponse(adsRead, "data");
    for (const raw of data as unknown[]) {
      const row = parseRow(raw);
      if (row === null) return malformedResponse(adsRead, "row");
      rows.push(row);
    }
    const next = nextPageUrl(res.value?.paging, first, adsRead);
    if (next === "none") return { kind: "ok", value: rows };
    if (next === "invalid") return malformedResponse(adsRead, "paging");
    url = next;
  }
  return { kind: "failed", reasonCode: "incomplete" };
}

// The statuses Meta documents for a permission. Any other value cannot be read as "not granted".
const PERMISSION_STATUSES: readonly string[] = ["granted", "declined", "expired"];

function parsePermission(row: unknown): { permission: string; status: string } | null {
  const r = row as { permission?: unknown; status?: unknown } | null;
  if (!r || typeof r.permission !== "string" || typeof r.status !== "string") return null;
  if (!PERMISSION_STATUSES.includes(r.status)) return null;
  return { permission: r.permission, status: r.status };
}

/** Reads `/me/permissions`; the token is read-only only if it holds ads_read and nothing outside the allowlist. */
export async function checkReadOnlyPermissions(token: string): Promise<GraphResult<true>> {
  const res = await readAllPages(graphUrl("/me/permissions", { limit: String(PAGE_LIMIT) }), token, parsePermission);
  if (res.kind !== "ok") return res;
  const granted = res.value.filter((entry) => entry.status === "granted").map((entry) => entry.permission);
  if (granted.some((p) => !META_ADS_ALLOWED_PERMISSIONS.includes(p))) return { kind: "failed", reasonCode: "not_read_only" };
  if (!granted.includes("ads_read")) return { kind: "failed", reasonCode: "missing_ads_read" };
  return { kind: "ok", value: true };
}

function parseAccount(row: unknown): DiscoveredAdAccount | null {
  const r = row as { account_id?: unknown; name?: unknown; currency?: unknown; account_status?: unknown } | null;
  if (!r || typeof r.account_id !== "string" || !r.account_id) return null;
  if (typeof r.name !== "string" || typeof r.currency !== "string" || typeof r.account_status !== "number") return null;
  return { accountId: r.account_id, name: r.name, currency: r.currency, accountStatus: r.account_status };
}

/** Enumerates `/me/adaccounts`, one entry per account id. */
export async function enumerateAdAccounts(token: string): Promise<GraphResult<DiscoveredAdAccount[]>> {
  const url = graphUrl("/me/adaccounts", { fields: "account_id,name,currency,account_status", limit: String(PAGE_LIMIT) });
  const res = await readAllPages(url, token, parseAccount);
  if (res.kind !== "ok") return res;
  return { kind: "ok", value: [...new Map(res.value.map((a) => [a.accountId, a])).values()] };
}

/** One ad as far as this client reads it: its number and the identity fields of its creative. */
export interface AccountAd {
  campaignId?: string;
  adId: string;
  signals: CreativeSignals | null;
}

/** An account shared with other businesses holds more ads than the other lists here. */
export const META_ADS_MAX_AD_PAGES = 50;

/**
 * Identity only. No name, text, picture or spend may be added: these ads include other businesses'.
 * Fields: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative
 */
const AD_FIELDS =
  "id,creative{actor_id,effective_object_story_id,instagram_user_id,branded_content,branded_content_sponsor_page_id," +
  "facebook_branded_content}";

/**
 * Every status an ad list returns. `DELETED` cannot be listed; `ARCHIVED` is omitted unless asked for
 * (developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status).
 */
const LISTABLE_AD_STATUSES = [
  "ACTIVE",
  "PAUSED",
  "PENDING_REVIEW",
  "DISAPPROVED",
  "PREAPPROVED",
  "PENDING_BILLING_INFO",
  "CAMPAIGN_PAUSED",
  "ARCHIVED",
  "ADSET_PAUSED",
  "IN_PROCESS",
  "WITH_ISSUES",
];

function parseAd(row: unknown): AccountAd | null {
  const r = row as { id?: unknown; creative?: unknown; campaign_id?: unknown } | null;
  if (!r || typeof r.id !== "string" || !/^[0-9]+$/.test(r.id)) return null;
  const campaignId = typeof r.campaign_id === "string" && /^\d+$/.test(r.campaign_id) ? r.campaign_id : undefined;
  return { adId: r.id, signals: parseCreativeSignals(r.creative), ...(campaignId ? { campaignId } : {}) };
}

/** Reads all the ads of one ad account, completely or not at all. `deadline` stops the next page. */
export async function enumerateAccountAds(
  token: string,
  accountId: string,
  deadline: number,
  canRead: () => Promise<boolean>,
  includeCampaign = false
): Promise<GraphResult<AccountAd[]>> {
  // The id goes into the path, so anything but digits is refused.
  if (!/^[0-9]+$/.test(accountId)) return { kind: "failed", reasonCode: "malformed" };
  const url = graphUrl(`/act_${accountId}/ads`, {
    // The spend reader discards campaign IDs for every ad it cannot verify as owned.
    fields: includeCampaign ? `${AD_FIELDS},campaign_id` : AD_FIELDS,
    effective_status: JSON.stringify(LISTABLE_AD_STATUSES),
    limit: String(PAGE_LIMIT),
  });
  return await readAllPages(url, token, parseAd, { maxPages: META_ADS_MAX_AD_PAGES, deadline, adsRead: true, canRead });
}

export async function readAdsAccountTimeZone(token: string, accountId: string, currency: string): Promise<GraphResult<string>> {
  if (!/^\d+$/.test(accountId)) return { kind: "failed", reasonCode: "malformed" };
  const result = await getJson(graphUrl(`/act_${accountId}`, { fields: "account_id,currency,timezone_name" }), token, true);
  if (result.kind !== "ok") return result;
  const account = result.value as { account_id?: unknown; currency?: unknown; timezone_name?: unknown };
  if (account?.account_id !== accountId || account.currency !== currency ||
      typeof account.timezone_name !== "string" || !account.timezone_name) return malformedResponse(true, "body");
  return { kind: "ok", value: account.timezone_name };
}

export async function readVerifiedAdSpend(
  token: string,
  scope: { accountId: string; currency: string; adIds: readonly string[]; window: SpendWindow },
  deadline: number,
  canRead: () => Promise<boolean>
): Promise<GraphResult<DailySpend[]>> {
  const { accountId, adIds, window } = scope;
  if (!/^\d+$/.test(accountId) || adIds.length === 0 || adIds.length > 20 ||
      !adIds.every((id) => /^\d+$/.test(id))) return { kind: "failed", reasonCode: "malformed" };
  const url = graphUrl(`/act_${accountId}/insights`, {
    fields: "account_id,account_currency,ad_id,campaign_id,campaign_name,date_start,date_stop,spend,actions",
    level: "ad",
    time_range: JSON.stringify(window),
    time_increment: "1",
    limit: "200",
    filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: adIds }]),
  });
  const allowed = new Set(adIds);
  return await readAllPages(url, token, (row) => parseDailySpend(row, scope, allowed), {
    maxPages: 10, deadline, canRead, adsRead: true,
  });
}

const settingsFields = [
  "id,account_id,campaign_id,adset_id,name,status,effective_status,created_time,updated_time",
  "creative{call_to_action_type,object_type}",
  "campaign{id,status,effective_status,objective,buying_type,daily_budget,lifetime_budget,bid_strategy,special_ad_categories}",
  "adset{id,campaign_id,name,status,effective_status,optimization_goal,billing_event,destination_type,start_time,end_time,daily_budget,lifetime_budget,bid_strategy,bid_amount,targeting}",
].join(",");

type DetailScope = { accountId: string; currency: string; window: SpendWindow };

function verifiedTotals(rows: DailySpend[], links: Map<string, string>) {
  const totals = new Map<string, AdDetail>();
  for (const { adId, metaCampaignId, spendMinor } of rows) {
    if (links.get(adId) !== metaCampaignId || !/^\d+$/.test(adId)) continue;
    const entry = totals.get(adId) ?? { adId, metaCampaignId, spendMinor: 0, settings: {}, metrics: {}, events: {}, platforms: [] };
    entry.spendMinor += spendMinor;
    totals.set(adId, entry);
  }
  return [...totals.values()].filter(x => x.spendMinor > 0);
}

function periodRow(raw: unknown, scope: DetailScope, ads: AdDetail[], platform: boolean) {
  const row = objectRow(raw);
  const detail = ads.find(a => a.adId === row.ad_id && a.metaCampaignId === row.campaign_id);
  const amount = platform ? scaledDecimal(row.spend, 6) : decimalToMinor(row.spend, scope.currency);
  if (!detail || amount === null || row.account_id !== scope.accountId || row.account_currency !== scope.currency ||
    row.date_start !== scope.window.since || row.date_stop !== scope.window.until) return null;
  return { detail, row, amount };
}

function platformTotals(rows: NonNullable<ReturnType<typeof periodRow>>[], detail: AdDetail, currency: string) {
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

// Optional enrichment never substitutes account-wide figures. Reach and frequency are read once per full window.
export async function readAdDetails(token: string, scope: DetailScope, daily: DailySpend[], links: Map<string, string>,
  shared: Set<string>,
  deadline: number, canRead: () => Promise<boolean>): Promise<AdDetail[] | undefined> {
  const ads = verifiedTotals(daily, links);
  if (!ads.length || ads.length > 20 || !/^\d+$/.test(scope.accountId)) return undefined;
  const read = (fields: string[], platform = false) => readAllPages(
    graphUrl(`/act_${scope.accountId}/insights`, {
      fields: ["account_id,account_currency,ad_id,campaign_id,date_start,date_stop,spend,actions", ...fields].join(","),
      level: "ad", time_range: JSON.stringify(scope.window), limit: "200",
      filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: ads.map(a => a.adId) }]),
      ...(platform ? { breakdowns: "publisher_platform" } : {}),
    }), token, row => periodRow(row, scope, ads, platform), { maxPages: 3, deadline, canRead, adsRead: true });
  let result = await read([...deliveryFields, ...videoFields]);
  if (result.kind === "failed" && result.reasonCode === "request_refused") result = await read(deliveryFields.slice(0, 12));
  if (result.kind === "ok") {
    for (const ad of ads) {
      const matches = result.value.filter(r => r.detail === ad);
      if (matches.length === 1 && matches[0].amount === ad.spendMinor) readMetrics(matches[0].row, ad);
    }
    const platforms = await read(["impressions", "clicks"], true);
    if (platforms.kind === "ok") {
      for (const ad of ads) platformTotals(platforms.value, ad, scope.currency);
    } else if (platforms.kind === "lost" || platforms.reasonCode === "throttled") return undefined;
  } else if (result.kind === "lost" || result.reasonCode === "throttled") return undefined;
  for (const ad of ads) {
    if (shared.has(ad.metaCampaignId) || shared.has("*")) continue;
    if (Date.now() >= deadline || !(await canRead())) return undefined;
    const settings = await getJson(graphUrl("/" + ad.adId, { fields: settingsFields }), token, true);
    if (settings.kind === "ok") adSettings(settings.value, scope.accountId, ad);
    else if (settings.kind === "lost" || settings.reasonCode === "throttled") break;
  }
  return JSON.stringify(ads).length < 120_000 ? ads : undefined;
}
