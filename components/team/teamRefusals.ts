import { isConvexError } from "@/lib/errors";

/**
 * What the server says, by a part of its English sentence, and what the page says instead.
 * `createAccount` sends its reasons on inside another message, so the start of a text proves nothing.
 */
const REFUSALS = [
  ["user limit on your current plan", "CrewRefFull"],
  ["already a member of this organization", "CrewRefMember"],
  ["invitation is already pending", "CrewRefPending"],
  ["Family name is required", "CrewRefFamily"],
  ["Cannot demote the last owner", "CrewRefLastOwner"],
  ["Cannot remove the last owner", "CrewRefLastOwner"],
  ["cannot change your own OWNER role", "CrewWhyOwnOwner"],
  ["cannot change your own role", "CrewWhyOwnRole"],
  ["cannot grant permissions you do not hold", "CrewRefGrant"],
  ["Impersonation sessions cannot", "CrewRefSupport"],
  ["already an owner", "CrewRefAlreadyOwner"],
  ["outstanding opening commission", "CrewRefDebt"],
  ["Opening commission obligations", "CrewRefDebtReview"],
  ["removal is already in progress", "CrewRefLeaving"],
  ["specified role does not belong", "CrewRefRoleNew"],
  ["replacement role", "CrewRefRoleNew"],
  ["role not found or corrupted", "CrewRefRoleOld"],
  ["embership not found in this organization", "CrewRefGone"],
  ["Commission rate must be between", "CrewRateBad"],
] as const;

/** Codes of a refusal that is about the person asking (convex/utils/errors.ts). */
const NOT_ALLOWED = new Set(["FORBIDDEN", "UNAUTHORIZED"]);

/** The key of our sentence for an error. The server's own text is never shown: some of it comes from another service. */
export function refusalKey(error: unknown) {
  const data: unknown = isConvexError(error) ? error.data : undefined;
  if (typeof data === "object" && data !== null && "code" in data)
    return typeof data.code === "string" && NOT_ALLOWED.has(data.code) ? "CrewRefAllowed" : "CrewRefNo";
  // Without the server's own answer it may have been saved, and only the answer lost.
  if (typeof data !== "string") return "CrewRefUnsure";
  return REFUSALS.find(([part]) => data.includes(part))?.[1] ?? "CrewRefNo";
}
