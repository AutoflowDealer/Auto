import { interpolate } from "@/lib/i18n/interpolate";
import type { MoneyLocale } from "@/lib/moneyDisplay";

export type T = (key: string) => string;
type Values = Record<string, string | number>;

const plurals = {
  ar: new Intl.PluralRules("ar"),
  en: new Intl.PluralRules("en"),
} satisfies Record<MoneyLocale, Intl.PluralRules>;

export const fill = (t: T, key: string, values: Values = {}) => interpolate(t(key), values);

/** `t(key)`, or nothing when no such text exists (`t` answers a miss with the key itself). */
export function known(t: T, key: string): string | undefined {
  const text = t(key);
  return text === "" || text === key ? undefined : text;
}

/** A counted sentence: `family_one`, `_two`, `_few`, or `_other` for any form the family does not list. */
export function counted(t: T, locale: MoneyLocale, family: string, n: number): string {
  const text = known(t, `${family}_${plurals[locale].select(n)}`) ?? t(`${family}_other`);
  return interpolate(text, { n });
}

/** A stored name inside a sentence of the other script: Unicode isolates keep both in order. */
export const isolated = (name: string) => `\u2068${name}\u2069`;

const joinsToLam = /^\p{Script=Arabic}/u;

/**
 * "To" a stored name in an Arabic sentence. The lam goes inside the isolate, or the isolate cuts it off from the
 * name and it is drawn stretched. Before "ال" the two are written "لل".
 */
export function toName(name: string): string {
  if (!joinsToLam.test(name)) return `لـ${isolated(name)}`;
  if (name.startsWith("الل")) return isolated(name.slice(1));
  return isolated(`ل${name.startsWith("ال") ? name.slice(1) : name}`);
}

/**
 * A finance company's name with its share, such as "العون 80%". An English sentence keeps the number and its sign
 * together; Arabic writes the sign on the other side, as the browser already does.
 */
export const companyName = (name: string, locale: MoneyLocale) =>
  isolated(locale === "en" ? name.replace(/\d+(?:\.\d+)?%/g, "\u2066$&\u2069") : name);
