/** Figures that the server keeps as whole minor units of their own currency. */
import type { Wording } from "@/components/dashboard/showroom/wording";
import { formatExactMinorAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";

export type Minor = Readonly<{ minor: number; currency: string }>;

/** A figure inside a sentence of either direction, its minus in front. A dash when the currency's scale is not known. */
export function minorMoney({ locale }: Wording, { minor, currency }: Minor): string {
  const figure = formatExactMinorAmount(minor, currency);
  return figure === "—" ? figure : `\u2068\u2066${figure}\u2069\u00a0${moneyDisplayLabel(currency, locale)}\u2069`;
}

/** Names or amounts, one after the other as a person says them. */
export const listed = (locale: Wording["locale"], items: readonly string[]) =>
  new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
