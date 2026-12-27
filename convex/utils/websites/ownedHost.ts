import { z } from "zod";
import { WEBSITE_DOMAIN_TARGET, WEBSITE_PLATFORM_DOMAIN } from "../../websiteConfig";

export const INCLUDED = 100;
const id = z.string().regex(/^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i);
const result = z.object({ success: z.literal(true), result: z.unknown() });
const record = z.object({ id, hostname: z.string(), status: z.string(), ssl: z.object({ status: z.string() }) });
const quota = z.object({
  used: z.number().int().nonnegative(), allocated: z.number().int().positive(),
  exceeded: z.boolean(), hard_cap: z.number().int().positive(),
});
const answers = z.object({
  Status: z.literal(0),
  Answer: z.array(z.object({ name: z.string(), type: z.number(), data: z.string() })).optional(),
});

export function ownedHost(input: string): string | null {
  const name = input.trim().toLowerCase();
  if (name.length > 242 || name === WEBSITE_PLATFORM_DOMAIN || name.endsWith("." + WEBSITE_PLATFORM_DOMAIN)) return null;
  const labels = name.split(".");
  if (labels.length < 3 || !/^[a-z]{2,63}$/.test(labels.at(-1) ?? "")) return null;
  return labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? name : null;
}

// Store a stable zone binding without returning deployment identifiers in getStatus.
export async function zoneBinding() {
  const zone = process.env.CF_SAAS_ZONE_ID;
  if (!zone || !/^[a-f0-9]{32}$/i.test(zone)) return undefined;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(zone.toLowerCase()));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

function providerConfigured() {
  return /^[a-f0-9]{32}$/i.test(process.env.CF_SAAS_ZONE_ID ?? "") && Boolean(process.env.CF_SAAS_API_TOKEN?.trim());
}

export function configured() {
  return process.env.DEALER_DOMAIN_ROUTING_READY === "true" && providerConfigured();
}

async function read(url: string, init: RequestInit): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { ...init, redirect: "error", signal: controller.signal });
    if (!response.ok) throw new Error("Service unavailable");
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

async function cloud(path: string, method: "GET" | "POST" | "DELETE" = "GET", body?: object) {
  // The enrollment switch must not strand an existing, zone-bound removal.
  if (method === "POST" ? !configured() : !providerConfigured()) throw new Error("Provider unavailable");
  const base = "https://api.cloudflare.com/client/v4/zones/" + process.env.CF_SAAS_ZONE_ID + "/custom_hostnames";
  const response = await read(base + path, {
    method, headers: { Authorization: "Bearer " + process.env.CF_SAAS_API_TOKEN, "Content-Type": "application/json" },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (path.startsWith("?")) {
    const listing = result.extend({
      result: z.array(record.pick({ id: true, hostname: true })),
      result_info: z.object({ total_count: z.number().int().nonnegative() }),
    }).parse(response);
    if (listing.result_info.total_count !== listing.result.length) throw new Error("Incomplete listing");
    return listing.result;
  }
  return result.parse(response).result;
}

const absolute = (host: string) => host.toLowerCase().replace(/\.$/, "");
async function dns(name: string, type: "CNAME" | "TXT", value: string) {
  const search = new URLSearchParams({ name, type });
  const response = await read("https://cloudflare-dns.com/dns-query?" + search, {
    method: "GET", headers: { Accept: "application/dns-json" },
  });
  if (z.object({ Status: z.literal(3) }).safeParse(response).success) return false;
  return answers.parse(response).Answer?.some(item => {
    if (absolute(item.name) !== name) return false;
    if (type === "TXT") return item.type === 16 && item.data === JSON.stringify(value);
    return item.type === 5 && absolute(item.data) === WEBSITE_DOMAIN_TARGET;
  }) ?? false;
}

export const owns = (host: string, token: string) => dns("_autoflow." + host, "TXT", token);

export async function hasFreeSlot() {
  if (!configured()) return false;
  const usage = quota.parse(await cloud("/quota"));
  // Local reservations can precede creation or survive removal. Only the
  // provider can report current usage for this quota scope.
  // The allocation is a billing threshold, not an enforced limit. Require a
  // non-Enterprise zone capped inside the allowance, even with another writer.
  return usage.hard_cap <= Math.min(INCLUDED, usage.allocated) && !usage.exceeded &&
    usage.used < Math.min(INCLUDED, usage.allocated, usage.hard_cap);
}

export async function provision(hostname: string) {
  const created = record.pick({ id: true, hostname: true }).parse(await cloud("", "POST", {
    hostname, ssl: { method: "http", type: "dv" },
  }));
  if (created.hostname !== hostname) throw new Error("Unexpected host");
  return created.id;
}

export async function inspect(host: string, identifier: string) {
  if (!configured()) throw new Error("Provider unavailable");
  const data = record.parse(await cloud("/" + id.parse(identifier)));
  if (data.id !== identifier || data.hostname !== host) throw new Error("Unexpected record");
  if (!await dns(host, "CNAME", WEBSITE_DOMAIN_TARGET)) return "dns";
  return data.status === "active" && data.ssl.status === "active" ? "active" : "tls";
}

// A missing GET or a failed request is never evidence of successful removal.
export async function confirmedAbsent(host: string) {
  const records = await cloud("?" + new URLSearchParams({ hostname: host }));
  return Array.isArray(records) && records.length === 0;
}

export async function disconnect(host: string, identifier: string) {
  const path = "/" + id.parse(identifier);
  const current = record.pick({ id: true, hostname: true }).parse(await cloud(path));
  if (current.id !== identifier || current.hostname !== host) throw new Error("Unexpected record");
  const deleted = z.object({ id }).parse(await cloud(path, "DELETE"));
  if (deleted.id !== identifier) throw new Error("Removal unconfirmed");
}
