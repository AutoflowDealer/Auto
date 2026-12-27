/** What the page of the cash box count says, worked out from what was read. Nothing here asks or draws. */
import type { Minor } from "../page/minorMoney";
import { todayKey, type Said, type Today } from "../page/said";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Movement, Session } from "./useDrawerReads";

/** The box in use has no branch: this page opens no other kind. */
const inUse = ({ status }: Session) => status === "OPEN" || status === "COUNTING";

/** The one box this page follows: the one in use, else the oldest that waits for approval. */
export function followed(sessions: readonly Session[]): Session | null {
  const used = sessions.filter(inUse);
  // The list is newest first.
  return used.find(({ branchId }) => !branchId) ?? used[0] ?? sessions.findLast(({ status }) => status === "CLOSED") ?? null;
}

/** Whether a box can be opened: the server keeps one in use for each branch, and this page's box has no branch. */
export const canOpen = (sessions: readonly Session[]) => !sessions.some((session) => inUse(session) && !session.branchId);

/** The box counted and approved today, when nothing is left to finish. */
export function finishedToday(sessions: readonly Session[], today: Today): Session | null {
  if (sessions.some(({ status }) => status !== "APPROVED")) return null;
  const day = todayKey(today);
  return sessions.find(({ closedAt }) => closedAt !== undefined && todayKey({ ...today, asOf: closedAt }) === day) ?? null;
}

export type Step = "open" | "count" | "approve";
/** Which step it is at. Null once all three are done. */
export function stepOf(session: Session | null, finished: boolean): Step | null {
  if (finished) return null;
  if (!session) return "open";
  return inUse(session) ? "count" : "approve";
}

/** The day of a moment in the dealership's time zone, as calendar days are kept. */
export const dayOf = ({ today }: Said, at: number) => todayKey({ ...today, asOf: at });
/** A moment, said as a day and an hour. */
export const hour = ({ locale, today }: Said, at: number) =>
  `\u2068${new Intl.DateTimeFormat(locale === "ar" ? "ar-JO-u-nu-latn" : "en-GB", { hour: "numeric", minute: "2-digit", hour12: locale === "ar", timeZone: today.timeZone }).format(at)}\u2069`;

const ADDS: ReadonlySet<Movement["type"]> = new Set(["SALE", "HANDOVER"]);
export const goesIn = ({ type }: Movement) => ADDS.has(type);
export const MOVE_WORDS: Readonly<Record<Movement["type"], string>> = {
  SALE: "BoxSale",
  HANDOVER: "BoxHandover",
  PAYOUT: "BoxPayout",
  BANK_DEPOSIT: "BoxDeposit",
};

/** Whole minor units, over the server's complete list for one box in one currency. */
export function inAndOut(moves: readonly Movement[]): Readonly<{ came: number; went: number }> {
  let came = 0;
  let went = 0;
  for (const move of moves) {
    if (goesIn(move)) came += move.amountMinor;
    else went += move.amountMinor;
  }
  return { came, went };
}

export type Gap = "short" | "over" | "none";
/** A counted box, in the server's own figures. Null for one that has not been counted. */
export function counted(session: Session): Readonly<{ gap: Gap; by: Minor; counted: Minor; expected: Minor }> | null {
  const { closingCountMinor, varianceMinor, currency } = session;
  if (closingCountMinor === undefined || varianceMinor === undefined) return null;
  return {
    gap: varianceMinor < 0 ? "short" : varianceMinor > 0 ? "over" : "none",
    by: { minor: Math.abs(varianceMinor), currency },
    counted: { minor: closingCountMinor, currency },
    expected: { minor: closingCountMinor - varianceMinor, currency },
  };
}

export const STATE_WORDS: Readonly<Record<Session["status"], string>> = {
  OPEN: "BoxStateOpen",
  COUNTING: "BoxStateCounting",
  CLOSED: "BoxStateClosed",
  APPROVED: "BoxStateApproved",
};

/** "Short by 10.000 JOD", or that there was no difference. */
export function gapText({ t }: Said, amount: string, gap: Gap): string {
  if (gap === "none") return t("BoxNoGapValue");
  return interpolate(t(gap === "short" ? "BoxShortByAmount" : "BoxOverByAmount"), { amount });
}
