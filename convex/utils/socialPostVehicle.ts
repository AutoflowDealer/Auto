import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** The vehicle of the organization's own published post, for a comment or message that names one. */
export async function vehicleIdForPost(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  externalPostId: string | undefined
): Promise<Id<"vehicles"> | undefined> {
  if (!externalPostId) return undefined;
  const post = await ctx.db
    .query("socialPosts")
    .withIndex("by_external_post_id", (q) => q.eq("externalPostId", externalPostId))
    .filter((q) => q.eq(q.field("orgId"), orgId))
    .first();
  return post?.vehicleId;
}
