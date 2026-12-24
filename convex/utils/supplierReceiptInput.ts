import { ConvexError } from "convex/values";
import { Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";
import { fromMinorUnits, toMinorUnits } from "./money";
import { requireOwnedRow } from "./tenancy";

/** What a caller states about a supplier receipt, checked before anything is written. */
export async function requireSupplierReceiptInput(
  ctx: MutationCtx,
  input: {
    orgId: Id<"organizations">;
    amount: number;
    currency: string;
    receivedAt?: number;
    receiptAccountId?: Id<"chartOfAccounts">;
  }
): Promise<void> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    throw new ConvexError("A receipt must be greater than zero.");
  }
  // The amount must be representable in the claim's currency. JOD carries
  // three decimals, so a half-fils receipt cannot be posted: the subledger
  // would store it verbatim while the journal rounded, and two receipts of
  // 0.0005 would mark a 0.001 claim PAID while crediting two fils against
  // a one-fils receivable. Checked here rather than in the dialog, because
  // this mutation is now reachable from a browser.
  if (fromMinorUnits(toMinorUnits(input.amount, input.currency), input.currency) !== input.amount) {
    throw new ConvexError(
      `A receipt in ${input.currency} cannot be finer than the currency allows. Round ${input.amount} to the nearest representable amount.`
    );
  }
  // `receivedAt` reaches `settledAt` and the accounting event. A skewed
  // clock, a modified client or a direct call could otherwise mark a large
  // claim paid against a journal dated in the future — or NaN, which every
  // comparison guard silently passes.
  if (input.receivedAt !== undefined) {
    if (!Number.isSafeInteger(input.receivedAt) || input.receivedAt <= 0) {
      throw new ConvexError("The receipt date is not a valid instant.");
    }
    if (input.receivedAt > Date.now()) {
      throw new ConvexError("A receipt cannot be dated in the future.");
    }
  }
  if (input.receiptAccountId) {
    await requireOwnedRow(ctx, input.orgId, "chartOfAccounts", input.receiptAccountId, "Receipt account not found.");
  }
}
