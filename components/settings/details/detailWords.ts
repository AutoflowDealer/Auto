import type { Translate } from "@/lib/i18n/dictionaries";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Field } from "./detailsForm";
import { COLOURS, COUNTRIES, CURRENCIES } from "./places";

type CountryId = (typeof COUNTRIES)[number]["id"];

export const countryName = (t: Translate, id: CountryId) => t(`SetDetCountry_${id}`);
export const clockName = (t: Translate, id: CountryId) => interpolate(t("SetDetClockOf"), { country: countryName(t, id) });

/** A currency by its name, or by its code when it is not one the page offers. */
export function currencyName(t: Translate, code: string): string {
  const offered = CURRENCIES.find((one) => one === code);
  return offered ? t(`SetDetCurrency_${offered}`) : code;
}

/** What a field holds, the way the form says it: a stored code is no answer to read. */
export function detailInWords(t: Translate, field: Field, stored: string): string {
  if (!stored) return t("SetDetEmpty");
  switch (field) {
    case "sells":
      return t(stored === "both" ? "SetDetHow_both" : stored === "cash" ? "SetDetHow_cash" : "SetDetHow_finance");
    case "currency":
      return currencyName(t, stored);
    case "colour": {
      const offered = COLOURS.find(({ hex }) => hex === stored.toLowerCase());
      return offered ? t(`SetDetColour_${offered.id}`) : stored;
    }
    case "country": {
      const offered = COUNTRIES.find((one) => one.stored === stored);
      return offered ? countryName(t, offered.id) : stored;
    }
    case "timeZone": {
      const offered = COUNTRIES.find((one) => one.timeZone === stored);
      return offered ? clockName(t, offered.id) : stored;
    }
    // One number on each line in the form, one after another in a sentence.
    case "phones":
      return stored.replaceAll("\n", " / ");
    default:
      return stored;
  }
}
