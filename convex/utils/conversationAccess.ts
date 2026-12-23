/** Who may open a team conversation (docs/adr/2026-12-23-scrum1238-conversation-membership.md). */
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireAuth, requireTenantAuth } from "./tenancy";

/**
 * The conversation for the signed-in person, or why it stays closed to them. The organization is the stored
 * row's own. Throws for someone who is not signed in or not a current member of that organization.
 */
export async function openConversation(ctx: QueryCtx | MutationCtx, conversationId: Id<"dmConversations">) {
  const conversation: Doc<"dmConversations"> | null = await ctx.db.get(conversationId);
  if (!conversation) {
    await requireAuth(ctx);
    return "Conversation not found.";
  }
  const { user, role } = await requireTenantAuth(ctx, conversation.orgId);
  if (!conversation.memberIds.includes(user._id)) return "Not a member of this conversation.";
  return { conversation, user, role };
}

/** Whether this person has a membership in the organization that is not being offboarded. */
export async function isCurrentMember(ctx: QueryCtx, orgId: Id<"organizations">, userId: Id<"users">) {
  const membership = await ctx.db
    .query("memberships")
    .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId))
    .unique();
  return !!membership && !membership.offboardingStatus;
}
