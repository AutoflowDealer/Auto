import { getCodedErrorMessage, getErrorMessage, isConvexError } from "@/lib/errors";
import type { Locale } from "@/lib/i18n/dictionaries";
import { toast } from "@/components/ui/sonner";
import { isChangedSinceReview } from "@/lib/reviewedCheque";
import { debtRefusalKey } from "./debtRefusals";

export { formatStoredChequeFace, reviewedChequeRow } from "@/lib/reviewedCheque";

/** SCRUM-974: a cheque that moved since review also closes its window, so that it is reviewed again on the fresh row. */
export function toastChequeActionError(error: unknown, locale: Locale, t: (key: string) => string, close: () => void): void {
  toast.error(collectionActionErrorMessage(error, locale, t));
  if (isChangedSinceReview(error)) close();
}

/**
 * For the windows of a debt. A debt of a sale is refused there, and this says where it is paid instead. A refusal that
 * the server sends as a sentence alone gets its words from the list of them.
 */
export function debtActionErrorMessage(error: unknown, locale: Locale, t: (key: string) => string): string {
  if (!isConvexError(error)) return collectionActionErrorMessage(error, locale, t);
  if ((error.data as { code?: unknown } | null)?.code === "SALE_DEBT_RECEIPT_REFUSED") return t("DuesSaleRefused");
  const key = debtRefusalKey(getErrorMessage(error));
  return getCodedErrorMessage(error, t) ?? (key ? t(key) : collectionActionErrorMessage(error, locale, t));
}

export function collectionActionErrorMessage(error: unknown, locale: Locale, t: (key: string) => string): string {
  const translated = getCodedErrorMessage(error, t);
  return translated ?? (locale === "ar" ? t("UnexpectedError") : getErrorMessage(error));
}
