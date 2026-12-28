/**
 * What the page of money customers owe us says, worked out from one answer of `customerFacts.totals`. The rules are in
 * docs/adr/2026-12-25-scrum1207-dues-page.md: every figure is one a read returned, a part of a figure says "at least",
 * and nothing is said to be zero or on time before the read behind it answered in full.
 */
import { counted, dayAndMonth, type Wording } from "@/components/dashboard/showroom/wording";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyAmount, formatMoneyDisplay } from "@/lib/moneyDisplay";
import { dueDayKey, orgDayCalendarKeyRange } from "@/lib/orgBusinessDay";
import type { DuesRead, Owing, Today, Totals } from "./useDuesReads";

/** The reader's language, the currency of the figures ("" until it is known), and which day it is. */
export type Said = Wording & Readonly<{ currency: string; today: Today }>;

/** A figure as it reads inside a sentence of either direction. */
export const money = ({ currency, locale }: Said, amount: number) =>
  `\u2068${currency ? formatMoneyDisplay(amount, currency, locale) : formatMoneyAmount(amount, "", 3)}\u2069`;
export const atLeast = (said: Said, amount: number) => interpolate(said.t("BooksAtLeast"), { amount: money(said, amount) });

/** What is left on a debt now: the figure, and its words. */
export type Left = Readonly<{ amount: number; words: string }>;
export const NOTHING_LEFT: Left = { amount: 0, words: "" };

type Shown = Readonly<{
  sentence: string;
  values: Record<string, string>;
  /** Over the sentence: how many are late, or that nobody is. */
  turn?: string;
  calm: boolean;
  note?: string;
}>;
export type DuesView = Shown &
  (
    | { state: "loading" | "none" }
    | { state: "unread"; retry?: () => void }
    | { state: "owed"; owing: Owing; /** A newer answer is on its way. */ asking: boolean }
  );

/** How many are late. The people are given with the most late first, so once one is not, all who are late were seen. */
function latePeople(said: Said, { top, customers, complete }: Owing): string {
  const late = top.filter((person) => person.late > 0).length;
  const seenAll = complete && (customers <= top.length || late < top.length);
  return seenAll ? counted(said, "DuesLatePeople", late) : interpolate(said.t("DuesLatePeopleMore"), { n: late });
}

function owedSentence(said: Said, { amount, late, complete }: Owing): Pick<Shown, "sentence" | "values"> {
  const values = { amount: money(said, amount), late: money(said, late) };
  if (late <= 0) return { sentence: said.t(complete ? "DuesOwe" : "DuesOweLeast"), values };
  if (!complete) return { sentence: said.t("DuesOweLateLeast"), values };
  return { sentence: said.t(late >= amount ? "DuesOweAllLate" : "DuesOweLate"), values };
}

export function duesView(read: DuesRead<Totals>, said: Said): DuesView {
  const { t } = said;
  const loading: DuesView = { state: "loading", sentence: t("DuesReading"), values: {}, calm: false };
  if (read.state === "loading") return loading;
  const owing = read.state === "ready" ? read.data.owing : undefined;
  const asking = read.state === "ready" && read.asking;
  // Refused, failed, or a part of nothing: "at least nothing" is not a figure.
  if (!owing || (owing.amount <= 0 && !owing.complete))
    return {
      state: "unread",
      sentence: t("DuesUnread"),
      values: {},
      calm: false,
      note: t("DuesUnreadNote"),
      retry: read.state === "failed" ? read.retry : undefined,
    };
  // The kept answer is not the last word while a newer one is on its way: neither "nothing" nor "nobody is late".
  if (owing.amount <= 0 && asking) return loading;
  if (owing.amount <= 0) return { state: "none", sentence: t("DuesNone"), values: {}, turn: t("DuesCalm"), calm: true, note: t("DuesNoneNote") };
  const onTime = owing.complete && owing.late <= 0;
  return {
    state: "owed",
    owing,
    asking,
    ...owedSentence(said, owing),
    // Every kept figure says that it is being read again, also a late one: it may have been paid since.
    turn: asking ? t("DuesAgain") : owing.late > 0 ? latePeople(said, owing) : onTime ? t("DuesCalm") : undefined,
    calm: onTime && !asking,
    note: owing.complete ? undefined : t("DuesPartNote"),
  };
}

export type Person = Owing["top"][number];
export type Show = "all" | "late" | "next";
/** Late people first, each group in the server's order. */
export const groupOf = (person: Person): Exclude<Show, "all"> => (person.late > 0 ? "late" : "next");

/** Letters that people write in more than one way are the same letter to a search: أ and ا, ة and ه, é and e. */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replaceAll("\u0640", "")
    .replace(/([\p{Script=Latin}\p{Script=Arabic}])\p{M}+/gu, "$1")
    .replaceAll("ة", "ه")
    .replaceAll("ى", "ي")
    .toLowerCase();
/** Every word that was typed is somewhere in the name. */
export function isNamed(name: string, typed: string): boolean {
  const own = plain(name);
  return plain(typed).split(/\s+/).every((word) => own.includes(word));
}

const DAY_MS = 86_400_000;
export type When = Readonly<{ words: string; day?: string; late: boolean }>;

/**
 * When a debt is due. Whether it is late is the server's word. The number of days is counted here, and left out when it
 * does not agree with that word: someone who may not read the dealership's time zone has only their own device's day.
 */
export function whenDue(said: Said, { dueDate, late }: { dueDate: number; late?: boolean }): When {
  const { asOf, timeZone } = said.today;
  const due = dueDayKey(dueDate, timeZone);
  const days = Math.round((due - orgDayCalendarKeyRange(timeZone, asOf).start) / DAY_MS);
  const day = dayText(said, due);
  if (late)
    return {
      words: days < 0 ? counted(said, "DuesLateDays", -days) : said.t("DuesLate"),
      day: interpolate(said.t("DuesSince"), { day }),
      late: true,
    };
  if (late === false && days === 0) return { words: said.t("DuesToday"), late: false };
  return { words: interpolate(said.t("DuesDay"), { day }), late: false };
}

/** The day itself, with its year when that is not this one. `key` is a calendar day kept as midnight UTC. */
function dayText({ locale, today: { asOf, timeZone } }: Said, key: number): string {
  const year = new Date(key).getUTCFullYear();
  const thisYear = new Date(orgDayCalendarKeyRange(timeZone, asOf).start).getUTCFullYear();
  const day = dayAndMonth(locale, key, "UTC", "long");
  return `\u2068${year === thisYear ? day : `${day} ${year}`}\u2069`;
}

/** One debt that can be acted on, as the windows need it. An invoice is not one: it is paid from its deal. */
export type Debt = Readonly<{
  _id: Id<"receivables">;
  customerId: Id<"customers">;
  customerName: string;
  title: string;
  outstandingAmount: number;
  vehicleId?: Id<"vehicles">;
  saleId?: Id<"sales">;
}>;
export type DebtAct = "payment" | "cheque" | "date" | "refund";
export type OnAct = (act: DebtAct, debt: Debt) => void;
