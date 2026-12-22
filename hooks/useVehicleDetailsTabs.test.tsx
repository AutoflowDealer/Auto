import { describe, expect, test, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useVehicleDetailsTabs, type VehicleDetailsGroup } from "./useVehicleDetailsTabs";

const state = vi.hoisted(() => ({ permissions: [] as string[], isLoading: false }));

vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => state.permissions.includes(permission),
    isLoading: state.isLoading,
  }),
}));

const tabs = (chosen: VehicleDetailsGroup, canUseMarketing = false) =>
  renderHook(() => useVehicleDetailsTabs(chosen, canUseMarketing)).result.current;

beforeEach(() => {
  state.permissions = [];
  state.isLoading = false;
});

describe("useVehicleDetailsTabs", () => {
  test("view:vehicle_info alone offers Overview, Sales activity and Financials", () => {
    state.permissions = ["view:vehicle_info"];
    expect(tabs("overview").offered).toEqual({
      overview: true,
      sales_activity: true,
      operations: false,
      financials: true,
      marketing: false,
    });
  });

  test.each([
    ["overview", "view:vehicle_tasks", "operations"],
    ["sales_activity", "view:vehicle_tasks", "operations"],
    ["operations", "view:vehicle_expenses", "financials"],
    ["financials", "view:vehicle_tasks", "operations"],
    ["marketing", "view:vehicle_tasks", "operations"],
  ] as const)("%s that is not offered falls back to the first tab that is", (chosen, held, shown) => {
    state.permissions = [held];
    expect(tabs(chosen).activeGroup).toBe(shown);
  });

  test("Marketing stays while it is offered", () => {
    state.permissions = ["view:vehicle_info"];
    expect(tabs("marketing", true).activeGroup).toBe("marketing");
  });

  test.each(["financials", "marketing"] as const)(
    "while permissions load nothing is offered and %s stays chosen",
    (chosen) => {
      state.isLoading = true;
      state.permissions = ["view:vehicle_info", "view:vehicle_tasks"];
      const { offered, activeGroup } = tabs(chosen);
      expect(Object.values(offered)).not.toContain(true);
      expect(activeGroup).toBe(chosen);
    },
  );
});
