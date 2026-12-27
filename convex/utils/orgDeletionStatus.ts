import { v } from "convex/values";
import type { Id, TableNames } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { AppErrorCode, throwAppError } from "./errors";

const ACTIVE_DELETION_STATUSES = ["PENDING_REVIEW", "APPROVED", "RUNNING"] as const;

export async function findActiveDeletionRequest(ctx: MutationCtx, orgId: Id<"organizations">) {
  for (const status of ACTIVE_DELETION_STATUSES) {
    const request = await ctx.db
      .query("organizationDeletionRequests")
      .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", status))
      .first();
    if (request) {
      return request;
    }
  }
  return null;
}

// Keep the provider identifier reachable until the dealer has disconnected it.
export async function requireDisconnectedDomain(ctx: MutationCtx, orgId: Id<"organizations">) {
  const site = await ctx.db.query("websiteSettings").withIndex("by_org", q => q.eq("orgId", orgId)).unique();
  if (site?.ownedDomain) throwAppError(AppErrorCode.VALIDATION_FAILED, "Disconnect the website domain before deleting this organization.");
}

// Moved unchanged from convex/adminOrgs.ts (SCRUM-1171) so the size-capped admin module does not grow.
export type OrgScopedDeletionStep = { kind: "orgRows"; table: TableNames; index: string };
type StorageDeletionStep =
  | { kind: "vehiclesWithStorage" }
  | { kind: "vehicleEditsWithStorage" }
  | { kind: "applicationDocumentsWithStorage" }
  | { kind: "financeAppraisalsWithStorage" }
  | { kind: "financeDealFeesWithStorage" }
  | { kind: "vehicleOwnershipConversionsWithStorage" }
  | { kind: "orgSettingsWithStorage" }
  | { kind: "socialPostsWithStorage" };
type SpecialDeletionStep = StorageDeletionStep | { kind: "dmConversations" } | { kind: "liveChatThreads" } | { kind: "retainTaskAlarmHistory" };
export type DeletionStep = OrgScopedDeletionStep | SpecialDeletionStep;

// Moved unchanged from convex/adminOrgs.ts (SCRUM-1054) so the size-capped admin module does not grow.
export const deletionRequestStatusValidator = v.union(
  v.literal("PENDING_REVIEW"),
  v.literal("REJECTED"),
  v.literal("APPROVED"),
  v.literal("RUNNING"),
  v.literal("COMPLETED"),
  v.literal("FAILED")
);
