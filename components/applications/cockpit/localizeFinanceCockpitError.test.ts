import { ConvexError } from "convex/values";
import { describe, expect, test } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { Locale, TranslationKey } from "@/lib/i18n/dictionaries";
import { ROUTE_FIXED_AFTER_HANDOVER_REFUSAL } from "@/convex/domains/deal/settlementRouting";
import { localizeFinanceCockpitError } from "./localizeFinanceCockpitError";

const conflict = "Idempotency key reused with different request content. Use a new key for a different operation.";

describe.each(["en", "ar"] as const)("settlement advice errors in %s", (locale: Locale) => {
  const t = (key: string) => dictionaries[locale][key as TranslationKey] ?? key;

  test.each([
    [conflict, "FinanceSettlementAdviceReviewRecorded"],
    ["This command is already being processed. Please retry shortly.", "FinanceSettlementAdviceInProgress"],
    ["Application not found.", "FinanceSettlementAdviceApplicationUnavailable"],
    ["Invalid minor-unit disbursed amount: 9007199254740991000. Must be a non-negative safe integer.", "FinanceSettlementAdviceAmountInvalid"],
    [{ code: "FORBIDDEN", message: "Forbidden: Missing required permissions: finance:manage" }, "FinanceSettlementAdviceAccessUnavailable"],
    [{ code: "UNAUTHENTICATED", message: "Unauthenticated: You must be logged in." }, "FinanceSettlementAdviceSignInRequired"],
    [{ code: "SUPPLIER_ADVICE_AMENDMENT_PILOT_DISABLED", message: "Pilot refusal" }, "ServerError_SUPPLIER_ADVICE_AMENDMENT_PILOT_DISABLED"],
  ] as const)("shows the recovery for %j", (payload, key) => {
    const message = localizeFinanceCockpitError(new ConvexError(payload), t, "settlement-advice");
    expect(message).toBe(t(key));
    expect(message).not.toBe(key);
  });

  test("gives unknown advice outcomes recovery guidance without displaying technical text", () => {
    expect(localizeFinanceCockpitError(new Error(conflict), t, "settlement-advice")).toBe(t("FinanceSettlementAdviceOutcomeUnknown"));
    expect(localizeFinanceCockpitError(new Error(conflict), t)).toBe(t("UnexpectedError"));
  });

  test("shows an unmapped server refusal word for word instead of the generic text", () => {
    const refusal = "Choose a bank account before recording this payment.";
    expect(localizeFinanceCockpitError(new ConvexError(refusal), t)).toBe(refusal);
    expect(localizeFinanceCockpitError(new ConvexError(refusal), t, "settlement-advice")).toBe(refusal);
    expect(localizeFinanceCockpitError(new ConvexError({ code: "SOME_FUTURE_CODE", message: refusal }), t)).toBe(refusal);
  });

  test("translates the settlement-route refusals", () => {
    const afterHandover = ROUTE_FIXED_AFTER_HANDOVER_REFUSAL;
    expect(localizeFinanceCockpitError(new ConvexError(afterHandover), t)).toBe(t("FinanceSettlementRouteFixedAfterHandover"));
    expect(t("FinanceSettlementRouteFixedAfterHandover")).not.toBe("FinanceSettlementRouteFixedAfterHandover");
    expect(dictionaries.en.FinanceSettlementRouteFixedAfterHandover).toBe(afterHandover);
    const direct = new ConvexError({
      code: "SUPPLIER_DIRECT_SETTLEMENT_REFUSED",
      message: "The supplier cannot receive less than he is owed. Review the agreement or settle through the dealership.",
    });
    expect(localizeFinanceCockpitError(direct, t)).toBe(t("ServerError_SUPPLIER_DIRECT_SETTLEMENT_REFUSED"));
    expect(dictionaries.en.ServerError_SUPPLIER_DIRECT_SETTLEMENT_REFUSED).toBe(
      "The supplier cannot receive less than he is owed. Review the agreement or settle through the dealership.",
    );
  });
});
