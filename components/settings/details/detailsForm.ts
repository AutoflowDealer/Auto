import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { PERCENT_DECIMAL_PLACES } from "@/lib/financingEconomics";
import { parseTypedAmount } from "@/lib/moneyDisplay";
import { parsePhoneLines, phonesToText } from "@/lib/phones";
import { CURRENCY_SYMBOLS, type OfferedCurrency } from "./places";

/**
 * The dealership's details as the owner reads and writes them (SCRUM-1207). Pure, without React.
 *
 * The page keeps only what was typed (`Edits`) over the stored settings, so a field nobody touched
 * follows the server and is never sent back. `orgSettings.upsert` skips what is left out: emptying a
 * text sends an empty text, and emptying a number it cannot empty is refused here.
 */
/** Null for a dealership that has not saved any settings yet. */
export type Settings = FunctionReturnType<typeof api.orgSettings.get>;
export type Changes = Omit<FunctionArgs<typeof api.orgSettings.upsert>, "orgId">;

const FIELDS = [
  "name", "legal", "phone", "phones", "address", "colour", "country", "timeZone", "tax", "currency", "sells", "lowest", "holdDays",
] as const;
export type Field = (typeof FIELDS)[number];
export type Form = Readonly<Record<Field, string>>;
/** What was typed, and what was stored (`comparedForm`) when the typing began. */
export type Edits = Partial<Record<Field, Readonly<{ text: string; from: string }>>>;
export type Problem = "SetDetNeedName" | "SetDetNeedPercent" | "SetDetKeepNumber" | "SetDetNeedDays" | "SetDetMoved";

const HOW: Readonly<Record<string, string[]>> = { both: ["CASH", "INSTALLMENT"], cash: ["CASH"], finance: ["INSTALLMENT"] };

function howOf(types: readonly string[]): string {
  const cash = types.includes("CASH");
  if (types.includes("INSTALLMENT")) return cash ? "both" : "finance";
  return cash ? "cash" : "";
}
const written = (stored: number | undefined) => (stored === undefined ? "" : String(stored));

/** The stored settings as the form shows them. "" is "nothing stored". */
export function storedForm(settings: Settings): Form {
  return {
    name: settings?.dealershipName ?? "",
    legal: settings?.legalCompanyName ?? "",
    phone: settings?.dealershipPhone ?? "",
    phones: phonesToText(settings?.dealershipPhones),
    address: settings?.dealershipAddress ?? "",
    colour: settings?.primaryColor ?? "",
    country: settings?.country ?? "",
    timeZone: settings?.timezone ?? "",
    tax: written(settings?.vatRate),
    // What the server uses when nothing is stored (DEFAULT_SETTINGS in convex/orgSettings.ts).
    currency: settings?.currency ?? "JOD",
    sells: howOf(settings?.enabledPaymentTypes ?? HOW.both),
    lowest: settings?.approvalThresholdEnabled ? written(settings.approvalMinProfitPercent) : "",
    holdDays: written(settings?.reservationHoldDays),
  };
}

/** What is stored behind a field without being shown in it, and is replaced when that field is saved. */
export function unseen(settings: Settings, field: Field): string {
  // The symbol the server uses when nothing is stored is the one of JOD, like the currency itself.
  if (field === "currency") return settings?.currencySymbol ?? CURRENCY_SYMBOLS.JOD;
  const percentKept = settings?.approvalThresholdEnabled ? undefined : settings?.approvalMinProfitPercent;
  return field === "lowest" && percentKept !== undefined ? `${percentKept}%` : "";
}

/** Everything a save of each field replaces, to tell whether someone else changed it. Only for comparing. */
export function comparedForm(settings: Settings): Form {
  const stored = storedForm(settings);
  return {
    ...stored,
    currency: `${stored.currency} ${unseen(settings, "currency")}`,
    lowest: `${stored.lowest} ${unseen(settings, "lowest")}`,
  };
}

/** A text the way it is saved, so that two that save the same count as the same. */
const cleaned = (field: Field, text: string) => (field === "phones" ? phonesToText(parsePhoneLines(text)) : text.trim());
const isSame = (field: Field, one: string, other: string) => cleaned(field, one) === cleaned(field, other);

export const shownForm = (stored: Form, edits: Edits): Form => {
  const shown: Record<Field, string> = { ...stored };
  for (const field of FIELDS) shown[field] = edits[field]?.text ?? stored[field];
  return shown;
};

/** The fields whose text would really change something. */
export const changedFields = (stored: Form, edits: Edits): Field[] =>
  FIELDS.filter((field) => {
    const edit = edits[field];
    return edit !== undefined && !isSame(field, edit.text, stored[field]);
  });

/** One more typed text. The first one of a field remembers what was stored then. */
export const withEdit = (edits: Edits, field: Field, text: string, compared: Form): Edits => ({
  ...edits,
  [field]: { text, from: edits[field]?.from ?? compared[field] },
});

function percent(text: string): number | undefined {
  const { minor } = parseTypedAmount(text, PERCENT_DECIMAL_PLACES);
  const value = minor === null ? undefined : minor / 10 ** PERCENT_DECIMAL_PLACES;
  return value !== undefined && value <= 100 ? value : undefined;
}

type Read = { send: Changes } | { problem: Problem };

/** What one changed field sends, or why it cannot be saved. */
function readField(field: Field, typed: string): Read {
  const text = cleaned(field, typed);
  switch (field) {
    // The public site falls back to the account's name only while nothing is stored: an empty one would show no name.
    case "name":
      return text ? { send: { dealershipName: text } } : { problem: "SetDetNeedName" };
    case "legal":
      return { send: { legalCompanyName: text } };
    case "phone":
      return { send: { dealershipPhone: text } };
    case "phones":
      return { send: { dealershipPhones: parsePhoneLines(typed) } };
    case "address":
      return { send: { dealershipAddress: text } };
    case "colour":
      return { send: { primaryColor: text } };
    case "country":
      return { send: { country: text } };
    case "timeZone":
      return { send: { timezone: text } };
    case "currency":
      return { send: { currency: text, currencySymbol: CURRENCY_SYMBOLS[text as OfferedCurrency] } };
    case "sells":
      return { send: { enabledPaymentTypes: HOW[text] } };
    case "tax": {
      if (!text) return { problem: "SetDetKeepNumber" };
      const vatRate = percent(text);
      return vatRate === undefined ? { problem: "SetDetNeedPercent" } : { send: { vatRate } };
    }
    case "lowest": {
      if (!text) return { send: { approvalThresholdEnabled: false } };
      const approvalMinProfitPercent = percent(text);
      return approvalMinProfitPercent === undefined
        ? { problem: "SetDetNeedPercent" }
        : { send: { approvalThresholdEnabled: true, approvalMinProfitPercent } };
    }
    case "holdDays": {
      if (!text) return { problem: "SetDetKeepNumber" };
      const days = parseTypedAmount(text, 0).minor;
      return days === null || days < 1 ? { problem: "SetDetNeedDays" } : { send: { reservationHoldDays: days } };
    }
  }
}

/** Only what changed, ready to send; or what stands in the way, field by field. */
export function readChanges(settings: Settings, edits: Edits): { changes: Changes; problems: Partial<Record<Field, Problem>> } {
  const compared = comparedForm(settings);
  let changes: Changes = {};
  const problems: Partial<Record<Field, Problem>> = {};
  for (const field of changedFields(storedForm(settings), edits)) {
    const edit = edits[field];
    if (!edit) continue;
    const read: Read = isSame(field, edit.from, compared[field]) ? readField(field, edit.text) : { problem: "SetDetMoved" };
    if ("problem" in read) problems[field] = read.problem;
    else changes = { ...changes, ...read.send };
  }
  return { changes, problems };
}

/** The same edits, now knowing what is stored: a second save after "someone changed this" is a decision. */
export function knowing(edits: Edits, compared: Form): Edits {
  const next: Edits = {};
  for (const field of FIELDS) {
    const edit = edits[field];
    if (edit) next[field] = { text: edit.text, from: compared[field] };
  }
  return next;
}
