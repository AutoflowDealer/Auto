import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { messagingAdId } from "../utils/metaText";
import { hasReadHeadroom } from "../utils/transactionReadHeadroom";

export const platform = v.union(v.literal("facebook"), v.literal("instagram"));
export const conversationFields = { platform, customerId: v.id("customers") };
type Platform = "facebook" | "instagram";
type Message = Doc<"instagramEvents"> | Doc<"facebookEvents">;

export async function leadConversation(ctx: QueryCtx, lead: Doc<"leads">) {
  const source = lead.adAttribution?.source;
  if (source !== "messenger" && source !== "instagram") return null;
  const channel = source === "instagram" ? "instagram" : "facebook";
  const table = channel === "instagram" ? "instagramEvents" : "facebookEvents";
  const event = await ctx.db.query(table).withIndex("by_org_lead",
    q => q.eq("orgId", lead.orgId).eq("leadId", lead._id)).first();
  if (event?.kind !== "dm" || event.customerId !== lead.customerId) return null;
  if (event.adReferral && event.adReferral.adId !== lead.adAttribution?.adId) return null;
  return { platform: channel, customerId: lead.customerId } as const;
}

export async function recentThreads(ctx: QueryCtx, orgId: Id<"organizations">, owned: ReadonlySet<string>) {
  const messages: Message[] = [];
  for (const table of ["facebookEvents", "instagramEvents"] as const) {
    const events = await ctx.db.query(table).withIndex("by_org_ad_time",
      q => q.eq("orgId", orgId).gt("adReferral.at", 0)).order("desc").take(40);
    messages.push(...events);
  }
  const seen = new Set<string>();
  const threads = [];
  for (const event of messages.sort((a, b) => b._creationTime - a._creationTime)) {
    if (threads.length >= 10 || !(await hasReadHeadroom(ctx))) break;
    const { customerId, adReferral } = event;
    if (!customerId || event.kind !== "dm" || !adReferral || !owned.has(adReferral.adId)) continue;
    const channel: Platform = "senderInstagramId" in event ? "instagram" : "facebook";
    const key = channel + customerId;
    if (seen.has(key)) continue;
    const customer = await ctx.db.get(customerId);
    if (!customer || customer.orgId !== orgId || customer.isDeleted) continue;
    seen.add(key);
    const name = [customer.firstName, customer.lastName].filter(Boolean).join(" ").trim();
    threads.push({ customerId, name: name || null, platform: channel, at: adReferral.at });
  }
  return threads;
}

type DirectMessage = Record<string, unknown> & {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: { mid?: string; is_echo?: boolean };
};
type Delivery = {
  object?: string;
  entry?: Array<{ id?: string; messaging?: DirectMessage[] }>;
};

async function verifiedDelivery(ctx: MutationCtx, source: Platform, hash: string): Promise<Delivery | null> {
  if (!/^[a-f0-9]{64}$/.test(hash)) return null;
  const row = await ctx.db.query("webhookLogs").withIndex("by_source_and_eventId",
    q => q.eq("source", source).eq("eventId", hash)).unique();
  if (!row?.rawPayload || row.payloadTruncated || row.status !== "success" || row.payloadSha256 !== hash) return null;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(row.rawPayload));
  if (Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("") !== hash) return null;
  const payload: Delivery = JSON.parse(row.rawPayload);
  return payload?.object === (source === "instagram" ? "instagram" : "page") ? payload : null;
}

/** Replay only the referral. No lead creation, replies, notifications or changes to reporting dates. */
export async function restoreDelivery(ctx: MutationCtx, orgId: Id<"organizations">, source: Platform,
  hash: string, owned: ReadonlySet<string>, pageId: string) {
  const settings = await ctx.db.query("orgSettings").withIndex("by_org", q => q.eq("orgId", orgId)).unique();
  if (!settings || settings.facebookPageId !== pageId) return 0;
  const receiver = await uniqueReceiver(ctx, orgId, source, settings);
  if (!receiver) return 0;
  const delivery = await verifiedDelivery(ctx, source, hash);
  let restored = 0;
  for (const entry of delivery?.entry ?? []) {
    if (entry.id !== receiver) continue;
    for (const event of entry.messaging ?? []) {
      if (await restoreMessage(ctx, { orgId, source, receiver, owned }, event)) restored++;
    }
  }
  return restored;
}

async function restoreMessage(ctx: MutationCtx, scope: {
  orgId: Id<"organizations">; source: Platform; receiver: string; owned: ReadonlySet<string>;
}, event: DirectMessage) {
  const { orgId, source, receiver, owned } = scope;
  const mid = event.message?.mid;
  const adId = messagingAdId(event);
  if (event.recipient?.id !== receiver || !event.sender?.id || event.message?.is_echo ||
      typeof mid !== "string" || !mid || !adId || !owned.has(adId)) return false;
  const table = source === "facebook" ? "facebookEvents" : "instagramEvents";
  const dm = await ctx.db.query(table).withIndex("by_org_external",
    q => q.eq("orgId", orgId).eq("externalId", mid)).unique();
  if (!dm?.customerId || dm.kind !== "dm" || dm.adReferral) return false;
  const sender = "senderInstagramId" in dm ? dm.senderInstagramId : dm.senderFacebookId;
  if (sender !== event.sender.id) return false;
  const customer = await ctx.db.get(dm.customerId);
  if (!customer || customer.orgId !== orgId || customer.isDeleted) return false;
  await ctx.db.patch(dm._id, { adReferral: { adId, at: Math.floor(dm._creationTime) } });
  return true;
}

async function uniqueReceiver(ctx: QueryCtx, orgId: Id<"organizations">, source: Platform,
  settings: Doc<"orgSettings">) {
  const receiver = source === "facebook" ? settings.facebookPageId : settings.instagramWebhookAccountId;
  if (!receiver) return null;
  const holders = source === "facebook"
    ? await ctx.db.query("orgSettings").withIndex("by_facebook_page_id", q => q.eq("facebookPageId", receiver)).take(2)
    : await ctx.db.query("orgSettings").withIndex("by_instagram_webhook_account_id",
      q => q.eq("instagramWebhookAccountId", receiver)).take(2);
  if (holders.length !== 1 || holders[0].orgId !== orgId) return null;
  return receiver;
}
