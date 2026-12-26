import { interpolate } from "@/lib/i18n/interpolate";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import type { Blocker, Reason } from "./readiness";

const WORDS: Record<Reason, TranslationKey> = {
  CAR_MISSING: "WizCarMissing",
  PRICE_MISSING: "WizPriceMissing",
  PRICE_INVALID: "WizPriceInvalid",
  CAR_DELETED: "ServerError_VEHICLE_DELETED",
  CHECK_FAILED: "WizCheckFailed",
  FINANCE_FAILED: "WizFinanceReadFailed",
  PAYMENT_MISSING: "WizPaymentMissing",
  TYPE_OFF: "WizPaymentMissing",
  SEVERAL_CARS: "WizFinanceOneCar",
  DOWN_PAYMENT_TOO_HIGH: "DownPaymentMustBeBelowPrice",
  DOWN_PAYMENT_NEGATIVE: "DownPaymentCannotBeNegative",
  COMPANY_MISSING: "PleaseSelectFinanceCompany",
  COMPANY_UNAVAILABLE: "WizCompanyUnavailable",
  STATUS_MISSING: "WizStatusMissing",
  STATUS_REFUSED: "WizStatusRefused",
  FEES_MISSING: "ExecutionFeesNotConfigured",
  MANUAL_FEES_MISSING: "ExecutionFeesRequired",
  TERM_INVALID: "WizTermInvalid",
  TERM_TOO_LONG: "WizTermTooLong",
  LIMIT_EXCEEDED: "WizLimitExceeded",
  APPROVAL_NEEDED: "WizApprovalNeeded",
  CUSTOMER_MISSING: "WizCustomerMissing",
};

/** What the person is told about an unfinished step. */
export function blockerWords(blocker: Blocker, t: (key: TranslationKey) => string): string {
  if (blocker.kind === "pending") return t("WizChecking");
  if (blocker.reason === "TERM_TOO_LONG" && blocker.maxTermMonths === undefined) return t("WizTermUnavailable");
  return interpolate(t(WORDS[blocker.reason]), { months: blocker.maxTermMonths ?? "" });
}
