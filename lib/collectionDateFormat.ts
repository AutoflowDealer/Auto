import { paymentDateProvenance } from "@/convex/utils/orgBusinessDay";
import type { Locale } from "@/lib/i18n/dictionaries";

type DateKind = "calendar" | "instant";

function dateFormats(locale: string) {
  const options = { calendar: "gregory", numberingSystem: "latn", month: "short", day: "numeric", year: "numeric" } as const;
  return {
    calendar: new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }),
    instant: new Intl.DateTimeFormat(locale, options),
  };
}

const formatByLanguage = { ar: dateFormats("ar"), en: dateFormats("en-US") };

/** Collections date cell: a calendar key is a UTC date label, an instant is shown in the viewer's zone. */
export function formatCollectionDate(value: number, locale: Locale, kind: DateKind = "calendar"): string {
  return formatByLanguage[locale === "ar" ? "ar" : "en"][kind].format(value);
}

/** A payment's date is a calendar key or an event instant; the stored provenance decides how it is shown. */
export function formatCollectionPaymentDate(payment: Parameters<typeof paymentDateProvenance>[0], locale: Locale): string {
  return formatCollectionDate(payment.paymentDate, locale, paymentDateProvenance(payment) === "CALENDAR_KEY" ? "calendar" : "instant");
}
