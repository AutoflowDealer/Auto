/**
 * SCRUM-1207: a member's team conversations, and how far a read or delivered mark may move.
 *
 * Membership is read from the member's own `dmParticipantState` rows (index `by_user`). Both ways of creating a conversation
 * write one row for every member, and no path removes a member. `dmConversations.memberIds` stays the authority: a row whose
 * conversation does not list the user, or belongs to another dealership, is ignored.
 */
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { internalMessagingTables } from "../schema/internalMessaging.schema";
import { makeDocCache } from "./saleCommissionPage";
import { hasReadHeadroom, inTurn } from "./transactionReadHeadroom";

/** One conversation as the lists return it (`describeConversations`). */
export const listedConversationValidator = v.object({
  ...internalMessagingTables.dmConversations.validator.fields,
  _id: v.id("dmConversations"),
  _creationTime: v.number(),
  members: v.array(v.object({ _id: v.id("users"), name: v.string(), imageUrl: v.optional(v.string()) })),
  hasUnread: v.boolean(),
  isMuted: v.boolean(),
  lastDeliveredAt: v.number(),
});

/** Participant rows read for one member, across every dealership the member belongs to. */
export const MEMBER_CONVERSATION_LIMIT = 300;
/** The dealership's newest conversations, read as well when the member has more rows than the limit. */
const RECENT_ORG_CONVERSATIONS = 100;

export interface MemberConversation {
  conversation: Doc<"dmConversations">;
  state: Doc<"dmParticipantState"> | null;
}

export function participantState(ctx: QueryCtx, conversationId: Id<"dmConversations">, userId: Id<"users">) {
  return ctx.db
    .query("dmParticipantState")
    .withIndex("by_conversation_user", (q) => q.eq("conversationId", conversationId).eq("userId", userId))
    .unique();
}

/**
 * The member's conversations in one dealership, newest activity first. `complete` is false when some could not be read; the
 * dealership's newest conversations are then read too, so a chat with recent activity is still at the head of the list.
 * Reads at most 301 rows and 300 conversations, plus, only when incomplete, 100 conversations and their rows.
 */
export async function readMemberConversations(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  userId: Id<"users">,
): Promise<{ items: MemberConversation[]; complete: boolean }> {
  const rows = await ctx.db
    .query("dmParticipantState")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(MEMBER_CONVERSATION_LIMIT + 1);

  let complete = rows.length <= MEMBER_CONVERSATION_LIMIT;
  const found = new Map<Id<"dmConversations">, MemberConversation>();
  const isMine = (conversation: Doc<"dmConversations">) =>
    conversation.orgId === orgId && conversation.memberIds.includes(userId);

  let outOfHeadroom = false;
  await inTurn(rows.slice(0, MEMBER_CONVERSATION_LIMIT), async (state) => {
    if (outOfHeadroom) return;
    if (!(await hasReadHeadroom(ctx))) {
      outOfHeadroom = true;
      complete = false;
      return;
    }
    const conversation = await ctx.db.get(state.conversationId);
    if (conversation && isMine(conversation)) found.set(conversation._id, { conversation, state });
  });

  if (!complete) {
    const recent = await ctx.db
      .query("dmConversations")
      .withIndex("by_org_lastMessageAt", (q) => q.eq("orgId", orgId))
      .order("desc")
      .take(RECENT_ORG_CONVERSATIONS);
    await inTurn(
      recent.filter((c) => isMine(c) && !found.has(c._id)),
      async (conversation) => {
        const state = await participantState(ctx, conversation._id, userId);
        found.set(conversation._id, { conversation, state });
      },
    );
  }

  const items = [...found.values()].sort(
    (a, b) =>
      b.conversation.lastMessageAt - a.conversation.lastMessageAt ||
      b.conversation._creationTime - a.conversation._creationTime,
  );
  return { items, complete };
}

export function isUnread({ conversation, state }: MemberConversation, userId: Id<"users">): boolean {
  return (
    conversation.lastMessageSenderId !== undefined &&
    conversation.lastMessageSenderId !== userId &&
    conversation.lastMessageAt > (state?.lastReadAt ?? 0)
  );
}

export function countUnread(items: MemberConversation[], userId: Id<"users">): number {
  return items.filter((item) => isUnread(item, userId)).length;
}

/** The rows of the chat list: the conversation, its members, and this member's own state. Each user is read once. */
export function describeConversations(ctx: QueryCtx, items: MemberConversation[], userId: Id<"users">) {
  const readUser = makeDocCache<"users">((id) => ctx.db.get(id));

  return Promise.all(
    items.map(async (item) => {
      const members = await Promise.all(
        item.conversation.memberIds.map(async (id) => {
          const u = await readUser(id);
          return u ? { _id: u._id, name: u.name ?? u.email, imageUrl: u.imageUrl } : null;
        }),
      );
      return {
        ...item.conversation,
        members: members.filter((member) => member !== null),
        hasUnread: isUnread(item, userId),
        isMuted: item.state?.isMuted ?? false,
        lastDeliveredAt: item.state?.lastDeliveredAt ?? 0,
      };
    }),
  );
}

/**
 * The time a mark advances to. With `seenMessageId`, the message the person saw: a later one stays unmarked. Without it,
 * the server's newest, as tabs and phones that do not send it expect.
 */
export async function markTime(
  ctx: QueryCtx,
  conversation: Doc<"dmConversations">,
  seenMessageId: Id<"dmMessages"> | undefined,
): Promise<number> {
  const latest = await ctx.db
    .query("dmMessages")
    .withIndex("by_conversation", (q) => q.eq("conversationId", conversation._id))
    .order("desc")
    .first();

  if (!seenMessageId) return Math.max(Date.now(), conversation.lastMessageAt, latest?._creationTime ?? 0);

  const seen = seenMessageId === latest?._id ? latest : await ctx.db.get(seenMessageId);
  if (!seen || seen.conversationId !== conversation._id) throw new Error("Message not found.");
  // The preview time of the newest message is what unread compares against, and it may be later than the message itself.
  return seen._id === latest?._id ? Math.max(seen._creationTime, conversation.lastMessageAt) : seen._creationTime;
}
