import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { isSuperAdminUser, type TenantAuthContext } from "./tenancy";

export function isEligibleImpersonationTarget(
  membership: Doc<"memberships">,
  user: Doc<"users"> | null,
  role: Doc<"roles"> | null,
): boolean {
  return user !== null && user._id === membership.userId && !user.disabled &&
    role !== null && role._id === membership.roleId && role.orgId === membership.orgId && !role.isDeleted &&
    !membership.offboardingStatus && !membership.impersonationGrantId;
}

/** Recheck role and grant eligibility after standard tenant authorization. */
export async function hasCurrentTenantRole(
  ctx: QueryCtx | MutationCtx,
  { user, membership, role }: TenantAuthContext,
): Promise<boolean> {
  if (role.orgId !== membership.orgId || role.isDeleted) return false;
  if (!membership.impersonationGrantId) return true;
  if (!isSuperAdminUser(user)) return false;
  const grant = await ctx.db.get(membership.impersonationGrantId);
  return grant !== null && !grant.revokedAt && grant.expiresAt > Date.now() &&
    await grantStillMatchesTarget(ctx, grant, membership, role);
}

async function grantStillMatchesTarget(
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
