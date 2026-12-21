import { v } from "convex/values";
import type { TableNames } from "../_generated/dataModel";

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
