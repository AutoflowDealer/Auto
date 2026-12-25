import { vi } from "vitest";
import { convexTestWithComponents } from "./convexTest";
import schema from "../convex/schema";
import type { Id } from "../convex/_generated/dataModel";
import { ALL_PERMISSIONS, PERMISSIONS } from "../convex/utils/permissions";

/** Test scaffolding for the SCRUM-1171 S2 Meta ads connection. Lives outside `convex/` so it never ships. */

export const SYNTHETIC_TOKEN = "EAAGsyntheticTOKENzz0123456789SECRETvalue";
export const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(11)));
export const OTHER_MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(12)));

export type Harness = ReturnType<typeof convexTestWithComponents>;

export type ModuleMap = Record<string, () => Promise<unknown>>;

/**
 * Vite lists a test's own directory with "./" keys while convex-test needs every key under the
 * convex root, so those entries are rewritten to "../ads/" (the tests live in convex/ads).
 */
export function adsModules(glob: ModuleMap): ModuleMap {
  return Object.fromEntries(Object.entries(glob).map(([key, load]) => [key.startsWith("./") ? `../ads/${key.slice(2)}` : key, load]));
}

export function newHarness(modules: ModuleMap): Harness {
  return convexTestWithComponents(schema, modules);
}

export async function seedOrg(t: Harness, ownerClerkId: string) {
  const orgId = await t.run((ctx) => ctx.db.insert("organizations", { name: `Org ${ownerClerkId}`, createdAt: Date.now() }));
  await t.run((ctx) =>
    ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now() })
  );
  const userId = await t.run((ctx) => ctx.db.insert("users", { clerkId: ownerClerkId, email: `${ownerClerkId}@example.test` }));
  const roleId = await t.run((ctx) =>
    ctx.db.insert("roles", { orgId, name: "OWNER", permissions: [...ALL_PERMISSIONS], isSystemOwnerRole: true })
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  return orgId;
}

export async function addMember(t: Harness, orgId: Id<"organizations">, clerkId: string, permissions: string[]) {
  const userId = await t.run((ctx) => ctx.db.insert("users", { clerkId, email: `${clerkId}@example.test` }));
  const roleId = await t.run((ctx) => ctx.db.insert("roles", { orgId, name: `R-${clerkId}`, permissions, isSystemOwnerRole: false }));
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
}

export const ADS_VIEWER = [PERMISSIONS.VIEW_ADS_PERFORMANCE];

export interface GraphCall {
  url: URL;
  authorization: string | null;
  method: string;
}

export type GraphReply = { status?: number; body: unknown } | "throw";
export type GraphHandler = (call: GraphCall) => GraphReply | Promise<GraphReply>;

export function granted(...names: string[]) {
  return { data: names.map((permission) => ({ permission, status: "granted" })) };
}

export function acct(id: string, name = `Account ${id}`, currency = "USD", account_status = 1) {
  return { account_id: id, name, currency, account_status };
}

/** Replaces global fetch with a router over the handler. Returns every recorded call. */
export function mockGraph(handler: GraphHandler): GraphCall[] {
  const calls: GraphCall[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const call: GraphCall = { url: new URL(String(input)), authorization: headers.get("authorization"), method: init?.method ?? "GET" };
      calls.push(call);
      const reply = await handler(call);
      if (reply === "throw") throw new TypeError("fetch failed");
      return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
    })
  );
  return calls;
}

/** Healthy default: ads_read only, the given accounts on one page. */
export function healthyGraph(accounts: unknown[]): GraphHandler {
  return (call) => {
    if (call.url.pathname.endsWith("/me/permissions")) return { body: granted("ads_read", "public_profile") };
    return { body: { data: accounts } };
  };
}

/**
 * Captures every console line into `sink` (literal spy targets, so the pilot door census can read them).
 * Errors print as `Name:message`; nothing else is stringified deeply.
 */
export function captureConsole(sink: string[]): void {
  const take = (...args: unknown[]) => {
    sink.push(args.map((a) => (a instanceof Error ? `${a.name}:${a.message}` : String(a))).join(" "));
  };
  vi.spyOn(console, "error").mockImplementation(take);
  vi.spyOn(console, "warn").mockImplementation(take);
  vi.spyOn(console, "log").mockImplementation(take);
  vi.spyOn(console, "info").mockImplementation(take);
}

/** Everything the console and every stored row could leak, serialized once for substring checks. */
export async function dumpEverything(t: Harness): Promise<string> {
  const tables = await t.run(async (ctx) => ({
    connections: await ctx.db.query("metaAdConnections").collect(),
    accounts: await ctx.db.query("metaAdAccounts").collect(),
    audit: await ctx.db.query("adminAuditLog").collect(),
    scheduled: await ctx.db.system.query("_scheduled_functions").collect(),
  }));
  return JSON.stringify(tables);
}

export interface AdsOrgs {
  t: Harness;
  orgId: Id<"organizations">;
  otherOrgId: Id<"organizations">;
  owner: ReturnType<Harness["withIdentity"]>;
  otherOwner: ReturnType<Harness["withIdentity"]>;
}

/** Two orgs with their owners; `pilot` says which are admitted. Callers unstub the env afterwards. */
export async function setupAdsOrgs(modules: ModuleMap, pilot: "both" | "first" = "both"): Promise<AdsOrgs> {
  const t = newHarness(modules);
  const orgId = await seedOrg(t, "ads_owner");
  const otherOrgId = await seedOrg(t, "other_owner");
  vi.stubEnv("META_ADS_PILOT_ORG_IDS", pilot === "both" ? `${orgId},${otherOrgId}` : orgId);
  vi.stubEnv("META_ADS_ENCRYPTION_KEY", MASTER_KEY);
  return {
    t,
    orgId,
    otherOrgId,
    owner: t.withIdentity({ subject: "ads_owner" }),
    otherOwner: t.withIdentity({ subject: "other_owner" }),
  };
}
