import type { accountingDuesEn } from "@/lib/i18n/domains/accountingDues";

/**
 * What the server refuses in the windows of a debt with a sentence and no code, and the words for it here. The start of
 * a sentence is left out where it names a field. A sentence that is not in this list is shown as it was before.
 * SCRUM-1207: once the server gives these codes, `getCodedErrorMessage` finds their words and this list goes.
 */
export const DEBT_REFUSALS = [
  ["Payment amount cannot exceed the outstanding receivable amount.", "DuesRefusedMore"],
  ["This receivable can no longer accept payments.", "DuesRefusedClosed"],
  ["This receivable has been removed and can no longer accept payments.", "DuesRefusedClosed"],
  ["This receivable is closed and cannot accept a new cheque.", "DuesRefusedClosed"],
  ["This receivable has been removed and cannot accept a new cheque.", "DuesRefusedClosed"],
  [" must be greater than 0.", "DuesRefusedAmount"],
  [" must be a finite timestamp in milliseconds.", "DuesRefusedDate"],
  [" is outside the range of a representable date.", "DuesRefusedDate"],
  ["New due date is required for reschedule requests.", "DuesRefusedDate"],
  ["A collection cannot precede this receivable's posted opening date. Nothing has changed.", "DuesRefusedEarly"],
  ["The opening receivable basis cannot be verified. Ask finance to review it before collection.", "DuesRefusedOpening"],
  ["Changes and refunds for opening-balance debts require a separate finance review. Nothing has changed.", "DuesRefusedOpening"],
  ["This command is already being processed. Please retry shortly.", "DuesRefusedBusy"],
  ["The selected bank account is inactive.", "DuesRefusedBank"],
  ["A cheque with this bank and number already exists.", "DuesRefusedTwice"],
  ["This customer has been removed and cannot have new cheques registered.", "DuesRefusedCustomer"],
  ["Bank and cheque number are required.", "DuesRefusedCheque"],
  ["A pending request of this type already exists.", "DuesRefusedPending"],
  ["Reason is required.", "DuesRefusedReason"],
  ["Receivable title is required.", "DuesRefusedTitle"],
  ["Payment plan title is required.", "DuesRefusedTitle"],
  ["Installment count must be between 1 and 120.", "DuesRefusedCount"],
  ["Idempotency key reused with different request content. Use a new key for a different operation.", "DuesRefusedSentBefore"],
] as const satisfies readonly (readonly [refusal: string, key: keyof typeof accountingDuesEn])[];

/** The key of the words for a refusal, or undefined for one that is not in the list. */
export const debtRefusalKey = (refusal: string) => DEBT_REFUSALS.find(([end]) => refusal.endsWith(end))?.[1];
