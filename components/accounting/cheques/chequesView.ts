/**
 * What the page of cheques says, worked out from the rows of `collections.listCheques`. The rules are in
 * docs/adr/2026-12-25-scrum1207-cheques-page.md: a cheque stands under its stored status, a figure covers only rows that
 * were read, two currencies are never added, and a list that did not answer is never said to be empty.
 */
import { counted, weekday } from "@/components/dashboard/showroom/wording";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayScale } from "@/lib/moneyDisplay";
import { dueDayKey, orgDayCalendarKeyRange } from "@/lib/orgBusinessDay";
import { formatChequeFace } from "@/lib/reviewedCheque";
import type { ChequeRow } from "../collections/collectionShared";
import { DAY_MS, dayText, isNamed, money, todayKey, type Said, type Today } from "../page/said";

export type { ChequeRow };
export type Status = ChequeRow["status"];

/** One list of cheques, or what stands in for it. */
export type ChequeList =
  | { state: "loading" }
  | { state: "failed"; retry: () => void }
  | {
      state: "ready";
      rows: readonly ChequeRow[];
      /** The server has rows that were not read. */
      more: boolean;
      /** Those are being read now. */
      reading: boolean;
      loadMore: () => void;
    };
/** The three lists the page is about, each asked for by its stored status. */
export const LISTED = ["HELD", "RETURNED", "DEPOSITED"] as const satisfies readonly Status[];
export type Listed = (typeof LISTED)[number];
export type Lists = Readonly<Record<Listed, ChequeList>>;

/** A stored name, or the word for one that is missing, apart from the direction of the text around it. */
const apart = (text: string) => `\u2068${text}\u2069`;
export const customerOf = ({ t }: Said, { customerName }: ChequeRow) => apart(customerName.trim() || t("UnknownCustomer"));
/** Whose cheque it is: the finance company that drew it, where that is recorded, or the customer. */
export const whoseCheque = (said: Said, cheque: ChequeRow) =>
  cheque.isFinanceCompanyCheque ? apart(cheque.drawerName?.trim() || said.t("ChequesFinance")) : customerOf(said, cheque);

type Amount = Readonly<{ minor: number; currency: string }>;
/**
 * What a cheque is written for, in the smallest unit of its currency. A finance company cheque says so itself. A
 * customer's cheque is always recorded in the dealership's own currency and carries no currency of its own. Null when
 * nobody recorded what the cheque says: that is not an amount, and no total counts it.
 */
export function amountOf(cheque: ChequeRow, own: string): Amount | null {
  const stored = cheque.amountMinor !== undefined;
  if (!stored && cheque.isFinanceCompanyCheque) return null;
  const currency = (stored ? cheque.currency ?? "" : own).trim().toUpperCase();
  if (stored && !currency) return null;
  const minor = stored ? cheque.amountMinor! : Math.round(cheque.amount * 10 ** scaleOf(currency));
  return Number.isSafeInteger(minor) ? { minor, currency } : null;
}
/** Until the dealership's currency is known, three places keep every figure whole. */
const scaleOf = (currency: string) => (currency ? moneyDisplayScale(currency) : 3);
const amountText = (said: Said, { minor, currency }: Amount) => {
  const exact = formatChequeFace({ amountMinor: minor, currency }, said.locale);
  return exact ? apart(exact) : money({ ...said, currency }, minor / 10 ** scaleOf(currency));
};
export function chequeAmount(said: Said, cheque: ChequeRow): string {
  const amount = amountOf(cheque, said.currency);
  return amount ? amountText(said, amount) : said.t("ChequesNoAmount");
}

/** The amounts of some cheques together, one figure for each currency. "At least" when any of them is not counted. */
export function sumText(said: Said, cheques: readonly ChequeRow[], whole = true): string {
  const sums = new Map<string, number>();
  let known = true;
  for (const cheque of cheques) {
    const amount = amountOf(cheque, said.currency);
    if (amount) sums.set(amount.currency, (sums.get(amount.currency) ?? 0) + amount.minor);
    else known = false;
  }
  if (sums.size === 0) return said.t("ChequesNoSum");
  const text = [...sums].map(([currency, minor]) => amountText(said, { minor, currency })).join(said.t("ChequesPlus"));
  return whole && known ? text : interpolate(said.t("BooksAtLeast"), { amount: text });
}

/** The day written on the cheque, on the dealership's calendar. */
export const chequeDay = ({ chequeDate }: ChequeRow, { timeZone }: Today) => dueDayKey(chequeDate, timeZone);
/**
 * The earliest day that a cheque which was not read can have, or null when all were read. The list is in the order of
 * what is stored, earliest first: a row that comes later can still be of an earlier day than the last one read, when
 * that one is stored as a calendar day and the dealership is west of UTC.
 */
function earliestUnread({ rows, more }: Extract<ChequeList, { state: "ready" }>, { timeZone }: Today): number | null {
  if (!more) return null;
  const last = rows.at(-1);
  return last ? orgDayCalendarKeyRange(timeZone, last.chequeDate).start : -Infinity;
}
/** Whether everything dated on `day` or before it was read. */
export function readThrough(list: Extract<ChequeList, { state: "ready" }>, day: number, today: Today): boolean {
  const unread = earliestUnread(list, today);
  return unread === null || day < unread;
}

/** The customer's sale was cancelled, so this cheque goes back to them and not to the bank. */
export const goesBack = ({ status, invoiceSaleStatus }: ChequeRow) => status === "HELD" && invoiceSaleStatus === "CANCELLED";

export type ChequeAct = "deposit" | "clear" | "return" | "replace";
/** What the page offers on a cheque. The server decides each one again. */
export function actsOn({ status, isFinanceCompanyCheque: finance }: ChequeRow, clearedReturnOff: boolean): readonly ChequeAct[] {
  if (status === "HELD") return finance ? ["deposit", "return"] : ["deposit", "clear", "return", "replace"];
  if (status === "DEPOSITED") return finance ? ["return"] : ["clear", "return", "replace"];
  if (finance) return [];
  if (status === "RETURNED") return ["replace"];
  return status === "CLEARED" && !clearedReturnOff ? ["return"] : [];
}
/** The deal that a finance company cheque belongs to, for as long as the cheque says which. */
export const dealOf = ({ applicationId, originApplicationId }: ChequeRow): Id<"financeApplications"> | undefined =>
  applicationId ?? originApplicationId;

export const isWanted = (said: Said, cheque: ChequeRow, typed: string) =>
  isNamed([cheque.customerName, cheque.drawerName ?? "", cheque.chequeNumber].join(" "), typed);

/** Where a cheque is, in words. `now`: it needs somebody. */
export function whereIs(said: Said, cheque: ChequeRow): { words: string; now: boolean } {
  const { t, today } = said;
  const on = (key: string, at: number | undefined) =>
    at === undefined ? t(key) : interpolate(t(`${key}On`), { day: dayText(said, dueDayKey(at, today.timeZone)) });
  switch (cheque.status) {
    case "HELD": {
      const day = chequeDay(cheque, today);
      const late = Math.round((todayKey(today) - day) / DAY_MS);
      if (late === 0) return { words: t("ChequesDatedToday"), now: true };
      if (late > 0) return { words: counted(said, "ChequesPassed", late), now: true };
      return { words: interpolate(t("ChequesDated"), { day: dayText(said, day) }), now: false };
    }
    case "DEPOSITED":
      return { words: on("ChequesAtBank", cheque.depositedDate), now: false };
    case "RETURNED":
      return { words: on("ChequesCameBack", cheque.returnedAt), now: true };
    case "CLEARED":
      return { words: on("ChequesCleared", cheque.clearedAt), now: false };
    case "REPLACED":
      return { words: t("ChequesReplaced"), now: false };
    case "CANCELLED":
      return { words: on("ChequesCancelled", cheque.cancelledAt), now: false };
  }
}

export type Group = "due" | "back" | "bank" | "next";
export const GROUPS = ["due", "back", "bank", "next"] as const satisfies readonly Group[];
export const LIST_OF: Readonly<Record<Group, Listed>> = { due: "HELD", back: "RETURNED", bank: "DEPOSITED", next: "HELD" };
/** Whether a cheque of its list is in this group. Only a held one is split, by its date. */
export function isIn(group: Group, cheque: ChequeRow, today: Today): boolean {
  if (LIST_OF[group] !== cheque.status) return false;
  if (cheque.status !== "HELD") return true;
  return chequeDay(cheque, today) <= todayKey(today) === (group === "due");
}

export type Day = Readonly<{ key: number; name: string; state: "none" | "unread" | "some"; words: string }>;
/** Today and the six days after it. */
export function week(said: Said, held: Extract<ChequeList, { state: "ready" }>): Day[] {
  const { t, locale, today } = said;
  return Array.from({ length: 7 }, (_, ahead) => {
    const key = todayKey(today) + ahead * DAY_MS;
    const name = `${weekday(locale, key, "UTC")} ${new Date(key).getUTCDate()}`;
    if (!readThrough(held, key, today)) return { key, name, state: "unread", words: t("ChequesDayUnread") };
    const dated = held.rows.filter((cheque) => chequeDay(cheque, today) === key);
    if (dated.length === 0) return { key, name, state: "none", words: t("ChequesDayNone") };
    return { key, name, state: "some", words: sumText(said, dated) };
  });
}

type Shown = Readonly<{
  sentence: string;
  values: Record<string, string>;
  /** Over the sentence: whose turn it is. */
  turn?: string;
  calm: boolean;
  notes: readonly string[];
}>;
export type ChequesView = Shown &
  (
    | { state: "loading" }
    | { state: "unread"; retry: () => void }
    | {
        state: "ready";
        held: Extract<ChequeList, { state: "ready" }>;
        /** The one to deposit first. */
        first?: ChequeRow;
      }
  );

/** Whether any came back. It is said only once that list was read. */
function cameBack(said: Said, back: ChequeList): { some?: string; note?: string; none: boolean } {
  if (back.state === "loading") return { note: said.t("ChequesBackReading"), none: false };
  if (back.state === "failed") return { note: said.t("ChequesBackUnread"), none: false };
  const n = back.rows.length;
  if (n === 0) return back.more ? { note: said.t("ChequesBackUnread"), none: false } : { none: true };
  return { some: back.more ? interpolate(said.t("ChequesBackMore"), { n }) : counted(said, "ChequesBack", n), none: false };
}

type Sentence = Pick<Shown, "sentence" | "values">;
function heldSentence(said: Said, held: Extract<ChequeList, { state: "ready" }>, due: readonly ChequeRow[], dueWhole: boolean): Sentence {
  const { t, today } = said;
  const { rows, more } = held;
  const holding = more ? interpolate(t("ChequesHeldMore"), { n: rows.length }) : counted(said, "ChequesHeld", rows.length);
  if (due.length > 0) {
    // Beside a cheque that goes back to its customer, only the others are for the bank: they are counted and summed alone.
    const forBank = due.filter((cheque) => !goesBack(cheque));
    const some = forBank.length > 0 && forBank.length < due.length;
    const counting = some ? forBank : due;
    const family = some ? "ChequesBankDue" : "ChequesDue";
    const dated = !dueWhole
      ? interpolate(t(`${family}More`), { n: counting.length })
      : rows.length === 1
        ? t("ChequesDueOnly")
        : counted(said, family, counting.length);
    return { sentence: `${holding} ${dated}`, values: { amount: sumText(said, counting, dueWhole) } };
  }
  // The list is in the order of what is stored. West of UTC a stored moment can be of an earlier day than the row before it.
  const nextDay = Math.min(...rows.map((cheque) => chequeDay(cheque, today)));
  const next = rows.filter((cheque) => chequeDay(cheque, today) === nextDay);
  const whole = readThrough(held, nextDay, today);
  // It is the next date only when no unread cheque can be of a day before it.
  const unread = earliestUnread(held, today);
  const named = unread === null || nextDay <= unread ? "ChequesNext" : "ChequesNextSoFar";
  return { sentence: `${holding} ${t(named)}`, values: { day: dayText(said, nextDay), amount: sumText(said, next, whole) } };
}

/** `isWaiting`: the last step of this cheque has no answer yet, so it is not the one to start with. */
export function chequesView(lists: Lists, said: Said, isWaiting: (cheque: ChequeRow) => boolean): ChequesView {
  const { t, today } = said;
  const held = lists.HELD;
  const none = { values: {}, calm: false, notes: [] };
  if (held.state === "loading") return { ...none, state: "loading", sentence: t("ChequesReading") };
  const back = cameBack(said, lists.RETURNED);
  const backNotes = [back.some, back.note].filter((note) => note !== undefined);
  if (held.state === "failed" || (held.rows.length === 0 && held.more))
    return { ...none, state: "unread", sentence: t("ChequesUnread"), notes: backNotes, retry: held.state === "failed" ? held.retry : held.loadMore };

  const { rows } = held;
  const due = rows.filter((cheque) => isIn("due", cheque, today));
  const dueWhole = readThrough(held, todayKey(today), today);
  const notForBank = due.filter(goesBack).length;
  const notes = notForBank > 0 ? [counted(said, "ChequesGoBack", notForBank)] : [];
  if (due.length > notForBank)
    return {
      state: "ready", held, calm: false, turn: t("ChequesForBank"), ...heldSentence(said, held, due, dueWhole),
      notes: [...notes, ...backNotes], first: due.find((cheque) => !goesBack(cheque) && !isWaiting(cheque)),
    };
  // Nothing for the bank today: what came back is next. The page is calm only once that list was read, with nothing in it.
  const calm = dueWhole && due.length === 0 && back.none;
  return {
    state: "ready", held, calm,
    turn: back.some ?? (dueWhole && due.length === 0 ? t("ChequesCalm") : undefined),
    ...(rows.length === 0 ? { sentence: t("ChequesNone"), values: {} } : heldSentence(said, held, due, dueWhole)),
    notes: [...notes, ...(back.note ? [back.note] : []), ...(rows.length === 0 ? [t("ChequesNoneNote")] : [])],
  };
}
