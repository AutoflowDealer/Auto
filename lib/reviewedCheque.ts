/**
 * SCRUM-974 - what a screen reviewed about a cheque, as the server's reviewed-state arguments. Capture it when the
 * dialog opens. Nothing is sent for what the screen was not shown, so the server's own refusal speaks.
 */
import { chequeFace, type LiveChequeView, type ReviewableCheque } from "@/convex/utils/fcCheque";
import type { Doc } from "@/convex/_generated/dataModel";
import { isConvexError } from "@/lib/errors";
import {
  formatExactMinorAmount,
  formatMoneyDisplay,
  moneyDisplayLabel,
  moneyDisplayScale,
  type MoneyLocale,
} from "@/lib/moneyDisplay";

export type { LiveChequeView, ReviewableCheque };

function reviewedOne(cheque: ReviewableCheque) {
  return { expectedStatus: cheque.status, ...(cheque.face === "NOT_SHOWN" ? {} : { expectedFace: cheque.face }) };
}

/** For a deal command that names no cheque: which one was seen, or that there was none. */
export function reviewedLiveCheque(live: LiveChequeView | undefined) {
  if (live?.kind === "NONE") return { expectedChequeId: null };
  if (live?.kind !== "ONE") return {};
  return { expectedChequeId: live.id, ...reviewedOne(live) };
}

/**
 * The cheque an attestation names, as the screen has it: the target the server serves for it, or, from a backend that
 * serves none, the live cheque when it is that one.
 */
export function namedCheque(
  chequeId: string,
  target: ReviewableCheque | null | undefined,
  live: LiveChequeView | undefined,
): ReviewableCheque | undefined {
  if (target?.id === chequeId) return target;
  return live?.kind === "ONE" && live.id === chequeId ? live : undefined;
}

/** For a command that names its cheque: only what was shown about that same cheque. */
export function reviewedNamedCheque(cheque: ReviewableCheque | undefined) {
  return cheque ? reviewedOne(cheque) : {};
}

type Face = ReturnType<typeof chequeFace>;
type StoredCheque = Pick<Doc<"postDatedCheques">, "status" | "amountMinor" | "currency">;

/** For a list row that carries its face, which the viewer reads with its amount. */
export function reviewedFaceRow(row: { status: Doc<"postDatedCheques">["status"]; face: Face }) {
  return { expectedStatus: row.status, expectedFace: row.face };
}

/** For a list row that carries the stored cheque. */
export function reviewedChequeRow(cheque: StoredCheque) {
  return reviewedFaceRow({ status: cheque.status, face: chequeFace(cheque) });
}

/**
 * The face as a person reads it, so that what is shown is what is sent. `null` when none is recorded, or when the
 * record names no currency to read it in; the caller then shows what it showed before.
 */
export function formatChequeFace(face: Face, locale: MoneyLocale): string | null {
  if (!face?.currency) return null;
  // From the integer itself: dividing into major units first can lose the last minor unit of a large face.
  const figure = formatExactMinorAmount(face.amountMinor, face.currency);
  if (figure !== "—") return `${figure}\u00A0${moneyDisplayLabel(face.currency, locale)}`;
  // A currency outside the application's table (or a stored value that is no safe integer) still shows a figure.
  return formatMoneyDisplay(face.amountMinor / 10 ** moneyDisplayScale(face.currency), face.currency, locale);
}

/** `formatChequeFace` for a list row that carries the stored cheque. */
export function formatStoredChequeFace(cheque: StoredCheque, locale: MoneyLocale): string | null {
  return formatChequeFace(chequeFace(cheque), locale);
}

export function isChangedSinceReview(error: unknown): boolean {
  if (!isConvexError(error)) return false;
  return (error.data as { code?: unknown } | null)?.code === "CHEQUE_CHANGED_SINCE_REVIEW";
}
