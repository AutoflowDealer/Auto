import { renderHook } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import { useDealSupplierSettlementActions } from "./useDealSupplierSettlementActions";

const mocks = vi.hoisted(() => ({
  setRoute: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useMutation: (ref: Parameters<typeof getFunctionName>[0]) =>
    getFunctionName(ref) === "applications:setSupplierSettlementRoute" ? mocks.setRoute : vi.fn(),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { error: mocks.toastError } }));

const tAr = (key: string) => dictionaries.ar[key as TranslationKey] ?? key;

function renderRouteHook() {
  const { result } = renderHook(() =>
    useDealSupplierSettlementActions({
      orgId: "org" as never,
      applicationId: "app" as never,
      deal: undefined,
      app: { supplierSettlementRoute: "THROUGH_DEALERSHIP", canSettleDirectToSupplier: true } as never,
      canChooseSettlementRoute: true,
      t: tAr,
    }),
  );
  return result.current.settlementRoute!;
}

describe("settlement route refusal", () => {
  beforeEach(() => {
    mocks.setRoute.mockReset();
    mocks.toastError.mockReset();
  });

  test("a known refusal is shown in the active language", async () => {
    const english =
      "The vehicle has already been handed over to the customer, so the settlement route can no longer be changed. The first-payment check at handover was made against the route recorded then.";
    mocks.setRoute.mockRejectedValue(new ConvexError(english));
    await renderRouteHook().onChoose("DIRECT_TO_SUPPLIER");
    expect(mocks.toastError).toHaveBeenCalledWith(dictionaries.ar.FinanceSettlementRouteFixedAfterHandover);
    expect(mocks.toastError).not.toHaveBeenCalledWith(english);
  });

  test("an unmapped refusal is shown word for word", async () => {
    const refusal = "Settle the held deposit first.";
    mocks.setRoute.mockRejectedValue(new ConvexError(refusal));
    await renderRouteHook().onChoose("DIRECT_TO_SUPPLIER");
    expect(mocks.toastError).toHaveBeenCalledWith(refusal);
  });
});
