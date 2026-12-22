import { getCodedErrorMessage, getErrorMessage } from "@/lib/errors";
import type { Locale } from "@/lib/i18n/dictionaries";
import { toast } from "@/components/ui/sonner";
import { isChangedSinceReview } from "@/components/applications/reviewedCheque";

export { reviewedChequeRow } from "@/components/applications/reviewedCheque";

/** SCRUM-974: a cheque that moved since review also closes its window, so that it is reviewed again on the fresh row. */
export function toastChequeActionError(error: unknown, locale: Locale, t: (key: string) => string, close: () => void): void {
  toast.error(collectionActionErrorMessage(error, locale, t));
  if (isChangedSinceReview(error)) close();
}

export function collectionActionErrorMessage(error: unknown, locale: Locale, t: (key: string) => string): string {
  const translated = getCodedErrorMessage(error, t);
  return translated ?? (locale === "ar" ? t("UnexpectedError") : getErrorMessage(error));
}
