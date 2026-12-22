/**
 * SCRUM-974 - what a screen reviewed about a cheque, as the server's reviewed-state arguments. Capture it when the
 * dialog opens. Nothing is sent for what the screen was not shown, so the server's own refusal speaks.
 */
import { chequeFace, type LiveChequeView } from "@/convex/utils/fcCheque";
import type { Doc } from "@/convex/_generated/dataModel";
import { isConvexError } from "@/lib/errors";

export type { LiveChequeView };

function reviewedOne(live: Extract<LiveChequeView, { kind: "ONE" }>) {
  return { expectedStatus: live.status, ...(live.face === "NOT_SHOWN" ? {} : { expectedFace: live.face }) };
}

/** For a deal command that names no cheque: which one was seen, or that there was none. */
export function reviewedLiveCheque(live: LiveChequeView | undefined) {
  if (live?.kind === "NONE") return { expectedChequeId: null };
  if (live?.kind !== "ONE") return {};
  return { expectedChequeId: live.id, ...reviewedOne(live) };
}

/** For a command that names its cheque: only what was shown about that same cheque. */
export function reviewedNamedCheque(live: LiveChequeView | undefined, chequeId: string) {
  return live?.kind === "ONE" && live.id === chequeId ? reviewedOne(live) : {};
}

/** For a list row, which the viewer reads with its amount. */
export function reviewedChequeRow(cheque: Pick<Doc<"postDatedCheques">, "status" | "amountMinor" | "currency">) {
  return { expectedStatus: cheque.status, expectedFace: chequeFace(cheque) };
}

export function isChangedSinceReview(error: unknown): boolean {
  if (!isConvexError(error)) return false;
  return (error.data as { code?: unknown } | null)?.code === "CHEQUE_CHANGED_SINCE_REVIEW";
}