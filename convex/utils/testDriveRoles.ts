import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export function assertActiveRole(role: Doc<"roles">, orgId: Id<"organizations">) {
  if (role.orgId !== orgId || role.isDeleted) throw new ConvexError("This action is not allowed.");
}

export function eligibleDriveStaff(member: Doc<"memberships">, user: Doc<"users"> | null, role: Doc<"roles"> | null) {
  return !member.offboardingStatus && !member.impersonationGrantId && !!user && !user.disabled &&
    !!role && role.orgId === member.orgId && !role.isDeleted;
}

export async function canAssignDrive(ctx: QueryCtx, member: Doc<"memberships"> | null) {
  if (!member) return false;
  const [user, role] = await Promise.all([ctx.db.get(member.userId), ctx.db.get(member.roleId)]);
  return eligibleDriveStaff(member, user, role);
}

export const TEST_DRIVE_MIGRATION = "test-drive-permission-2026-12-27";

export function isDriveTemplateName(name: unknown): boolean {
  return name === "MANAGER" || name === "SALES" || name === "RECEPTION";
}

export function markDriveRoleReviewed(markers: readonly string[] = []): string[] {
  return [...new Set([...markers, TEST_DRIVE_MIGRATION])];
}

// Exact sets from c4afeacd9. Future template changes cannot broaden this migration.
const prior = new Map<string, readonly string[]>([
  ["MANAGER", [
    "view:org", "view:users", "manage:users",
    "view:vehicles", "create:vehicles", "edit:vehicles",
    "delete:vehicles", "view:vehicle_info", "view:vehicle_leads",
    "view:vehicle_expenses", "view:vehicle_tasks", "view:vehicle_test_drives",
    "view:vehicle_work_orders", "view:vehicle_valuations", "edit:vehicle_valuations",
    "view:customers", "create:customers", "edit:customers",
    "delete:customers", "view:leads", "create:leads",
    "edit:leads", "delete:leads", "view:sales",
    "create:sales", "edit:sales", "view:expenses",
    "create:expenses", "edit:expenses", "delete:expenses",
    "view:tasks", "create:tasks", "edit:tasks",
    "delete:tasks", "view:reports", "view:settings",
    "website.view", "website.manage", "website.publish",
    "website.domain.manage", "website.leads.manage", "website.analytics.view",
    "view:cost_price", "view:commissions", "manage:commissions",
    "view:payroll", "manage:payroll", "approve:requests",
    "view:finance_applications", "create:finance_application", "review:finance_application",
    "approve:finance_application", "manage:supplier_settlement", "cancel:closed_deal",
    "confirm:finance_disbursement", "verify:finance_documents", "register:vehicle_handover",
    "register:expected_payment", "marketplace:settings", "marketplace:respond",
    "marketplace:analytics", "view:ads_performance",
  ]],
  ["SALES", [
    "view:org", "view:users", "view:vehicles",
    "view:vehicle_info", "view:vehicle_leads", "view:vehicle_test_drives",
    "view:vehicle_valuations", "edit:vehicle_valuations", "create:vehicles:request",
    "edit:vehicles:request", "view:customers", "create:customers",
    "edit:customers", "view:leads", "create:leads",
    "edit:leads", "view:sales", "create:sales:request",
    "view:tasks", "create:tasks", "edit:tasks",
    "view:settings", "view:commissions", "view:finance_applications",
    "create:finance_application", "register:vehicle_handover", "register:expected_payment",
    "marketplace:respond",
  ]],
  ["RECEPTION", [
    "view:org", "view:users", "view:vehicles",
    "view:vehicle_info", "view:vehicle_test_drives", "view:customers",
    "create:customers", "edit:customers", "view:leads",
    "create:leads", "edit:leads",
  ]],
]);

export function eligibleForDriveGrant(role: Doc<"roles">) {
  if (role.isDeleted || role.isSystemOwnerRole !== false ||
      role.appliedRoleMigrations?.includes(TEST_DRIVE_MIGRATION)) return false;
  const expected = prior.get(role.name);
  if (!expected || role.permissions.length !== expected.length) return false;
  const held = new Set(role.permissions);
  return held.size === expected.length && expected.every(key => held.has(key));
}
