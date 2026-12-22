import { interpolate } from "@/lib/i18n/interpolate";
import type { MoneyLocale } from "@/lib/moneyDisplay";

/**
 * Counted sentences for the showroom dashboard. Arabic has six plural forms and
 * English two, so each sentence is a family of texts (`ShowSold_one`,
 * `ShowSold_two`, `ShowSold_few`, …) chosen by `Intl.PluralRules`, never
 * assembled from pieces. A form a family does not list uses its `_other` text.
 */
export type Wording = Readonly<{ t: (key: string) => string; locale: MoneyLocale }>;

const plurals = {
  ar: new Intl.PluralRules("ar"),
  en: new Intl.PluralRules("en"),
} satisfies Record<MoneyLocale, Intl.PluralRules>;

/** Counts up to ten are written as words beside cars; larger numbers stay digits. */
function countWord({ t }: Wording, count: number): string {
  return Number.isInteger(count) && count >= 1 && count <= 10 ? t(`ShowWord${count}`) : String(count);
}

const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase("en") + text.slice(1);

/** `{n}` is the count in digits and `{word}` the count as a word up to ten. */
export function counted(
  wording: Wording,
  family: string,
  count: number,
  values: Record<string, string | number> = {},
): string {
  const { t, locale } = wording;
  const form = count === 0 ? "zero" : plurals[locale].select(count);
  const key = `${family}_${form}`;
  const found = t(key);
  // `t` returns the key itself when a text does not exist.
  const template = found === key ? t(`${family}_other`) : found;
  return capitalized(interpolate(template, { ...values, n: count, word: countWord(wording, count) }));
}

type NamedCar = { make: string; model: string; year: number };

/** "E-Star" beside a picture, "Changan E-Star" in a sentence, with the year where there is room. */
export function carName(car: NamedCar | null, t: Wording["t"], form: "short" | "sentence" | "full"): string {
  const model = car?.model?.trim();
  const sentence = [car?.make?.trim(), model].filter(Boolean).join(" ");
  if (!car || !sentence) return t("UnknownVehicle");
  if (form === "short") return model || sentence;
  return form === "full" ? `${sentence} ${car.year}` : sentence;
}

export type HeadlinePart ={ text: string; accent: boolean };

/** Texts mark the coloured words with [square brackets]. */
export function headlineParts(text: string): HeadlinePart[] {
  return text
    .split(/(\[[^\]]*\])/)
    .filter(Boolean)
    .map((part) =>
      part.startsWith("[") ? { text: part.slice(1, -1), accent: true } : { text: part, accent: false },
    );
}

export type MonthCount = { count: number; complete: boolean };

/**
 * The two headline sentences. A capped count is worded as a floor and is never
 * compared with the other month: the comparison would be a guess.
 */
export function heroSentences(
  wording: Wording,
  { current, previous, previousMonth }: { current: MonthCount; previous: MonthCount; previousMonth: string },
): { sold: string; comparison: string } {
  const { t } = wording;
  const values = { month: previousMonth };
  const sold = current.complete
    ? counted(wording, "ShowSold", current.count)
    : interpolate(t("ShowSoldMoreThan"), { n: current.count });
  if (!current.complete || !previous.complete) return { sold, comparison: t("ShowNoComparison") };
  if (previous.count === 0)
    return {
      sold,
      comparison: current.count === 0 ? t("ShowFirstCar") : interpolate(t("ShowPreviousNone"), values),
    };
  const gap = previous.count - current.count;
  if (gap === 0) return { sold, comparison: interpolate(t("ShowLevel"), values) };
  if (gap < 0) return { sold, comparison: counted(wording, "ShowAhead", -gap, values) };
  return { sold, comparison: counted(wording, current.count === 0 ? "ShowMatchFirst" : "ShowMatch", gap, values) };
}

const latin = { ar: "ar-u-nu-latn", en: "en-GB" } satisfies Record<MoneyLocale, string>;

export function monthName(locale: MoneyLocale, year: number, month: number): string {
  return new Intl.DateTimeFormat(latin[locale], { month: "long", timeZone: "UTC" }).format(
    Date.UTC(year, month - 1, 1),
  );
}

/** "22 December" / "22 ديسمبر" on the dealership's calendar. */
export function dayAndMonth(locale: MoneyLocale, at: number, timeZone: string, month: "long" | "short" = "long"): string {
  return new Intl.DateTimeFormat(latin[locale], { day: "numeric", month, timeZone }).format(at);
}

export function weekday(locale: MoneyLocale, at: number, timeZone: string): string {
  return new Intl.DateTimeFormat(latin[locale], { weekday: "long", timeZone }).format(at);
}
