"use client";
import { useRef, useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";

/**
 * The currency a dialog's amounts are written in: the dealership's as the dialog opened. The server does
 * not compare it, so once the dealership's changes the page has to refuse, and what was typed stays.
 */
export function useOpenedCurrency(live: string) {
  const { t, locale } = useLanguage();
  const [currency] = useState(live);
  const note = useRef<HTMLParagraphElement>(null);
  const hasChanged = live !== currency;
  return {
    currency,
    /** For the press: whether to refuse. The keyboard then goes on from the reason. */
    refusesCurrency: () => {
      if (hasChanged) note.current?.focus();
      return hasChanged;
    },
    /** Goes after the fields, beside the button it stops. */
    currencyNote: hasChanged && (
      <p ref={note} role="alert" tabIndex={-1} className="font-bold text-(--show-accent-text) outline-none sm:col-span-full">
        {interpolate(t("FinCoCurrencyChanged"), { from: moneyDisplayLabel(currency, locale), to: moneyDisplayLabel(live, locale) })}
      </p>
    ),
  };
}
