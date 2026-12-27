import { getCodedErrorMessage, getErrorMessage, isConvexError } from "@/lib/errors";
import type { Locale } from "@/lib/i18n/dictionaries";
import { toast } from "@/components/ui/sonner";
import { isChangedSinceReview } from "@/lib/reviewedCheque";

export { formatStoredChequeFace, reviewedChequeRow } from "@/lib/reviewedCheque";

/** SCRUM-974: a cheque that moved since review also closes its window, so that it is reviewed again on the fresh row. */
export function toastChequeActionError(error: unknown, locale: Locale, t: (key: string) => string, close: () => void): void {
  toast.error(collectionActionErrorMessage(error, locale, t));
  if (isChangedSinceReview(error)) close();
}

/** For a window opened from one debt: a debt of a sale is refused there, and this says where it is paid instead. */
export function debtActionErrorMessage(error: unknown, locale: Locale, t: (key: string) => string): string {
  const code = isConvexError(error) ? (error.data as { code?: unknown } | null)?.code : undefined;
  return code === "SALE_DEBT_RECEIPT_REFUSED" ? t("DuesSaleRefused") : collectionActionErrorMessage(error, locale, t);
}

export function collectionActionErrorMessage(error: unknown, locale: Locale, t: (key: string) => string): string {
  const translated = getCodedErrorMessage(error, t);
  return translated ?? (locale === "ar" ? t("UnexpectedError") : getErrorMessage(error));
}
