/** What the page says about costs paid in advance, worked out from what the server answered. */
import { counted, monthName } from "@/components/dashboard/showroom/wording";
import { getErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { listed, minorMoney, type Minor } from "../page/minorMoney";
import { dayText, todayKey, type Said } from "../page/said";
import type { Held } from "./correction";
import type { PrepaidReads, Request, Schedule } from "./usePrepaidReads";

export const nameOf = ({ t }: Said, { sourceTitle, expenseTitle }: Pick<Schedule, "sourceTitle" | "expenseTitle">) =>
  sourceTitle || expenseTitle || t("GeneralExpense");
/** A stored name inside a sentence, apart from the sentence's direction. */
export const apart = (name: string) => `\u2068${name}\u2069`;

/** The dealership's day of a moment, with its year when that is not this one. */
export const dayOf = (said: Said, at: number) => dayText(said, todayKey({ asOf: at, timeZone: said.today.timeZone }));

/** "January 2026", from the server's "2026-01". */
export function monthOf({ locale }: Said, key: string): string {
  const [year = 0, month = 1] = key.split("-").map((part) => Number(part));
  return `${monthName(locale, year, month)} ${year}`;
}

/** Something went wrong with it, and only another try moves it on. */
export const hasFailed = (row: Schedule) => row.openFailureCount > 0 || row.failedMinor > 0 || row.failedCorrectionMinor > 0;
/** An amount of it was counted and has not entered the books yet. */
export const isQueued = (row: Schedule) => row.pendingMinor > 0 || row.pendingCorrectionMinor > 0;
/** The server could not check where it came from, so what is due and what is left are not known. */
export const isUnchecked = (row: Schedule) => row.remainingMinor === null;
/** What should have been counted by now, less what was. */
export const missingOf = (row: Schedule) =>
  row.status === "ACTIVE" && row.dueMinor !== null ? Math.max(row.dueMinor - row.recognizedMinor, 0) : 0;
/** Nothing about it needs anybody any more. */
export const isFinished = (row: Schedule) => row.status !== "ACTIVE" && !hasFailed(row) && !isQueued(row) && !isUnchecked(row);

export type Standing = Readonly<{ tone: "done" | "waiting" | "quiet"; key: string }>;
/** One row's state, the most pressing first, so that the row the top sentence names says the same. */
export function standingOf(row: Schedule): Standing {
  if (hasFailed(row)) return { tone: "waiting", key: "AheadIsBroken" };
  if (isUnchecked(row)) return { tone: "waiting", key: "AheadIsUnchecked" };
  if (isQueued(row)) return { tone: "waiting", key: "AheadIsQueued" };
  if (missingOf(row) > 0) return { tone: "waiting", key: "AheadIsDue" };
  if (row.status === "CANCELLED") return { tone: "quiet", key: "AheadIsStopped" };
  return { tone: "done", key: row.status === "FULLY_AMORTIZED" ? "AheadIsFinished" : "AheadIsCurrent" };
}

/** Exact sums, one for each currency: amounts in two currencies are never added. */
export function sums(amounts: readonly Minor[]): Minor[] {
  const totals = new Map<string, number>();
  for (const { minor, currency } of amounts) totals.set(currency, (totals.get(currency) ?? 0) + minor);
  return [...totals].map(([currency, minor]) => ({ minor, currency })).filter(({ minor }) => minor !== 0);
}
export const saidSums = (said: Said, amounts: readonly Minor[]) => listed(said.locale, sums(amounts).map((one) => minorMoney(said, one)));

/** The row a window is about, as the server has it now. Undefined while that is not known: the server decides then. */
export function rowNow({ schedules }: PrepaidReads, id: Schedule["_id"]) {
  if (schedules.state !== "ready") return undefined;
  return schedules.data.find(({ _id }) => _id === id) ?? null;
}

/** Why the server does not count a cost: every reason of convex/utils/prepaidExpenses/recognition.ts. */
const REASONS = ["not_found", "not_active", "source_unavailable", "source_expense_not_posted", "opening_basis_in_future", "org_lifecycle_blocked"];
export const whyBlocked = ({ t }: Said, reason: string) => t(`AheadWhy_${REASONS.includes(reason) ? reason : "other"}`);
/** What stopped a try. The server names its reason in brackets inside an English sentence. */
export function whyFailed(said: Said, message: string): string {
  const reason = REASONS.find((one) => message.includes(`(${one})`));
  return reason ? whyBlocked(said, reason) : getErrorMessage(new Error(message));
}

export type Booked = Readonly<{ currency: string; here: number; books: number; byHand: number; left: number }>;
/** The two sides of each currency. Null until they are read. */
export function booked({ books }: PrepaidReads): Booked[] | null {
  if (books.state !== "ready") return null;
  return books.data.currencies.flatMap((currency) => {
    const one = books.data.byCurrency[currency];
    return one
      ? [{ currency, here: one.subledgerBalanceMinor, books: one.glBalanceMinor, byHand: one.manualMinor, left: one.residualMinor }]
      : [];
  });
}
/** What the books and the page do not agree on, without its sign: which side is higher is in the closed row. */
export const differences = (sides: readonly Booked[]): Minor[] =>
  sides.filter(({ left }) => left !== 0).map(({ currency, left }) => ({ currency, minor: Math.abs(left) }));

/** What the top sentence is about: the first of these that is true. */
export type Headline = "reading" | "unread" | "none" | "broken" | "waits" | "missing" | "left";
export type Line = Readonly<{ key: string; words: string; ask?: "books" | "requests" }>;
/** A sentence with [coloured words], and what goes in its places. */
type Sentence = Readonly<{ sentence: string; values: Readonly<Record<string, string | number>> }>;
export type PrepaidView = Sentence & Readonly<{
  headline: Headline;
  turn: string | null;
  calm: boolean;
  note: string | null;
  /** Everything else that is true, in the panel under the sentence. */
  lines: readonly Line[];
  rows: readonly Schedule[];
  finished: readonly Schedule[];
  broken: readonly Schedule[];
  /** Every cost with a share that should have been counted, also when the last try failed. */
  due: readonly Schedule[];
  requests: readonly Request[];
}>;

/** Without a time: the server's answer does not say which month it was worked out in. */
function leftSentence(said: Said, all: readonly Schedule[]): Sentence {
  const unchecked = all.filter(isUnchecked).length;
  const known = all.flatMap(({ status, remainingMinor, currency }) =>
    status !== "ACTIVE" || remainingMinor === null ? [] : [{ minor: remainingMinor, currency }]);
  const amount = saidSums(said, known);
  if (!amount) {
    // What a stopped cost had left came back or was written off: it was not counted.
    const none = all.some(({ status }) => status === "CANCELLED") ? "AheadNoneLeft" : "AheadAllCounted";
    return { sentence: said.t(unchecked > 0 ? "AheadLeftUnknown" : none), values: {} };
  }
  return { sentence: said.t(unchecked > 0 ? "AheadLeftPart" : "AheadLeft"), values: { amount } };
}

function brokenLines(said: Said, row: Schedule): Line[] {
  const fill = (key: string, minor: number) => interpolate(said.t(key), { amount: minorMoney(said, { minor, currency: row.currency }) });
  return [
    // Without a number: the server counts the tries that failed, and one month can fail more than once.
    ...(row.openFailureCount > 0 ? [{ key: "months", words: said.t("AheadBrokenMonths") }] : []),
    ...(row.failedMinor > 0 ? [{ key: "books", words: fill("AheadBrokenBooks", row.failedMinor) }] : []),
    ...(row.failedCorrectionMinor > 0 ? [{ key: "fix", words: fill("AheadBrokenFix", row.failedCorrectionMinor) }] : []),
  ];
}

/** A top sentence as a line under another: without the marks of its coloured words. */
const plain = (text: string, values: Readonly<Record<string, string | number>>) => interpolate(text.replace(/[[\]]/g, ""), values);

/** `me` is the reader, and `manages` whether they may act: whoever only looks is told whose turn it is. */
export function prepaidView(reads: PrepaidReads, said: Said, { me, manages, held }: Readonly<{
  me: string | undefined;
  manages: boolean;
  /** This reader's own corrections. */
  held: Held;
}>): PrepaidView {
  const { t } = said;
  const all = reads.schedules.state === "ready" ? reads.schedules.data : [];
  const requests = reads.requests.state === "ready" ? reads.requests.data : [];
  const broken = all.filter(hasFailed);
  const due = all.filter((row) => missingOf(row) > 0);
  const queued = all.filter(isQueued);
  const unchecked = all.filter(isUnchecked);
  const mine = requests.filter(({ requestedBy }) => requestedBy === me).length;
  const others = requests.length - mine;
  const base = { rows: all.filter((row) => !isFinished(row)), finished: all.filter(isFinished), broken, due, requests, calm: false, values: {}, turn: null, note: null };

  const requestLines: Line[] = reads.requests.state === "failed" ? [{ key: "requests", words: t("AheadRequestsUnread"), ask: "requests" }] : [];
  // Said as soon as the costs are read, whatever the other reads do, and only to someone who can open the correction.
  const heldLines: Line[] = all.filter(({ _id }) => manages && held.has(_id)).map((row) => ({
    key: `held-${row._id}`,
    words: interpolate(t(held.get(row._id) === "underWay" ? "AheadUnderWay" : "AheadUnanswered"), { name: apart(nameOf(said, row)) }),
  }));
  if (reads.schedules.state === "loading" || (reads.schedules.state === "ready" && reads.requests.state === "loading")) {
    return { ...base, headline: "reading", sentence: t("AheadReading"), lines: heldLines };
  }
  if (reads.schedules.state !== "ready") return { ...base, headline: "unread", sentence: t("AheadUnread"), lines: requestLines };
  const differ = differences(booked(reads) ?? []);
  const bookLines: Line[] = [
    ...(differ.length > 0 ? [{ key: "differ", words: plain(t("AheadBooksDiffer"), { amount: saidSums(said, differ) }) }] : []),
    ...(reads.books.state === "failed" ? [{ key: "books-unread", words: t("AheadBooksUnread"), ask: "books" as const }] : []),
  ];
  if (all.length === 0) {
    return { ...base, headline: "none", sentence: t("AheadNone"), note: t("AheadNoneNote"), lines: [...bookLines, ...requestLines] };
  }

  const act = t(manages ? "AheadNeedsYou" : "AheadAccountantsTurn");
  const missed = saidSums(said, due.map((row) => ({ minor: missingOf(row), currency: row.currency })));
  const missingSentence: Sentence = due.length === 1
    ? { sentence: t("AheadMissingOne"), values: { amount: missed, name: apart(nameOf(said, due[0]!)) } }
    : { sentence: counted(said, "AheadMissing", due.length, { amount: "{amount}" }), values: { amount: missed } };
  const left = leftSentence(said, all);
  const waits = [
    ...(others > 0 ? [counted(said, "AheadYours", others)] : []),
    ...(mine > 0 ? [counted(said, "AheadTheirs", mine)] : []),
  ];
  const headline: Headline = broken.length > 0 ? "broken" : waits.length > 0 ? "waits" : due.length > 0 ? "missing" : "left";

  const lines: Line[] = [
    ...heldLines,
    ...(broken.length === 1 ? brokenLines(said, broken[0]!) : []),
    ...waits.slice(headline === "waits" ? 1 : 0).map((words, index) => ({ key: `waits-${index}`, words: plain(words, {}) })),
    ...(due.length > 0 && headline !== "missing" ? [{ key: "missing", words: plain(missingSentence.sentence, missingSentence.values) }] : []),
    ...(queued.length > 0 ? [{ key: "queued", words: counted(said, "AheadQueued", queued.length) }] : []),
    ...(headline !== "left" ? [{ key: "left", words: plain(left.sentence, left.values) }] : []),
    ...(unchecked.length > 0 ? [{ key: "unchecked", words: counted(said, "AheadUnchecked", unchecked.length) }] : []),
    ...bookLines,
    ...requestLines,
  ];
  const whole = { ...base, headline, lines };
  switch (headline) {
    case "broken":
      return broken.length === 1
        ? { ...whole, sentence: t("AheadBrokenOne"), values: { name: apart(nameOf(said, broken[0]!)) }, turn: act }
        : { ...whole, sentence: counted(said, "AheadBroken", broken.length), turn: act, note: t("AheadBrokenNote") };
    case "waits":
      return { ...whole, sentence: waits[0]!, turn: t(others > 0 ? "AheadYourDecision" : "AheadOthersTurn"), note: t("AheadDecideNote") };
    case "missing":
      return { ...whole, ...missingSentence, turn: act, note: t("AheadMissingNote") };
    default: {
      // Only for someone for whom everything that could need them was read, and with nothing left open.
      const calm = manages && reads.requests.state === "ready" && reads.books.state === "ready" && lines.length === 0 && held.size === 0;
      return { ...whole, ...left, calm, turn: calm ? t("AheadCalm") : null };
    }
  }
}
