import { describe, expect, test } from "vitest";
import { depositClassificationKey, depositStatusKey, formatDepositAmount, sortDepositsNewestFirst } from "./customerDepositsPresentation";

describe("presentation rules", () => {
  test("amounts keep the currency's full scale: whole dinars show 100.000, fils are never rounded away", () => {
    expect(formatDepositAmount({ amountMinor: 100_000, amount: 100, currency: "JOD" }, undefined)).toEqual({ amount: "100.000", currency: "JOD" });
    expect(formatDepositAmount({ amountMinor: 123_457, amount: 123.457, currency: "JOD" }, undefined).amount).toBe("123.457");
    expect(formatDepositAmount({ amountMinor: 1_234_500, amount: 1234.5, currency: "JOD" }, undefined).amount).toBe("1,234.500");
    expect(formatDepositAmount({ amountMinor: 1, amount: 0.001, currency: "JOD" }, undefined).amount).toBe("0.001");
  });

  test("a two-decimal currency keeps its own scale and a legacy row falls back to the organization currency and major units", () => {
    expect(formatDepositAmount({ amountMinor: 12_345, amount: 123.45, currency: "USD" }, "JOD")).toEqual({ amount: "123.45", currency: "USD" });
    expect(formatDepositAmount({ amount: 50, currency: undefined }, "JOD")).toEqual({ amount: "50.000", currency: "JOD" });
    expect(formatDepositAmount({ amount: Number.NaN, currency: "JOD" }, undefined).amount).toBe("—");
  });

  test("classification names an opening deposit and never guesses an ordinary one", () => {
    expect(depositClassificationKey({ openingDepositKind: "SECURITY" })).toBe("OpeningDepositType_SECURITY");
    expect(depositClassificationKey({ openingDepositKind: "RESERVATION" })).toBe("OpeningDepositType_RESERVATION");
    expect(depositClassificationKey({})).toBe("CustomerDepositKindOrdinary");
  });

  test("every deposit status has a label key", () => {
    expect((["HELD", "APPLIED", "REFUNDED", "FORFEITED", "VOIDED"] as const).map(depositStatusKey)).toEqual([
      "DepositStatusHeld",
      "DepositStatusApplied",
      "DepositStatusRefunded",
      "DepositStatusForfeited",
      "CustomerDepositStatusVoided",
    ]);
  });

  test("sorting is newest first and does not mutate the input", () => {
    const input = [{ createdAt: 1 }, { createdAt: 3 }, { createdAt: 2 }];
    expect(sortDepositsNewestFirst(input).map((r) => r.createdAt)).toEqual([3, 2, 1]);
    expect(input.map((r) => r.createdAt)).toEqual([1, 3, 2]);
  });
});
