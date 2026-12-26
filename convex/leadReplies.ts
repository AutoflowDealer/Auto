import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { leadWork } from "./utils/leadActivity";
import { readOpenLeads } from "./utils/leadStageHelpers";
import { requireTenantAuth } from "./utils/tenancy";
import { PERMISSIONS } from "./utils/permissions";
import { inTurn, readBoundedStream } from "./utils/transactionReadHeadroom";
import { unansweredMessages } from "../lib/leads/waitingForReply";

// Together at most 8,400 messages. Their size is bounded separately, by the transaction's remaining headroom.
/** Customers whose chats are read, the most recently worked leads first. */
const MAX_CUSTOMERS = 200;
/** Newest messages read from each platform for one customer. */
const MAX_EVENTS_PER_CUSTOMER = 20;

/** Null when the transaction cannot take this customer's messages: a partly read chat could show a wrong count. */
async function customerChats(ctx: QueryCtx, orgId: Id<"organizations">, customerId: Id<"customers">) {
  // In turn, so each read sees what the one before it spent.
  const instagram = await readBoundedStream(
    ctx,
    ctx.db
      .query("instagramEvents")
      .withIndex("by_org_customer", (q) => q.eq("orgId", orgId).eq("customerId", customerId))
      .order("desc"),
    MAX_EVENTS_PER_CUSTOMER
  );
  if (instagram.outOfHeadroom) return null;
  const facebook = await readBoundedStream(
    ctx,
    ctx.db
      .query("facebookEvents")
      .withIndex("by_org_customer", (q) => q.eq("orgId", orgId).eq("customerId", customerId))
      .order("desc"),
    MAX_EVENTS_PER_CUSTOMER
  );
  if (facebook.outOfHeadroom) return null;

  return {
    messages: [
      ...instagram.docs.slice(0, MAX_EVENTS_PER_CUSTOMER).map((event) => ({ ...event, platform: "instagram" as const })),
      ...facebook.docs.slice(0, MAX_EVENTS_PER_CUSTOMER).map((event) => ({ ...event, platform: "facebook" as const })),
    ],
    capped: instagram.docs.length > MAX_EVENTS_PER_CUSTOMER || facebook.docs.length > MAX_EVENTS_PER_CUSTOMER,
  };
}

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
  returns: v.object({
    leads: v.array(
      v.object({
        leadId: v.id("leads"),
        assignedUserId: v.union(v.id("users"), v.null()),
        lastMessageAt: v.number(),
        unansweredCount: v.number(),
        waitingSince: v.union(v.number(), v.null()),
        capped: v.boolean(),
      })
    ),
    complete: v.boolean(),
  }),
  handler: async (ctx, args) => {
    await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_LEADS]);

    const open = await readOpenLeads(ctx, args.orgId);
    const customerIds = [
      ...new Set(open.rows
        .map((lead) => ({ customerId: lead.customerId, workedAt: leadWork(lead).workedAt }))
        .sort((a, b) => b.workedAt - a.workedAt)
        .map((lead) => lead.customerId)),
    ];
    let complete = open.complete && customerIds.length <= MAX_CUSTOMERS;
    const chats = new Map<Id<"customers">, NonNullable<Awaited<ReturnType<typeof customerChats>>>>();
    let outOfBudget = false;
    await inTurn(customerIds.slice(0, MAX_CUSTOMERS), async (customerId) => {
      if (outOfBudget) return;
      const chat = await customerChats(ctx, args.orgId, customerId);
      if (chat) chats.set(customerId, chat);
      else {
        outOfBudget = true;
        complete = false;
      }
    });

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
