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

export const META_ADS_GRAPH_VERSION = "v25.0";
const GRAPH_ORIGIN = "https://graph.facebook.com";
const PAGE_LIMIT = 100;
export const META_ADS_MAX_PAGES = 10;
const REQUEST_TIMEOUT_MS = 10_000;

/** Permissions a read-only ads token may carry. `ads_management` or anything else refuses the token. */
export const META_ADS_ALLOWED_PERMISSIONS: readonly string[] = ["ads_read", "business_management", "public_profile"];

export type MetaAdsReasonCode =
  | "token_invalid"
  | "session_invalid"
  | "throttled"
  | "transient"
  | "malformed"
  | "incomplete"
  | "not_read_only"
  | "missing_ads_read"
  | "decrypt_failed"
  | "not_configured"
  | "deselected";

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
const INVALID_SESSION_SUBCODES: readonly number[] = [458, 459, 460, 463, 467];
const THROTTLE_CODES: readonly number[] = [4, 17, 32, 613, 80000, 80003, 80004];

type GraphEnvelope = { error?: { code?: unknown; error_subcode?: unknown }; data?: unknown; paging?: { next?: unknown } } | null;

function classifyErrorBody(status: number, body: GraphEnvelope): GraphResult<never> {
  const code = body?.error?.code;
  const subcode = body?.error?.error_subcode;
  if (code === 190) return { kind: "lost", reasonCode: "token_invalid" };
  if (code === 102 && typeof subcode === "number" && INVALID_SESSION_SUBCODES.includes(subcode)) {
    return { kind: "lost", reasonCode: "session_invalid" };
  }
  if (status === 429 || (typeof code === "number" && THROTTLE_CODES.includes(code))) {
    return { kind: "failed", reasonCode: "throttled" };
  }
  return { kind: "failed", reasonCode: status >= 500 ? "transient" : "malformed" };
}

async function getJson(url: URL, token: string): Promise<GraphResult<GraphEnvelope>> {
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
    if (!res.ok) return classifyErrorBody(res.status, body);
    if (body === null || typeof body !== "object") return { kind: "failed", reasonCode: "malformed" };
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

function nextPageUrl(next: unknown): URL | "none" | "invalid" {
  if (next === undefined || next === null) return "none";
  if (typeof next !== "string") return "invalid";
  try {
    const url = new URL(next);
    if (url.origin !== GRAPH_ORIGIN) return "invalid";
    url.searchParams.delete("access_token");
    return url;
  } catch {
    return "invalid";
  }
}

/** Reads `/me/permissions`; the token is read-only only if it holds ads_read and nothing outside the allowlist. */
export async function checkReadOnlyPermissions(token: string): Promise<GraphResult<true>> {
  const res = await getJson(graphUrl("/me/permissions", {}), token);
  if (res.kind !== "ok") return res;
  const data = res.value?.data;
  if (!Array.isArray(data)) return { kind: "failed", reasonCode: "malformed" };
  const granted: string[] = [];
  for (const row of data as unknown[]) {
    const entry = row as { permission?: unknown; status?: unknown } | null;
    if (!entry || typeof entry.permission !== "string" || typeof entry.status !== "string") {
      return { kind: "failed", reasonCode: "malformed" };
    }
    if (entry.status === "granted") granted.push(entry.permission);
  }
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

/**
 * Enumerates `/me/adaccounts` completely or not at all. Hitting the page bound, a broken page or a
 * malformed row returns a failure, never a partial list, so the caller cannot mistake it for absence.
 */
export async function enumerateAdAccounts(token: string): Promise<GraphResult<DiscoveredAdAccount[]>> {
  const accounts = new Map<string, DiscoveredAdAccount>();
  let url: URL = graphUrl("/me/adaccounts", {
    fields: "account_id,name,currency,account_status",
    limit: String(PAGE_LIMIT),
  });
  for (let page = 0; page < META_ADS_MAX_PAGES; page += 1) {
    const res = await getJson(url, token);
    if (res.kind !== "ok") return res;
    const data = res.value?.data;
    if (!Array.isArray(data)) return { kind: "failed", reasonCode: "malformed" };
    for (const row of data as unknown[]) {
      const account = parseAccount(row);
      if (!account) return { kind: "failed", reasonCode: "malformed" };
      accounts.set(account.accountId, account);
    }
    const next = nextPageUrl(res.value?.paging?.next);
    if (next === "none") return { kind: "ok", value: [...accounts.values()] };
    if (next === "invalid") return { kind: "failed", reasonCode: "malformed" };
    url = next;
  }
  return { kind: "failed", reasonCode: "incomplete" };
}
