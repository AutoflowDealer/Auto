/** What the accounting pages say in the same way: a figure, and a day. */
import { dayAndMonth, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyAmount, formatMoneyDisplay } from "@/lib/moneyDisplay";
import { orgDayCalendarKeyRange } from "@/lib/orgBusinessDay";

export const DAY_MS = 86_400_000;

/** Which day it is: the time that was asked about, and the time zone its day is in. */
export type Today = Readonly<{ asOf: number; timeZone: string }>;
/** The dealership's calendar day, kept as midnight UTC. */
export const todayKey = ({ asOf, timeZone }: Today) => orgDayCalendarKeyRange(timeZone, asOf).start;

/** The reader's language, the currency of the figures ("" until it is known), and which day it is. */
export type Said = Wording & Readonly<{ currency: string; today: Today }>;

/** A figure as it reads inside a sentence of either direction. */
export const money = ({ currency, locale }: Said, amount: number) =>
  `\u2068${currency ? formatMoneyDisplay(amount, currency, locale) : formatMoneyAmount(amount, "", 3)}\u2069`;
export const atLeast = (said: Said, amount: number) => interpolate(said.t("BooksAtLeast"), { amount: money(said, amount) });

/** The day itself, with its year when that is not this one. `key` is a calendar day kept as midnight UTC. */
export function dayText({ locale, today }: Said, key: number): string {
  const year = new Date(key).getUTCFullYear();
  const day = dayAndMonth(locale, key, "UTC", "long");
  return `\u2068${year === new Date(todayKey(today)).getUTCFullYear() ? day : `${day} ${year}`}\u2069`;
}
