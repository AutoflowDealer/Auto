import { isNonPrepaidExpenseCategory } from "@autoflow/shared";
import type { Doc } from "@/convex/_generated/dataModel";
import { parseMajorToMinor } from "@/lib/financeFeeTemplateForm";
import type { expensesPageEn } from "@/lib/i18n/domains/expensesPage";
import { moneyDisplayScale } from "@/lib/moneyDisplay";
import { expenseSchema, type ExpenseFormValues, type ExpenseProposalValues } from "./expense.schema";
import { newExpenseFormValues } from "./newExpenseFormValues";

export const WAYS = ["CASH", "BANK_TRANSFER", "CHEQUE", "CARD"] as const;
/** Where it was paid from, or that it is not paid yet: one question instead of a state and a method. */
export type Source = (typeof WAYS)[number] | "UNPAID";
/** What a window holds while someone types. Amounts and counts stay as they were typed. */
export type ExpenseDraft = Readonly<
  Pick<
    ExpenseFormValues,
    "title" | "date" | "vendor" | "vendorSupplierId" | "payerId" | "bankAccountId" | "notes" | "vehicleId" | "costBearer"
  > & {
    amount: string;
    tax: string;
    category: string;
    /** Null while nobody said where a payment comes from. */
    source: Source | null;
    several: boolean;
    months: string;
    startDate: string;
  }
>;
type Word = keyof typeof expensesPageEn;
export type ExpenseMistakes = Partial<
  Record<"title" | "amount" | "tax" | "date" | "category" | "source" | "bank" | "months" | "startDate" | "notes", Word>
>;
/** What sits under "More details": a mistake there has to open it. */
export const MORE_FIELDS = ["tax", "months", "startDate"] as const satisfies readonly (keyof ExpenseMistakes)[];

/** The day an expense is kept under: midnight UTC of it. */
export const isoDay = (at: number) => new Date(at).toISOString().split("T")[0];
export const wasPaid = (expense: Pick<Doc<"expenses">, "status">) => (expense.status ?? "PAID") === "PAID";

/** The server writes a car as "2024 Toyota Camry - <chassis number>". People know it by the first part. */
export function carName(summary: string): string {
  const end = summary.lastIndexOf(" - ");
  return end > 0 ? summary.slice(0, end) : summary;
}

function valuesOf(expense: Doc<"expenses">): Omit<ExpenseFormValues, "category"> & { category: string } {
  return {
    title: expense.title,
    amount: expense.amount,
    taxAmount: expense.taxAmount || 0,
    date: isoDay(expense.date),
    category: expense.category,
    vehicleId: expense.vehicleId || "none",
    status: expense.status || "PAID",
    vendor: expense.vendor || "",
    vendorSupplierId: expense.vendorSupplierId ?? "",
    payerId: expense.payerId || "none",
    paymentMethod: expense.paymentMethod || "CASH",
    bankAccountId: expense.bankAccountId ?? "",
    notes: expense.notes || "",
    isPrepaid: expense.isPrepaid ?? false,
    amortizationMonths: expense.amortizationMonths ?? undefined,
    amortizationStartDate: expense.amortizationStartDate ? isoDay(expense.amortizationStartDate) : "",
    costBearer: expense.costBearer ?? "SHOWROOM",
  };
}

const typed = (stored: number | undefined) => (stored === undefined ? "" : String(stored));

/** What a window opens with: the expense, or a new one, over which the assistant's proposal is laid. */
export function openingDraft(
  expense: Doc<"expenses"> | null | undefined,
  proposal: ExpenseProposalValues | null | undefined,
  paying: boolean,
): ExpenseDraft {
  const from = expense ? valuesOf(expense) : newExpenseFormValues(proposal);
  // An empty box invites an amount; a zero has to be removed first.
  const amount = from.amount === 0 && !expense ? "" : typed(from.amount);
  const source = from.status === "PAID" ? from.paymentMethod : "UNPAID";
  return {
    title: from.title,
    amount,
    tax: typed(from.taxAmount),
    date: from.date,
    category: from.category,
    vehicleId: from.vehicleId,
    // Where the money comes from is not chosen for anyone who pays.
    source: paying ? null : source,
    vendor: from.vendor,
    vendorSupplierId: from.vendorSupplierId,
    payerId: from.payerId,
    bankAccountId: from.bankAccountId,
    notes: from.notes,
    several: from.isPrepaid ?? false,
    months: typed(from.amortizationMonths),
    startDate: from.amortizationStartDate ?? "",
    costBearer: from.costBearer,
  };
}

/** Thousands set apart, as the app itself writes 1,250.500. Any other comma is no number. */
const GROUPED = /^[1-9١-٩۱-۹][\d٠-٩۰-۹]{0,2}(?:[,٬][\d٠-٩۰-۹]{3})+(?:[.٫][\d٠-٩۰-۹]*)?$/;
/** One comma before three digits, and no decimal mark. With three decimals, 12,345 can be 12.345 as well as 12345. */
const EITHER_WAY = /^[\d٠-٩۰-۹]{1,3}[,٬][\d٠-٩۰-۹]{3}$/;

type NumberProblem = "EMPTY" | "WRONG" | "TOO_PRECISE" | "UNCLEAR";
/** The number in `text`, at `scale` decimals. Text nobody changed gives back the stored number as it is. */
function readNumber(text: string, scale: number, stored?: number, commaIsClear = true): { value: number } | { problem: NumberProblem } {
  if (stored !== undefined && text === String(stored)) return { value: stored };
  const plain = text.trim();
  // Neither reading is guessed at: the other one would be a thousand times off.
  if (!commaIsClear && EITHER_WAY.test(plain)) return { problem: "UNCLEAR" };
  const read = parseMajorToMinor(GROUPED.test(plain) ? plain.replace(/[,٬]/g, "") : plain, scale);
  if (read.ok) return { value: read.minor / 10 ** scale };
  return { problem: read.problem === "EMPTY" || read.problem === "TOO_PRECISE" ? read.problem : "WRONG" };
}

/** The dealership's currency, or null when this person cannot read it. */
type Currency = string | null;
/** The most decimals that any supported currency has. */
const MOST_SCALE = 3;
/** How many decimals the dealership's currency can have: the most of any, while it is not known which one it is. */
const scaleOf = (currency: Currency) => (currency === null ? MOST_SCALE : moneyDisplayScale(currency));
/**
 * How many decimals a typed amount may have. Two when the currency cannot be read: the server would round a third one
 * away in a currency of two. The old form took no more than two in any currency.
 */
const typedScale = (currency: Currency) => (currency === null ? 2 : moneyDisplayScale(currency));
const readMoney = (text: string, currency: Currency, stored?: number) =>
  readNumber(text, typedScale(currency), stored, scaleOf(currency) < MOST_SCALE);

/** The amount as typed so far, or null while it is not one: for the line that says what will happen. */
export function amountSoFar(draft: ExpenseDraft, currency: Currency, stored?: number): number | null {
  const read = readMoney(draft.amount, currency, stored);
  return "value" in read && read.value > 0 ? read.value : null;
}

/**
 * How many decimals an amount is shown with: those of its currency, or as many as it was stored with when they are more.
 * The server keeps any number of them, so 1.234 USD must not be shown as 1.23. Without a currency, as stored.
 */
export function amountScale(amount: number, currency: Currency): number {
  const [digits, exponent = "0"] = String(amount).split("e");
  const stored = (digits.split(".")[1]?.length ?? 0) - Number(exponent);
  return Math.min(Math.max(currency === null ? 0 : moneyDisplayScale(currency), stored), MOST_DECIMALS);
}
/** The most that every browser's `Intl.NumberFormat` takes. */
const MOST_DECIMALS = 20;

/** Whether a stored amount has more decimals than its currency. The books would round it, so it cannot be paid as it is. */
export const isTooFine = (amount: number, currency: Currency) => amountScale(amount, currency) > scaleOf(currency);

/** An amount with every decimal, 1,250.000, so that what was typed can be compared with what was read. */
export function amountInFull(amount: number, currency: Currency): string {
  const scale = amountScale(amount, currency);
  return amount.toLocaleString("en-US", { numberingSystem: "latn", minimumFractionDigits: scale, maximumFractionDigits: scale });
}

/** What is said the same way about every amount. Anything else is said by the field itself. */
const numberWords = (currency: Currency): Partial<Record<NumberProblem, Word>> => ({
  TOO_PRECISE: currency === null ? "SpendTwoDecimals" : "SpendNeedFewerDigits",
  UNCLEAR: "SpendNeedClear",
});
const MAX_TITLE = 100;
const MAX_NOTES = 1000;
const MAX_MONTHS = 600;

/** What the form says, in the shape both commands are made from, or what is still wrong beside which field. */
export function readDraft(
  draft: ExpenseDraft,
  { currency, stored, supplierBears }: Readonly<{
    currency: Currency;
    stored: Doc<"expenses"> | null | undefined;
    supplierBears: boolean;
  }>,
): { values: ExpenseFormValues } | { mistakes: ExpenseMistakes } {
  const mistakes: ExpenseMistakes = {};
  const saidOf = numberWords(currency);
  if (!draft.title.trim()) mistakes.title = "SpendNeedWhat";
  else if (draft.title.length > MAX_TITLE) mistakes.title = "SpendNeedShorter";

  const amount = readMoney(draft.amount, currency, stored?.amount);
  if ("problem" in amount) mistakes.amount = saidOf[amount.problem] ?? "SpendNeedAmount";
  else if (amount.value <= 0) mistakes.amount = "SpendNeedAmount";

  // What the supplier bears carries no tax and is not spread over months.
  const tax = supplierBears || !draft.tax.trim() ? { value: 0 } : readMoney(draft.tax, currency, stored?.taxAmount);
  if ("problem" in tax) mistakes.tax = saidOf[tax.problem] ?? "SpendNeedTax";
  else if ("value" in amount && tax.value > amount.value) mistakes.tax = "SpendNeedTaxLess";

  // Only a stored number can be this fine: one that is typed is read at the scale of the currency. The payment is booked
  // rounded (convex/utils/expenses/paidExpensePosting.ts), so it would be another amount than the one shown here.
  const becomesPaid = Boolean(stored) && !wasPaid(stored ?? {}) && draft.source !== "UNPAID";
  if (becomesPaid && "value" in amount && isTooFine(amount.value, currency)) mistakes.amount ??= "SpendNeedCorrect";
  if (becomesPaid && "value" in tax && isTooFine(tax.value, currency)) mistakes.tax ??= "SpendNeedCorrect";

  if (!draft.date || Number.isNaN(Date.parse(draft.date))) mistakes.date = "SpendNeedDay";
  if (!isNonPrepaidExpenseCategory(draft.category)) mistakes.category = "SpendNeedKind";
  if (draft.source === null) mistakes.source = "SpendNeedFrom";
  // The server refuses every one of these: an expense that is not paid cannot name a bank (expenseUpdatePlan.ts).
  if (stored?.bankAccountId && wasPaid(stored) && draft.source === "UNPAID") mistakes.source = "SpendRefusedFromBank";
  if ((draft.notes ?? "").length > MAX_NOTES) mistakes.notes = "SpendNeedShorterNote";

  const several = draft.several && !supplierBears;
  const months = several ? readNumber(draft.months, 0) : undefined;
  if (months && !("value" in months && months.value >= 1 && months.value <= MAX_MONTHS)) mistakes.months = "SpendNeedMonths";
  if (several && draft.startDate && draft.date && draft.startDate.slice(0, 7) < draft.date.slice(0, 7))
    mistakes.startDate = "SpendNeedLaterStart";
  if (Object.keys(mistakes).length > 0) return { mistakes };

  const read = expenseSchema.safeParse({
    title: draft.title,
    amount: "value" in amount ? amount.value : undefined,
    taxAmount: "value" in tax ? tax.value : undefined,
    date: draft.date,
    category: draft.category,
    vehicleId: draft.vehicleId,
    status: draft.source === "UNPAID" ? "PENDING" : "PAID",
    vendor: draft.vendor,
    vendorSupplierId: draft.vendorSupplierId,
    payerId: draft.payerId,
    // An expense that is not paid is sent without a method; the form still needs one of the four.
    paymentMethod: draft.source === "UNPAID" ? (stored?.paymentMethod ?? "CASH") : draft.source,
    bankAccountId: draft.bankAccountId,
    notes: draft.notes,
    isPrepaid: several,
    amortizationMonths: months && "value" in months ? months.value : undefined,
    amortizationStartDate: draft.startDate,
    costBearer: supplierBears ? "SUPPLIER" : "SHOWROOM",
  });
  // The checks above cover the schema; this only keeps a future rule in it from being sent past.
  return read.success ? { values: read.data } : { mistakes: { title: "SpendNeedWhat" } };
}
