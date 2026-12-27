import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export function isEligibleImpersonationTarget(
  membership: Doc<"memberships">,
  user: Doc<"users"> | null,
  role: Doc<"roles"> | null,
): boolean {
  return user !== null && user._id === membership.userId && !user.disabled &&
    role !== null && role._id === membership.roleId && role.orgId === membership.orgId && !role.isDeleted &&
    !membership.offboardingStatus && !membership.impersonationGrantId;
}

export async function grantStillMatchesTarget(
  ctx: QueryCtx | MutationCtx,
  grant: Doc<"impersonationGrants">,
  membership: Doc<"memberships">,
  currentRole: Doc<"roles">,
): Promise<boolean> {
  if (grant.actorUserId !== membership.userId || grant.orgId !== membership.orgId ||
      grant.membershipId !== membership._id) return false;
  const [target, targetMembership] = await Promise.all([
    ctx.db.get(grant.targetUserId),
    ctx.db.query("memberships").withIndex("by_org_user", (q) =>
      q.eq("orgId", membership.orgId).eq("userId", grant.targetUserId)).unique(),
  ]);
  // The grant copies a specific role. A role change requires a new grant.
  return targetMembership !== null && isEligibleImpersonationTarget(targetMembership, target, currentRole);
}
