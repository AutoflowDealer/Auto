import type { Doc } from "../_generated/dataModel";
import {
  ALL_PERMISSIONS, DEFAULT_ROLE_TEMPLATES, isSystemOwnerRole, isUnqualifiedOwnerNamed, needsOwnerFlagStamp,
} from "./permissions";

export function currentMembership(membership: Doc<"memberships">, role: Doc<"roles">) {
  // Qualified owners get newly added permissions even when their stored set is stale.
  const qualifiedOwner = isSystemOwnerRole(role);
  const permissions: string[] = qualifiedOwner
    ? [...ALL_PERMISSIONS]
    : role.permissions;
  return {
    _id: membership._id,
    userId: membership.userId,
    roleId: role._id,
    roleName: role.name,
    permissions,
    isSystemOwnerRole: qualifiedOwner,
  };
}

/** Resolve the owner's explicit template sync using the role before any updates. */
export function templateChange(role: Doc<"roles">) {
  if (role.isDeleted) return null;
  const template = DEFAULT_ROLE_TEMPLATES.find(t => t.name === role.name);
  if (!template) return null;
  // S413B-4: see isUnqualifiedOwnerNamed
  if (isUnqualifiedOwnerNamed(role)) return null;
  const synced: string[] = [...template.permissions];
  const before = new Set(role.permissions);
  const after = new Set(synced);
  const added = synced.filter((p) => !before.has(p));
  const removed = role.permissions.filter((p) => !after.has(p));
  // SCRUM-413 S413B-1: overwriting the permissions would de-own an unflagged owner; see needsOwnerFlagStamp.
  const stampOwnerFlag = needsOwnerFlagStamp(role);
  if (added.length === 0 && removed.length === 0 && !stampOwnerFlag) return null;
  return { added, removed, stampOwnerFlag, synced };
}
