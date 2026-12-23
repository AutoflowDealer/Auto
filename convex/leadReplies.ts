import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { activeLeads } from "./dashboardShowroom";
import { requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { unansweredMessages } from "../lib/leads/waitingForReply";

// Together at most 8,400 messages in one read, inside Convex's per-query limits.
/** Customers whose chats are read, the most recently worked leads first. */
const MAX_CUSTOMERS = 200;
/** Newest messages read from each platform for one customer. */
const MAX_EVENTS_PER_CUSTOMER = 20;

async function customerChats(ctx: QueryCtx, orgId: Id<"organizations">, customerId: Id<"customers">) {
  const [instagram, facebook] = await Promise.all([
    ctx.db
      .query("instagramEvents")
      .withIndex("by_org_customer", (q) => q.eq("orgId", orgId).eq("customerId", customerId))
      .order("desc")
      .take(MAX_EVENTS_PER_CUSTOMER + 1),
    ctx.db
      .query("facebookEvents")
      .withIndex("by_org_customer", (q) => q.eq("orgId", orgId).eq("customerId", customerId))
      .order("desc")
      .take(MAX_EVENTS_PER_CUSTOMER + 1),
  ]);

  return {
    messages: [
      ...instagram.slice(0, MAX_EVENTS_PER_CUSTOMER).map((event) => ({ ...event, platform: "instagram" as const })),
      ...facebook.slice(0, MAX_EVENTS_PER_CUSTOMER).map((event) => ({ ...event, platform: "facebook" as const })),
    ],
    capped: instagram.length > MAX_EVENTS_PER_CUSTOMER || facebook.length > MAX_EVENTS_PER_CUSTOMER,
  };
}

const lastWorked = (lead: Doc<"leads">) => lead.updatedAt ?? lead._creationTime;

/**
 * For each open lead whose customer wrote on social media: when they last wrote
 * and what still waits for an answer. Times and counts only, never the text.
 *
 * Chats are read by customer, so another customer's traffic cannot push one out.
 * The materialised `socialConversations` rows are not used: there an automatic
 * reply counts as an answer.
 */
export const waiting = query({
  args: { orgId: v.id("organizations") },
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_LEADS]);

    const open = await activeLeads(ctx, args.orgId);
    const customerIds = [
      ...new Set([...open.rows].sort((a, b) => lastWorked(b) - lastWorked(a)).map((lead) => lead.customerId)),
    ];
    const chats = new Map(
      await Promise.all(
        customerIds
          .slice(0, MAX_CUSTOMERS)
          .map(async (customerId) => [customerId, await customerChats(ctx, args.orgId, customerId)] as const)
      )
    );

    let complete = open.complete && customerIds.length <= MAX_CUSTOMERS;
    const leads = open.rows.flatMap((lead) => {
      const chat = chats.get(lead.customerId);
      if (!chat) return [];
      const written = chat.messages.filter((message) => message.text?.trim());
      if (!written.length) {
        // Older messages with text may exist beyond the cap.
        if (chat.capped) complete = false;
        return [];
      }
      const unanswered = unansweredMessages(chat.messages);
      return [{
        leadId: lead._id,
        assignedUserId: lead.assignedUserId ?? null,
        lastMessageAt: Math.max(...written.map((message) => message._creationTime)),
        unansweredCount: unanswered.length,
        waitingSince: unanswered.length
          ? Math.min(...unanswered.map((message) => message._creationTime))
          : null,
        /** True when this customer has more messages than were read. */
        capped: chat.capped,
      }];
    });
    // Longest waiting first; answered chats after them.
    leads.sort((a, b) => (a.waitingSince ?? Infinity) - (b.waitingSince ?? Infinity));

    return { leads, complete };
  },
});
