import { interpolate } from "@/lib/i18n/interpolate";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import { openStored, type StoredSale } from "./readiness";
import { saleTotal } from "./saleDraft";

/**
 * What an unfinished sale holds, in words. It names no step: which one opens
 * depends on facts only the server knows when the sale is opened again.
 */
export function draftWords(
  stored: StoredSale,
  t: (key: TranslationKey) => string,
  price: (amount: number) => string
): string[] {
  const { draft, payment, customerId } = openStored(stored);
  const cars = draft.lines.filter((line) => line.vehicleId).length;
  const total = saleTotal(draft);
  const paymentWords = { CASH: "WizHoldsCash", INSTALLMENT: "WizHoldsFinance" } as const;
  let carWords = t("WizHoldsCar_none");
  if (cars === 1) carWords = t("WizHoldsCar_one");
  if (cars > 1) carWords = interpolate(t("WizHoldsCar_many"), { n: cars });
  return [
    carWords,
    ...(total > 0 ? [price(total)] : []),
    t(payment ? paymentWords[payment] : "WizHoldsNoPayment"),
    t(customerId ? "WizHoldsCustomer" : "WizHoldsNoCustomer"),
  ];
}
