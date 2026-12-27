import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { action, internalAction, query, type MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { internalMutation, mutation } from "./functions";
import { getSettingsByOrg, publishedWebsiteAddress } from "./utils/websites/templateAccess";
import { requirePlanFeature } from "./utils/subscriptionFeatures";
import { requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { writeAuditLog } from "./utils/auditLog";
import { configured, confirmedAbsent, disconnect, hasFreeSlot, INCLUDED, inspect, ownedHost, owns, provision, zoneBinding } from "./utils/websites/ownedHost";

type Org = Id<"organizations">;
type Claim = NonNullable<Doc<"websiteSettings">["ownedDomain"]>;
const key = { orgId: v.id("organizations"), token: v.string() };
const command = { ...key, remove: v.boolean() };
const receipt = { ...key, attempt: v.string() };
const hours = 60 * 60 * 1000;

function unavailable(): never {
  throw new ConvexError("Unable to update this address. Refresh and try again.");
}

async function current(ctx: MutationCtx, orgId: Org, token: string, attempt?: string) {
  const settings = await getSettingsByOrg(ctx, orgId);
  const claim = settings?.ownedDomain;
  if (!settings || !claim || claim.token !== token || (attempt && claim.attempt !== attempt)) return unavailable();
  const row = await ctx.db.query("websiteDomains").withIndex("by_domain", q => q.eq("domain", claim.hostname)).unique();
  const alias = row?.orgId === orgId && row.websiteSettingsId === settings._id &&
    row.type === "external_custom_domain" && !row.isPrimary && row.registrarProvider === "cloudflare-saas" ? row : null;
  return { settings, claim, alias, occupied: Boolean(row) };
}

export const start = mutation({
  returns: v.null(),
  args: { orgId: v.id("organizations"), hostname: v.string() },
  handler: async (ctx, { orgId, hostname }) => {
    const { user } = await requireTenantAuth(ctx, orgId, [PERMISSIONS.WEBSITE_DOMAIN_MANAGE]);
    await requirePlanFeature(ctx, orgId, "websiteBuilder");
    const host = ownedHost(hostname);
    if (!host) throw new ConvexError("Enter a hostname such as www.example.com.");
    if (!configured()) throw new ConvexError("Domain connections are not available yet.");
    const settings = await getSettingsByOrg(ctx, orgId);
    if (!settings || settings.ownedDomain || !settings.defaultSubdomain) return unavailable();
    if (await ctx.db.query("websiteDomains").withIndex("by_domain", q => q.eq("domain", host)).first()) return unavailable();
    await ctx.db.patch(settings._id, { ownedDomain: { hostname: host, token: crypto.randomUUID(), state: "proof" } });
    await writeAuditLog(ctx, user, { orgId, action: "domain verification started", targetTable: "websiteSettings", targetId: settings._id });
    return null;
  },
});

// Domain managers do not need access to the dealer's draft, routing, or other website settings.
export const connectionInfo = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    ready: v.boolean(), setup: v.boolean(), live: v.boolean(),
    claim: v.optional(v.object({ hostname: v.string(), token: v.string(), state: v.string() })),
  }),
  handler: async (ctx, { orgId }) => {
    await requireTenantAuth(ctx, orgId, [PERMISSIONS.WEBSITE_DOMAIN_MANAGE]);
    await requirePlanFeature(ctx, orgId, "websiteBuilder");
    const settings = await getSettingsByOrg(ctx, orgId);
    const claim = settings?.ownedDomain;
    return {
      ready: configured(), setup: Boolean(settings?.defaultSubdomain),
      live: Boolean(settings && await publishedWebsiteAddress(ctx, settings)),
      claim: claim ? { hostname: claim.hostname, token: claim.token, state: claim.state } : undefined,
    };
  },
});

// Remain able to disconnect an address after losing the website plan.
export const removalInfo = query({
  returns: v.union(v.null(), v.object({ hostname: v.string(), token: v.string(), removing: v.boolean() })),
  args: { orgId: v.id("organizations") },
  handler: async (ctx, { orgId }) => {
    await requireTenantAuth(ctx, orgId, [PERMISSIONS.WEBSITE_DOMAIN_MANAGE]);
    const claim = (await getSettingsByOrg(ctx, orgId))?.ownedDomain;
    return claim ? { hostname: claim.hostname, token: claim.token, removing: claim.state === "removing" } : null;
  },
});

export const open = internalMutation({
  args: { orgId: v.id("organizations"), token: v.string(), remove: v.boolean() },
  handler: async (ctx, { orgId, token, remove }) => {
    const { user } = await requireTenantAuth(ctx, orgId, [PERMISSIONS.WEBSITE_DOMAIN_MANAGE]);
    if (!remove) await requirePlanFeature(ctx, orgId, "websiteBuilder");
    const { settings, claim, alias, occupied } = await current(ctx, orgId, token);
    const attempt = crypto.randomUUID();
    if (remove && !alias) {
      await ctx.db.patch(settings._id, { ownedDomain: undefined });
      return null;
    }
    if (!remove && (claim.state === "removing" || occupied && !alias || !configured())) return unavailable();
    // Don't invalidate an in-flight create. An unidentified row may only be
    // released following a confirmed empty provider inventory for this name.
    if (alias && !alias.registrarDomainId && Date.now() - alias.createdAt < 5 * 60_000) return unavailable();
    if (!remove && alias?.registrarDomainId) {
      await schedule(ctx, { orgId, token, attempt }, 0, 1);
    }
    if (remove && alias) {
      await ctx.db.patch(alias._id, { status: "suspended", aliasExpiresAt: undefined, updatedAt: Date.now() });
      await writeAuditLog(ctx, user, { orgId, action: "domain removal requested", targetTable: "websiteDomains", targetId: alias._id });
    }
    await ctx.db.patch(settings._id, { ownedDomain: { ...claim, attempt, state: remove ? "removing" : claim.state } });
    return { host: claim.hostname, providerId: alias?.registrarDomainId, reserved: Boolean(alias), zone: alias?.providerZoneBinding, attempt };
  },
});

// Reservations include pending and uncertain requests in the local ceiling.
// The provider hard cap independently bounds outside and simultaneous writers.
export const reserve = internalMutation({
  args: { orgId: v.id("organizations"), token: v.string(), attempt: v.string() },
  handler: async (ctx, { orgId, token, attempt }) => {
    await requireTenantAuth(ctx, orgId, [PERMISSIONS.WEBSITE_DOMAIN_MANAGE]);
    await requirePlanFeature(ctx, orgId, "websiteBuilder");
    const { claim, settings, occupied } = await current(ctx, orgId, token, attempt);
    if (occupied || claim.state === "removing" || !configured()) return unavailable();
    const rows = await ctx.db.query("websiteDomains").withIndex("by_type", q => q.eq("type", "external_custom_domain")).take(INCLUDED);
    if (rows.length >= INCLUDED) {
      await ctx.db.patch(settings._id, { ownedDomain: { ...claim, state: "full" } });
      return null;
    }
    const zone = await zoneBinding();
    if (!zone) return unavailable();
    await ctx.db.insert("websiteDomains", {
      providerZoneBinding: zone,
      orgId, websiteSettingsId: settings._id, domain: claim.hostname, isPrimary: false,
      type: "external_custom_domain", registrarProvider: "cloudflare-saas", status: "pending",
      dnsStatus: "pending", sslStatus: "pending", autoRenew: false, createdAt: Date.now(), updatedAt: Date.now(),
    });
    await ctx.db.patch(settings._id, { ownedDomain: { ...claim, state: "support" } });
    return zone;
  },
});

type Receipt = { orgId: Org; token: string; attempt: string };
async function schedule(ctx: MutationCtx, work: Receipt, retry: number, delay: number) {
  await ctx.scheduler.runAfter(hours * delay, internal.ownedDomains.refresh, { ...work, retry });
}

// A scheduled mutation arms the next retry before it dispatches a single-shot
// action. New observations rotate the attempt and retire obsolete retry jobs.
export const refresh = internalMutation({
  args: { orgId: v.id("organizations"), token: v.string(), attempt: v.string(), retry: v.number() },
  handler: async (ctx, { retry, ...work }) => {
    const settings = await getSettingsByOrg(ctx, work.orgId);
    const claim = settings?.ownedDomain;
    if (!claim || claim.token !== work.token || claim.attempt !== work.attempt || claim.state === "removing") return;
    const { alias } = await current(ctx, work.orgId, work.token, work.attempt);
    if (!alias?.registrarDomainId || !alias.providerZoneBinding || alias.providerZoneBinding !== await zoneBinding()) return;
    if (retry < 3) await schedule(ctx, work, retry + 1, 2);
    await ctx.scheduler.runAfter(0, internal.ownedDomains.recheck, {
      ...work, providerId: alias.registrarDomainId, zone: alias.providerZoneBinding, host: claim.hostname, retry,
    });
  },
});

// Expire the displayed state even if every scheduled provider call was lost.
// Public reads also compare aliasExpiresAt directly at request time.
export const expire = internalMutation({
  args: { orgId: v.id("organizations"), token: v.string(), validUntil: v.number() },
  handler: async (ctx, { orgId, token, validUntil }) => {
    const settings = await getSettingsByOrg(ctx, orgId);
    const claim = settings?.ownedDomain;
    if (!settings || !claim || claim.token !== token || claim.state !== "active" ||
        claim.validUntil !== validUntil || Date.now() < validUntil) return;
    const { alias } = await current(ctx, orgId, token);
    if (alias) await ctx.db.patch(alias._id, { status: "pending", updatedAt: Date.now() });
    await ctx.db.patch(settings._id, { ownedDomain: { ...claim, state: "dns", validUntil: undefined } });
  },
});

export const finish = internalMutation({
  args: { orgId: v.id("organizations"), token: v.string(), attempt: v.string(),
    retry: v.optional(v.number()), providerId: v.optional(v.string()), state: v.union(
    v.literal("proof"), v.literal("full"), v.literal("dns"), v.literal("tls"), v.literal("active"), v.literal("removed"),
  ) },
  handler: async (ctx, args) => {
    const { orgId, token, attempt, state, providerId } = args;
    const { settings, claim, alias } = await current(ctx, orgId, token, attempt);
    if (alias && (!alias.providerZoneBinding || alias.providerZoneBinding !== await zoneBinding())) return unavailable();
    if (state === "removed") {
      if (claim.state !== "removing" || !alias || alias.registrarDomainId !== providerId) return unavailable();
      await ctx.db.delete(alias._id);
      await ctx.db.patch(settings._id, { ownedDomain: undefined });
      return;
    }
    if (claim.state === "removing") return unavailable();
    const next = crypto.randomUUID();
    const validUntil = state === "active" ? Date.now() + 24 * hours : undefined;
    if (state === "full") {
      if (!alias || alias.registrarDomainId) return unavailable();
      await ctx.db.delete(alias._id);
    } else if (alias) {
      if (!providerId || (alias.registrarDomainId && alias.registrarDomainId !== providerId)) return unavailable();
      const live = state === "active";
      await ctx.db.patch(alias._id, {
        registrarDomainId: providerId, status: live ? "active" : "pending",
        dnsStatus: live || state === "tls" ? "configured" : "pending",
        sslStatus: live ? "active" : "pending", aliasExpiresAt: validUntil,
        updatedAt: Date.now(),
      });
      if (validUntil) await ctx.scheduler.runAt(validUntil, internal.ownedDomains.expire, { orgId, token, validUntil });
      const retry = args.retry ?? -1;
      if (live || retry < 3) await schedule(ctx, { orgId, token, attempt: next }, live ? 0 : retry + 1, live ? 12 : 2);
    } else if (state !== "proof") return unavailable();
    await ctx.db.patch(settings._id, { ownedDomain: { ...claim, state, attempt: next, validUntil } });
  },
});

type Operation = { zone?: string; reserved: boolean; host: string; providerId?: string; attempt: string };
export const manage = action({
  returns: v.null(),
  args: command,
  handler: async (ctx, args): Promise<null> => {
    const ref = internal.ownedDomains;
    try {
      const op: Operation | null = await ctx.runMutation(ref.open, args);
      if (!op) return null;
      const { orgId, token } = args;
      const work = { orgId, token, attempt: op.attempt };
      if (op.reserved && (!op.zone || op.zone !== await zoneBinding())) return unavailable();
      let providerId = op.providerId;
      if (!providerId && op.reserved) {
        if (!await confirmedAbsent(op.host)) return unavailable();
        await ctx.runMutation(ref.finish, { ...work, state: args.remove ? "removed" : "full" });
        return null;
      }
      if (args.remove) {
        if (!providerId) return unavailable();
        try {
          await disconnect(op.host, providerId);
        } catch {
          if (!await confirmedAbsent(op.host)) return unavailable();
        }
        await ctx.runMutation(ref.finish, { ...work, providerId, state: "removed" });
        return null;
      }
      if (!await owns(op.host, token)) {
        await ctx.runMutation(ref.finish, { ...work, providerId, state: "proof" });
        return null;
      }
      if (!providerId) {
        const reservedZone: string | null = await ctx.runMutation(ref.reserve, work);
        if (!reservedZone) return null;
        if (reservedZone !== await zoneBinding()) return unavailable();
        let allowed = false;
        try {
          allowed = await hasFreeSlot();
        } catch {
          console.error("Domain quota unavailable");
        }
        if (!allowed) {
          await ctx.runMutation(ref.finish, { ...work, state: "full" });
          return null;
        }
        providerId = await provision(op.host);
        let state: "dns" | "tls" | "active" = "dns";
        try {
          state = await inspect(op.host, providerId);
        } catch {
          console.error("Initial verification pending");
        }
        await ctx.runMutation(ref.finish, { ...work, providerId, state });
        return null;
      }
      const state = await inspect(op.host, providerId);
      await ctx.runMutation(ref.finish, { ...work, providerId, state });
      return null;
    } catch {
      console.error("Dealer domain operation could not complete");
      return unavailable();
    }
  },
});

export const recheck = internalAction({
  args: { ...receipt, zone: v.string(), host: v.string(), providerId: v.string(), retry: v.number() },
  handler: async (ctx, { host, zone, ...work }): Promise<void> => {
    if (!configured() || zone !== await zoneBinding()) return;
    let state: Claim["state"] = "proof";
    try {
      if (await owns(host, work.token)) state = await inspect(host, work.providerId);
    } catch {
      console.error("Scheduled domain verification unavailable");
      return;
    }
    try {
      await ctx.runMutation(internal.ownedDomains.finish, { ...work, state });
    } catch {
      console.error("Scheduled domain verification no longer current");
    }
  },
});
