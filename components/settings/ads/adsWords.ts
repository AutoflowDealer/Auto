import { useLanguage } from "@/components/providers/LanguageProvider";
import { META_ADS_MESSAGES } from "@/convex/ads/metaConnectionErrors";
import { formatLocalized } from "@/lib/dateLocale";
import { getErrorMessage } from "@/lib/errors";
import type { settingsAdsEn } from "@/lib/i18n/domains/settingsAds";
import { interpolate } from "@/lib/i18n/interpolate";

type AdsWord = keyof typeof settingsAdsEn;

/**
 * META_ADS_NOT_AVAILABLE of convex/ads/metaPilot.ts, which reads the server's settings and so cannot be
 * imported here. The server's own constant is thrown in this page's tests, so the two cannot part ways.
 */
const NOT_AVAILABLE = "Meta ads is not available for this organization.";

const REFUSALS: ReadonlyMap<string, AdsWord> = new Map([
  [META_ADS_MESSAGES.tokenFormat, "SetAdsTokenShape"],
  [META_ADS_MESSAGES.tokenRejected, "SetAdsTokenRefused"],
  [META_ADS_MESSAGES.notReadOnly, "SetAdsTokenCanChange"],
  [META_ADS_MESSAGES.missingAdsRead, "SetAdsTokenCannotRead"],
  [META_ADS_MESSAGES.metaUnavailable, "SetAdsOffline"],
  [META_ADS_MESSAGES.stale, "SetAdsStale"],
  [META_ADS_MESSAGES.notConfigured, "SetAdsNotReady"],
  [META_ADS_MESSAGES.accountLimit, "SetAdsPickLimit"],
  [NOT_AVAILABLE, "SetAdsNotAvailable"],
]);

/** Our own sentence for a refusal. Anything the list does not know gives `otherwise`, never what the server said. */
export const refusalWord = (error: unknown, otherwise: AdsWord): AdsWord => REFUSALS.get(getErrorMessage(error)) ?? otherwise;

export const saysNotAvailable = (error: Error) => getErrorMessage(error) === NOT_AVAILABLE;

const LISTED_MOVED: readonly string[] = [META_ADS_MESSAGES.badSelection, META_ADS_MESSAGES.stale];
/** What was picked no longer fits the connection: another window changed it. */
export const listMoved = (error: unknown) => LISTED_MOVED.includes(getErrorMessage(error));

export type NamedAccount = Readonly<{ accountId: string; name: string }>;
/** Whether another account of the list carries the same name, so that only the numbers tell them apart. */
export const sharesName = (account: NamedAccount, all: readonly NamedAccount[]) =>
  all.some((other) => other.accountId !== account.accountId && other.name === account.name);

/** The page's words for a day and for a currency. */
export function useAdsWords() {
  const { t, locale } = useLanguage();
  return {
    /** "today", or "on 20 Dec 2026". */
    day(at: number | null, now: number): string {
      if (at === null) return t("SetAdsUnknownDay");
      if (new Date(at).toDateString() === new Date(now).toDateString()) return t("SetAdsToday");
      return interpolate(t("SetAdsOnDay"), { date: formatLocalized(at, "d MMM yyyy", locale) });
    },
    currency(code: string): string {
      if (code === "JOD") return t("SetAdsInDinars");
      if (code === "USD") return t("SetAdsInDollars");
      return interpolate(t("SetAdsInOther"), { currency: currencyName(code, locale) });
    },
  };
}

function currencyName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames(locale, { type: "currency" }).of(code) ?? code;
  } catch {
    // Not shaped like a currency code: said as Meta gave it.
    return code;
  }
}
