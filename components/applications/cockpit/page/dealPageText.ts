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
