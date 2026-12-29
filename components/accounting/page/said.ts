/** What the accounting pages say in the same way: a figure, a day, and whether a name is the one that was typed. */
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

/**
 * The code the server counts in, never the symbol: the number of decimals follows from the code. A dealership without
 * stored settings counts in JOD (`getOrgCurrency`). Whoever may not read the settings gets the amount without one.
 */
export function currencyFor(settings: Readonly<{ currency?: string }> | null | undefined, mayReadSettings: boolean): string {
  const unset = settings === null && mayReadSettings;
  return settings || unset ? settings?.currency || "JOD" : "";
}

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

/** Letters that people write in more than one way are the same letter to a search: أ and ا, ة and ه, é and e, ٣ and 3. */
const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replaceAll("\u0640", "")
    // Only over these letters: in other scripts, such as Hindi, a mark is a vowel of its own.
    .replace(/([\p{Script=Latin}\p{Script=Arabic}])\p{M}+/gu, "$1")
    .replaceAll("ة", "ه")
    .replaceAll("ى", "ي")
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .toLowerCase();
/** Every word that was typed is somewhere in the name. */
export function isNamed(name: string, typed: string): boolean {
  const own = plain(name);
  return plain(typed).split(/\s+/).every((word) => own.includes(word));
}
