/** Every word of the supplier screens and every refusal of the supplier registry, in both languages. */
import { describe, expect, test } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { SUPPLIER_ERROR, type CandidateReason } from "@/convex/utils/supplierRegistry";

const en = dictionaries.en as Record<string, string>;
const ar = dictionaries.ar as Record<string, string>;

describe("dictionary", () => {
  test("every Suppliers key has non-empty English and Arabic text", () => {
    const keys = Object.keys(en).filter((k) => k.startsWith("Suppliers") || /^ServerError_(REGISTRY_|SUPPLIER_(LEGAL|DUPLICATE|CANDIDATES|SHARED|REASON|VERSION|IDEMPOTENCY|ALREADY|INVALID|NO_CHANGE|ALIAS))/.test(k));
    expect(keys.length).toBeGreaterThan(80);
    for (const key of keys) {
      expect(en[key], key).toBeTruthy();
      expect(ar[key], key).toBeTruthy();
      expect(ar[key], `${key} left in English`).not.toBe(en[key]);
    }
  });

  test("every duplicate reason the server can return has an English and Arabic label", () => {
    // Record<CandidateReason, ...> stops compiling when the server union gains a member.
    const reasons: Record<CandidateReason, true> = { SAME_NAME: true, ALIAS: true, CLOSE_NAME: true, TAX_ID: true };
    for (const reason of Object.keys(reasons)) {
      expect(en[`SuppliersDupReason_${reason}`], reason).toBeTruthy();
      expect(ar[`SuppliersDupReason_${reason}`], reason).toBeTruthy();
    }
  });

  test("every supplier registry error code has an English and Arabic ServerError label", () => {
    for (const code of Object.values(SUPPLIER_ERROR)) {
      expect(en[`ServerError_${code}`], `${code} (en)`).toBeTruthy();
      expect(ar[`ServerError_${code}`], `${code} (ar)`).toBeTruthy();
    }
  });
});
