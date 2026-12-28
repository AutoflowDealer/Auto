import { getErrorMessage, getLocalizedErrorMessage } from "@/lib/errors";

/**
 * Every refusal of a receipt that the server decides on after it looked for the same receipt sent before
 * (`runWithIdempotency` in convex/supplierCostRecoveries.ts). Any of them means that one was not recorded.
 * `{}` stands for what the server fills in. What it says before that look, or while another try is still
 * running, is not here: it proves nothing about the earlier one.
 */
const RECEIPT_REFUSALS: Readonly<Record<string, string>> = {
  // convex/supplierCostRecoveries.ts
  "Choose the physical bank account that received this supplier recovery. Nothing has been recorded.": "OrdNo_backBank",
  "A cash supplier recovery cannot name a bank account.": "OrdNo_backWritten",
  "A receipt must be a positive whole amount in the currency's smallest unit.": "OrdNo_backWritten",
  "The {} is not a valid date.": "OrdNo_backWritten",
  "The {} cannot be in the future.": "OrdBackWhenBad",
  "This cost was reversed, so there is nothing to recover.": "OrdNo_back",
  "This cost has not been posted to the ledger yet. Receipts can be recorded once it has.": "OrdNo_notInBooks",
  "A receipt cannot be dated before the cost it recovers was posted.": "OrdNo_early",
  "That is more than the supplier still owes on this cost.": "OrdNo_tooMuch",
  "This recovery has reached its receipt limit.": "OrdNo_limit",
  // convex/utils/bankAccountGuards.ts
  "The selected bank account was not found in this organization.": "OrdNo_bankGone",
  "The selected bank account is inactive.": "OrdNo_bankGone",
  "The selected bank account is denominated in {}, but this {} is in {}.": "OrdNo_bankCurrency",
  // convex/accounting/supplierCostRecoveryPosting.ts
  "Set up the chart of accounts before recording a supplier cost recovery.": "OrdNo_accountsSetup",
  "The recovery receipt could not be posted to the ledger, so it was not recorded.": "OrdNo_backPosting",
  // convex/accounting/chartAccountsProvision.ts and chartAccountsRead.ts
  'Required system account "{}" is mapped only to an inactive account. Reactivate or explicitly replace that account before retrying repair.':
    "OrdNo_accountsSetup",
  'Chart of accounts conflict: code {} is already the "{}" system account, but "{}" also needs it. Resolve the conflicting code before this posting can proceed.':
    "OrdNo_accountsSetup",
  'Chart of accounts conflict: code {} exists as {}, but system account "{}" requires {}/{}. Move the custom account to a different code.':
    "OrdNo_accountsSetup",
  'System account "{}" needs an explicit mapping decision: an existing account (code {}) matches its required shape but has never been confirmed as that system account. Go to Accounting > Chart of Accounts > Resolve Conflicts to adopt it or remap it.':
    "OrdNo_accountsSetup",
  'System account "{}" is not mapped for this organization. Initialize the chart of accounts first.': "OrdNo_accountsSetup",
  'System account "{}" is inactive.': "OrdNo_accountsSetup",
  // convex/utils/postingPeriod.ts
  "No accounting period found for date {}. Create and open a period first.": "OrdNo_month",
  "Accounting period {} is {}. Posting into closed or locked periods is not allowed.": "OrdNo_month",
  "Accounting period {} has not been opened yet.": "OrdNo_month",
  // convex/accounting/postingEngine.ts, and what it asks: utils/openingSupplierPosting.ts, money.ts, orgLifecycle.ts
  "A non-bank journal line cannot name a physical bank account.": "OrdNo_backPosting",
  "A bank posting requires its physical bank account. Nothing was posted.": "OrdNo_backPosting",
  "The bank posting's physical account cannot be verified. Nothing was posted.": "OrdNo_backPosting",
  "An opening source cannot override a native account.": "OrdNo_backPosting",
  "The opening posting control cannot be verified.": "OrdNo_backPosting",
  "The posting account cannot be verified.": "OrdNo_backPosting",
  "The opening settlement source cannot be verified. Nothing was posted.": "OrdNo_backPosting",
  'Unsupported or unrecognised currency code "{}". AutoFlow cannot determine financial scale.': "OrdNo_backPosting",
  "This organization has begun irreversible destructive deletion. No new economic, accounting or payment record may be created for it.":
    "OrdNo_backPosting",
};

/**
 * The sentences the server refuses with, and what the page says instead in the reader's language. A test
 * holds each one to the server's source. A refusal that is not here and has a code is said by its code.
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

/** The whole sentence, with some text at each `{}`. */
function isSaidAs(sentence: string, said: string): boolean {
  const fixed = sentence.split("{}").map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  return new RegExp(`^${fixed.join(".+")}$`).test(said);
}

const keyOf = (refusals: Readonly<Record<string, string>>, said: string) =>
  Object.entries(refusals).find(([sentence]) => isSaidAs(sentence, said))?.[1];

export function refusalText(error: unknown, t: (key: string) => string): string {
  const key = keyOf(KNOWN_REFUSALS, getErrorMessage(error));
  return key ? t(key) : getLocalizedErrorMessage(error, t);
}

/** This refusal also settles a receipt that was sent before and not answered: the server does not have it. */
export const saysNotRecorded = (error: unknown) => keyOf(RECEIPT_REFUSALS, getErrorMessage(error)) !== undefined;
