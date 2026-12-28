import { getErrorMessage, getLocalizedErrorMessage } from "@/lib/errors";

/**
 * The refusals of a receipt that the server decides on after it looked for the same receipt sent before
 * (`runWithIdempotency` in convex/supplierCostRecoveries.ts). Any of them means that one was not recorded.
 */
const RECEIPT_REFUSALS: Readonly<Record<string, string>> = {
  "Choose the physical bank account that received this supplier recovery. Nothing has been recorded.": "OrdNo_backBank",
  "This cost was reversed, so there is nothing to recover.": "OrdNo_back",
  "This cost has not been posted to the ledger yet. Receipts can be recorded once it has.": "OrdNo_notInBooks",
  "A receipt cannot be dated before the cost it recovers was posted.": "OrdNo_early",
  "That is more than the supplier still owes on this cost.": "OrdNo_tooMuch",
  "This recovery has reached its receipt limit.": "OrdNo_limit",
  // convex/accounting/supplierCostRecoveryPosting.ts, also for a day in a closed month.
  "The recovery receipt could not be posted to the ledger, so it was not recorded.": "OrdNo_backPosting",
};

/**
 * The sentences the server refuses with and gives no code, whole, and what the page says instead in the
 * reader's language. A test holds each one to the server's source. A refusal with a code is said by its code.
 */
export const KNOWN_REFUSALS: Readonly<Record<string, string>> = {
  // convex/sourcingPayables.ts
  "This payable has already been marked as paid.": "OrdNo_paid",
  "This payable has already been paid in full.": "OrdNo_paid",
  "This payable was cancelled with its sale.": "OrdNo_cancelled",
  "This payable is under dispute. Resolve the dispute before paying against it.": "OrdNo_disputed",
  "Choose the bank account this supplier payment leaves.": "OrdNo_bank",
  "VAT amount cannot be negative.": "InvalidVatAmount",
  "VAT amount cannot exceed the amount still outstanding on this payable.": "OrdNo_vatHigh",
  ...RECEIPT_REFUSALS,
};

export function refusalText(error: unknown, t: (key: string) => string): string {
  const said = getErrorMessage(error);
  return Object.hasOwn(KNOWN_REFUSALS, said) ? t(KNOWN_REFUSALS[said]) : getLocalizedErrorMessage(error, t);
}

/** This refusal also settles a receipt that was sent before and not answered: the server does not have it. */
export const saysNotRecorded = (error: unknown) => Object.hasOwn(RECEIPT_REFUSALS, getErrorMessage(error));
