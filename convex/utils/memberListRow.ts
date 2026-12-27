import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { isSystemOwnerRole } from "./permissions";
import { eligibleDriveStaff } from "./testDriveRoles";

export async function memberListRow(ctx: QueryCtx, m: Doc<"memberships">, forTestDrive = false) {
  if (m.offboardingStatus) return null;
  const user = await ctx.db.get(m.userId);
  const role = await ctx.db.get(m.roleId);
  if (forTestDrive && !eligibleDriveStaff(m, user, role)) return null;
  const activeRole = role?.orgId === m.orgId && !role.isDeleted ? role : null;
  return {
    _id: m._id,
    orgId: m.orgId,
    userId: m.userId,
    roleId: m.roleId,
    userName: user?.name ?? user?.email ?? "Unknown",
    userEmail: user?.email ?? "",
    userImage: user?.imageUrl,
    roleName: activeRole?.name ?? "UNKNOWN",
    isSystemOwnerRole: activeRole ? isSystemOwnerRole(activeRole) : false,
    commissionRate: m.commissionRate ?? 0,
    lastSeenAt: m.lastSeenAt,
    offboardingStatus: m.offboardingStatus,
    excludeFromLeadAutoAssignment: m.excludeFromLeadAutoAssignment === true,
  };
}
