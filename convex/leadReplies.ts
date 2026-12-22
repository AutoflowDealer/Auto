import { v } from "convex/values";
import { query } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { activeLeads } from "./dashboardShowroom";
import { requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { unansweredMessages } from "../lib/leads/waitingForReply";

/** Newest messages read from each platform. Older ones are not counted, and the answer says so. */
export const MAX_EVENTS_PER_PLATFORM = 1000;

/**
 * For each open lead whose customer wrote on social media: when they last wrote
 * and what still waits for an answer. Times and counts only, never the text.
 *
 * One read of each event table for the whole list, not one per lead. The
 * materialised `socialConversations` rows are not used: there an automatic reply
 * counts as an answer.
 */
export const waiting = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_LEADS]);

    const [open, instagram, facebook] = await Promise.all([
      activeLeads(ctx, args.orgId),
      ctx.db
        .query("instagramEvents")
        .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
        .order("desc")
        .take(MAX_EVENTS_PER_PLATFORM + 1),
      ctx.db
        .query("facebookEvents")
        .withIndex("by_org", (q) => q.eq("orgId", args.orgId))
        .order("desc")
        .take(MAX_EVENTS_PER_PLATFORM + 1),
    ]);

    const byCustomer = new Map<
      Id<"customers">,
      Array<(Doc<"instagramEvents"> | Doc<"facebookEvents">) & { platform: "instagram" | "facebook" }>
    >();
    for (const [platform, events] of [["instagram", instagram], ["facebook", facebook]] as const) {
      for (const event of events.slice(0, MAX_EVENTS_PER_PLATFORM)) {
        if (!event.customerId || !event.text?.trim()) continue;
        const messages = byCustomer.get(event.customerId) ?? [];
        messages.push({ ...event, platform });
        byCustomer.set(event.customerId, messages);
      }
    }

    const leads = open.rows.flatMap((lead) => {
      const messages = byCustomer.get(lead.customerId);
      if (!messages) return [];
      const unanswered = unansweredMessages(messages);
      return [{
        leadId: lead._id,
        assignedUserId: lead.assignedUserId ?? null,
        lastMessageAt: Math.max(...messages.map((message) => message._creationTime)),
        unansweredCount: unanswered.length,
        waitingSince: unanswered.length
          ? Math.min(...unanswered.map((message) => message._creationTime))
          : null,
      }];
    });
    // Longest waiting first; answered chats after them.
    leads.sort((a, b) => (a.waitingSince ?? Infinity) - (b.waitingSince ?? Infinity));

    return {
      leads,
      complete:
        open.complete &&
        instagram.length <= MAX_EVENTS_PER_PLATFORM &&
        facebook.length <= MAX_EVENTS_PER_PLATFORM,
    };
  },
});
