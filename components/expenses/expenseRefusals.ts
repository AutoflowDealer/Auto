import { getErrorMessage, getLocalizedErrorMessage } from "@/lib/errors";
import type { expensesPageEn } from "@/lib/i18n/domains/expensesPage";

/** The server's answer to deleting an expense that is written in the books or waits to be: it can only be undone. */
export const IN_THE_BOOKS = "Posted expenses cannot be deleted. Use a reversal workflow instead.";
/** And the other way round: nothing went to the books, so there is nothing to undo. */
export const NOT_IN_THE_BOOKS = "This expense hasn't been posted to accounting — delete it directly instead.";

/**
 * What the server refuses about an expense with a sentence of its own, and the words for it here. A sentence that is
 * not in this list is shown as it was before. SCRUM-1207: once the server gives codes, `getCodedErrorMessage` finds
 * their words and this list goes.
 */
export const EXPENSE_REFUSALS = [
  ["Expense not found.", "SpendRefusedGone"],
  [NOT_IN_THE_BOOKS, "SpendRefusedNotInBooks"],
  ["A reason is required to reverse a posted expense.", "SpendNeedReason"],
  ["VAT amount cannot exceed the expense amount.", "SpendNeedTaxLess"],
  ["Vehicle not found in this organization.", "SpendRefusedCar"],
  ["A prepaid expense must specify a whole number of amortization months between 1 and 600.", "SpendNeedMonths"],
  [
    "The amortization start date cannot be earlier than the month the expense was paid — recognition can't begin before the prepaid asset was booked.",
    "SpendNeedLaterStart",
  ],
  ["Posted expenses are locked. Use a correction or reversal workflow before changing accounting fields.", "SpendRefusedLocked"],
  [
    "This organization uses the Payroll module — record salaries through a payroll run, not as an expense, to avoid double-counting the salary expense.",
    "SpendRefusedSalary",
  ],
  ["Who bears a paid expense cannot be changed once it is paid.", "SpendRefusedBearer"],
  ["The payee of a paid expense cannot be changed.", "SpendRefusedPayee"],
  ["Choose a bank account when marking the expense paid.", "SpendRefusedBank"],
  ["Select the physical bank account used to pay this expense.", "SpendRefusedBank"],
  ["A cash or pending expense cannot name a bank account.", "SpendRefusedFromBank"],
  ["Confirm the service provider before changing this expense.", "SpendRefusedProvider"],
  ["Select the service provider for this expense.", "SpendRefusedProvider"],
  ["Supplier identity is unresolved for this expense.", "SpendRefusedSupplier"],
  ["Supplier identity no longer matches this expense.", "SpendRefusedSupplier"],
  ["The selected payer is not a member of this organization.", "SpendRefusedPayer"],
  ["Expense could not be created.", "SpendRefusedNothing"],
  ["A supplier-borne cost must be recorded against a vehicle in this organization.", "SpendRefusedNeedsCar"],
  ["Only a sourced (consigned) vehicle's cost can be borne by the supplier.", "SpendRefusedNeedsCar"],
  ["A prepaid expense cannot be borne by the supplier.", "SpendRefusedSupplierMonths"],
  ["A supplier-borne cost cannot carry VAT.", "SpendRefusedSupplierTax"],
  ["The amount is finer than the currency allows, so it cannot be recovered exactly.", "SpendNeedFewerDigits"],
] as const satisfies readonly (readonly [refusal: string, key: keyof typeof expensesPageEn])[];

/** It ends with the seconds to wait, so it cannot be in the list. */
const TOO_MANY = /^Rate limit exceeded\. /;

/** A refusal in plain words, in the language of the page. */
export function expenseRefusal(error: unknown, t: (key: string) => string): string {
  const said = getErrorMessage(error);
  if (TOO_MANY.test(said)) return t("SpendRefusedBusy");
  const key = EXPENSE_REFUSALS.find(([refusal]) => refusal === said)?.[1];
  return key ? t(key) : getLocalizedErrorMessage(error, t);
}
