import { getDocumentSize, v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import { metaAdId } from "./metaText";
import { hasReadHeadroom } from "./transactionReadHeadroom";
import { recordDmContact } from "./leadActivity";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { PERMISSIONS } from "./permissions";
import { requirePlanFeature } from "./subscriptionFeatures";
import { requireOwnedRow, requireTenantAuth } from "./tenancy";

const dmTarget = v.object({
  orgId: v.id("organizations"),
  customerId: v.id("customers"),
  leadId: v.optional(v.id("leads")),
});

/** Keep the existing routing choice. Freeze what the referral or sole open lead proved at receipt. */
export async function socialLeadAtIntake(ctx: MutationCtx, orgId: Id<"organizations">, customerId: Id<"customers">, referral?: string) {
  // Pilot membership governs storage. A real referral still rules out an unrelated lead.
  const adId = metaAdId(referral);
  const leads = ctx.db.query("leads")
    .withIndex("by_org_customer", q => q.eq("orgId", orgId).eq("customerId", customerId));
  let leadId: Id<"leads"> | undefined;
  for await (const lead of leads) {
    if (lead.isDeleted || lead.stage === "WON" || lead.stage === "LOST") continue;
    if (!leadId) {
      leadId = lead._id;
      if (adId && lead.adAttribution?.adId !== adId) return { leadId, certain: false };
    } else if (!adId || lead.adAttribution?.adId === adId) {
      return { leadId, certain: false };
    }
  }
  // No open lead means this message creates the lead and supplies its first touch.
  return { leadId, certain: true };
}

export const manualReplyFields = {
  manualReplyText: v.string(),
  manualRepliedByUserId: v.id("users"),
  dmTarget: v.optional(dmTarget),
  aiDraftId: v.optional(v.id("aiDrafts")),
};

/** Use the event selected before the provider call. A newer message or a moved link cannot take credit. */
export async function saveDeliveredReply(
  ctx: MutationCtx,
  table: "facebookEvents" | "instagramEvents",
  eventId: Id<"facebookEvents"> | Id<"instagramEvents">,
  args: { manualReplyText: string; manualRepliedByUserId: Id<"users">; dmTarget?: Infer<typeof dmTarget> },
  linked: Id<"aiDrafts"> | null,
) {
  const { dmTarget: target, manualReplyText, manualRepliedByUserId } = args;
  const stamp = { manualReplyText, manualRepliedByUserId, manualReplyAiDraftId: linked ?? undefined, manualRepliedAt: Date.now() };
  if (!target) {
    await ctx.db.patch(eventId, stamp);
    return;
  }
  const event = await requireOwnedRow(ctx, target.orgId, table, eventId);
  const checked = { ...stamp, dmContactChecked: true };
  // A patch removes a draft link when its value is undefined. Size the stored document.
  const { manualReplyAiDraftId: _prior, ...stored } = event;
  const { manualReplyAiDraftId, ...fields } = checked;
  const projected = { ...stored, ...fields, ...(manualReplyAiDraftId ? { manualReplyAiDraftId } : {}) };
  if (getDocumentSize(projected) > 1024 * 1024) {
    // Never lose a receipt to the new marker. The operator can see and resolve the unchecked row.
    console.error("DM contact marker at document limit", eventId);
    await ctx.db.patch(eventId, { ...stamp, dmContactChecked: undefined });
    return;
  }
  await ctx.db.patch(eventId, checked);
  if (target.leadId && event.customerId === target.customerId && event.leadId === target.leadId) {
    const remaining = await ctx.meta.getTransactionMetrics();
    // The receipt may have rebuilt a long conversation. Leave capacity for the lead,
    // customer and aggregate writes, or schedule only the bookkeeping, never the send.
    if (!(await hasReadHeadroom(ctx)) || remaining.bytesRead.remaining < 6 * 1024 * 1024 ||
        remaining.bytesWritten.remaining < 2 * 1024 * 1024 || remaining.documentsWritten.remaining < 32) {
      await ctx.scheduler.runAfter(0, internal.leadReplies.finishDmContact, {
        eventId, leadId: target.leadId, customerId: target.customerId, at: stamp.manualRepliedAt,
      });
      return;
    }
    await recordDmContact(ctx, { ...event, ...stamp });
  }
}

interface DmAccessArgs {
  orgId: Id<"organizations">;
  customerId: Id<"customers">;
}

type SocialPlatform = "instagram" | "facebook";

export interface SocialDmAccess<Event> {
  user: Doc<"users">;
  /** Null when the customer has no private-message event on this platform. */
  dmEvent: Event | null;
}

type Ctx = QueryCtx | MutationCtx;

/** The organization's settings row, for the callers that use it (the send paths). */
export async function readOrgSettings(ctx: Ctx, orgId: Id<"organizations">): Promise<Doc<"orgSettings"> | null> {
  return await ctx.db
    .query("orgSettings")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .unique();
}

/**
 * Tenant auth with EDIT_LEADS and the Social Inbox plan feature: the part of
 * the access rule that needs no customer data.
 */
export async function requireSocialInboxAccess(ctx: Ctx, orgId: Id<"organizations">): Promise<Doc<"users">> {
  const { user } = await requireTenantAuth(ctx, orgId, [PERMISSIONS.EDIT_LEADS]);
  await requirePlanFeature(ctx, orgId, "socialInbox");
  return user;
}

/**
 * A customer's newest direct-message events on one platform, newest first.
 * One indexed read of at most `limit` rows however many comment events the
 * customer has: the index ends in `kind`.
 */
export async function newestDmEvents(
  ctx: Ctx,
  args: DmAccessArgs & { platform: SocialPlatform },
  limit: number
): Promise<(Doc<"instagramEvents"> | Doc<"facebookEvents">)[]> {
  if (args.platform === "instagram") {
    return await ctx.db
      .query("instagramEvents")
      .withIndex("by_org_customer_kind", (q) =>
        q.eq("orgId", args.orgId).eq("customerId", args.customerId).eq("kind", "dm")
      )
      .order("desc")
      .take(limit);
  }
  return await ctx.db
    .query("facebookEvents")
    .withIndex("by_org_customer_kind", (q) =>
      q.eq("orgId", args.orgId).eq("customerId", args.customerId).eq("kind", "dm")
    )
    .order("desc")
    .take(limit);
}

/**
 * The one rule for "may this member work a customer's private-message thread":
 * `requireSocialInboxAccess`, then the customer's newest direct-message event
 * on that platform in that organization (read by organization, so another
 * dealership's rows are never reachable).
 *
 * Used by both manual-send access queries and by the AI draft request, so the
 * three can never drift apart. Callers that need the organization's settings
 * read them with `readOrgSettings`.
 */
export async function requireSocialDmAccess(
  ctx: Ctx,
  args: DmAccessArgs & { platform: "instagram" }
): Promise<SocialDmAccess<Doc<"instagramEvents">>>;
export async function requireSocialDmAccess(
  ctx: Ctx,
  args: DmAccessArgs & { platform: "facebook" }
): Promise<SocialDmAccess<Doc<"facebookEvents">>>;
export async function requireSocialDmAccess(
  ctx: Ctx,
  args: DmAccessArgs & { platform: SocialPlatform }
): Promise<SocialDmAccess<Doc<"instagramEvents"> | Doc<"facebookEvents">>>;
export async function requireSocialDmAccess(
  ctx: Ctx,
  args: DmAccessArgs & { platform: SocialPlatform }
): Promise<SocialDmAccess<Doc<"instagramEvents"> | Doc<"facebookEvents">>> {
  const user = await requireSocialInboxAccess(ctx, args.orgId);
  const [dmEvent = null] = await newestDmEvents(ctx, args, 1);
  return { user, dmEvent };
}
