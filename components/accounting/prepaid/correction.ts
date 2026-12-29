/** A correction while someone writes it: what it comes to, and what still stops it from being sent. */
import type { FunctionArgs } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { dateInputToUtcMs } from "@/lib/dateInput";
import { interpolate } from "@/lib/i18n/interpolate";
import { minorMoney } from "../page/minorMoney";
import type { Said } from "../page/said";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import type { Schedule } from "./usePrepaidReads";

export type Part = "refund" | "writeOff" | "term";
export const METHODS = ["CASH", "BANK_TRANSFER", "CHEQUE", "CARD"] as const;
export type Method = (typeof METHODS)[number];

export type Draft = Readonly<{
  /** What happened. Nothing is chosen for anyone, and what is not chosen is not sent. */
  parts: readonly Part[];
  refund: string;
  tax: string;
  method: Method | null;
  bank: string;
  reference: string;
  writeOff: string;
  months: string;
  /** Null until someone picks a day other than today. */
  day: string | null;
  reason: string;
  /** Why the server refused the last try. The next one clears it. */
  refusal: string | null;
  /** What went out and has no clear answer. Until it has one, only this very correction can be sent again. */
  sent: Sent | null;
}>;
export const NEW_DRAFT: Draft = {
  parts: [], refund: "", tax: "", method: null, bank: "", reference: "", writeOff: "", months: "", day: null, reason: "",
  refusal: null, sent: null,
};

type Args = FunctionArgs<typeof api.prepaidExpenses.correctSchedule>;
/** One correction exactly as it was sent, its key with it. The currency and the bank's name are only for showing it. */
export type Sent = Readonly<{
  args: Readonly<Omit<Args, "refundMinor" | "writeOffMinor"> & { refundMinor: number; writeOffMinor: number }>;
  currency: string;
  bank: string | undefined;
  /** Whether the owner sent it. The owner's write-off is recorded, anyone else's is a request: another command, with keys of its own. */
  asOwner: boolean;
  /** Its answer may still come. */
  underWay: boolean;
}>;
/** What someone was writing about each cost, and what has no answer. It lives as long as the page is open. */
export type Drafts = Readonly<Record<string, Draft>>;
export type ChangeDraft = (change: (now: Draft) => Draft) => void;

/** Each cost with a correction that was sent and has no clear answer: whether one may still come. */
export type Held = ReadonlyMap<string, "underWay" | "unanswered">;
export const heldIn = (drafts: Drafts): Held => new Map(
  Object.entries(drafts).flatMap(([id, { sent }]) => (sent ? [[id, sent.underWay ? "underWay" : "unanswered"] as const] : [])),
);

/** The same write-off would go out as something else now, so its key would not stop a second one. */
export const roleChanged = ({ args, asOwner }: Sent, isOwner: boolean): boolean => args.writeOffMinor > 0 && asOwner !== isOwner;

const LONGEST_REFERENCE = 100;
const MOST_MONTHS = 600;

function monthsOf(typed: string): number | null {
  const plain = typed.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660));
  const months = /^\d{1,3}$/.test(plain) ? Number(plain) : 0;
  return months >= 1 && months <= MOST_MONTHS ? months : null;
}

/** Whether what the window showed of a cost when it was opened is no longer so. */
export const hasMoved = (shown: Schedule, now: Schedule) =>
  shown.remainingMinor !== now.remainingMinor || shown.termMonths !== now.termMonths || shown.monthsRecognized !== now.monthsRecognized;

/** The figures in minor units. Null where something is written that is not one. A part that is not chosen is zero. */
export function figuresOf(draft: Draft, currency: string) {
  const has = (part: Part) => draft.parts.includes(part);
  return {
    refund: has("refund") ? parseKnownCurrencyMinor(draft.refund, currency) : 0,
    tax: has("refund") && draft.tax.trim() ? parseKnownCurrencyMinor(draft.tax, currency) : 0,
    writeOff: has("writeOff") ? parseKnownCurrencyMinor(draft.writeOff, currency) : 0,
    months: has("term") ? monthsOf(draft.months) : undefined,
  };
}
export const needsBank = ({ parts, method }: Draft) => parts.includes("refund") && (method === "BANK_TRANSFER" || method === "CARD");
/** The day it is booked on matters only when an amount is. */
export const hasDay = ({ parts }: Draft) => parts.includes("refund") || parts.includes("writeOff");

type Errors = Partial<Record<"parts" | "refund" | "tax" | "method" | "bank" | "reference" | "writeOff" | "months" | "day" | "reason", string>>;

/** `row` is the cost as the window shows it. `mostTax` is null while it is not known: the server decides then. */
export function errorsOf(said: Said, draft: Draft, { row, mostTax, today, bankChosen }: Readonly<{
  row: Schedule;
  mostTax: number | null;
  today: string;
  bankChosen: boolean;
}>): Errors {
  const { t } = said;
  const has = (part: Part) => draft.parts.includes(part);
  const figures = figuresOf(draft, row.currency);
  const amount = (minor: number) => ({ amount: minorMoney(said, { minor, currency: row.currency }) });
  const errors: Errors = {};
  if (draft.parts.length === 0) errors.parts = t("AheadFixNeedPart");
  if (has("refund") && !figures.refund) errors.refund = t("AheadFixNeedAmount");
  if (figures.tax === null) errors.tax = t("AheadFixNeedTax");
  if (has("refund") && !draft.method) errors.method = t("AheadFixNeedWhere");
  if (needsBank(draft) && !bankChosen) errors.bank = t("AheadFixNeedBank");
  if (has("refund") && draft.reference.trim().length > LONGEST_REFERENCE) errors.reference = t("AheadFixLongReference");
  if (has("writeOff") && !figures.writeOff) errors.writeOff = t("AheadFixNeedAmount");
  if (figures.months === null) errors.months = t("AheadFixNeedMonths");
  if (hasDay(draft) && draft.day !== null && !(Number.isSafeInteger(dateInputToUtcMs(draft.day)) && draft.day <= today)) errors.day = t("AheadFixNeedDay");
  if (!draft.reason.trim()) errors.reason = t("AheadFixNeedWhy");

  const taken = (figures.refund ?? 0) + (figures.writeOff ?? 0);
  if (row.remainingMinor !== null && taken > row.remainingMinor) {
    errors[has("writeOff") && !errors.writeOff ? "writeOff" : "refund"] ??= interpolate(t("AheadFixTooMuch"), amount(row.remainingMinor));
  }
  if (figures.tax && mostTax !== null && figures.tax > mostTax) errors.tax = interpolate(t("AheadFixTaxMuch"), amount(mostTax));
  if (figures.months) {
    // A term that ends with the last counted month leaves nothing to spread what is left over.
    const ends = figures.months === row.monthsRecognized && taken === row.remainingMinor;
    if (figures.months <= row.monthsRecognized && !ends) errors.months = interpolate(t("AheadFixFewMonths"), { done: row.monthsRecognized });
  }
  return errors;
}
