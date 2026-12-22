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

const tabs = (chosen: VehicleDetailsGroup, marketing: "allowed" | "refused" = "refused") =>
  renderHook(() => useVehicleDetailsTabs(chosen, marketing, () => undefined)).result.current;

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

  // Overview is where the dialog lands, and it holds the held-deposit actions, so it is
  // shown even to someone who is not offered its tab.
  test.each(["view:vehicle_tasks", "view:vehicle_test_drives"])(
    "a chosen Overview is never left, with only %s",
    (held) => {
      state.permissions = [held];
      expect(tabs("overview").activeGroup).toBe("overview");
    },
  );

  test("a lost tab with nothing else offered falls back to Overview", () => {
    state.permissions = [];
    expect(tabs("operations").activeGroup).toBe("overview");
  });

  test.each([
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
    expect(tabs("marketing", "allowed").activeGroup).toBe("marketing");
  });

  // Marketing is the exception to "nothing is offered": its access is then "unknown", and
  // whoever is on it keeps its button.
  test.each(["financials", "marketing"] as const)("while permissions load %s stays chosen", (chosen) => {
    state.isLoading = true;
    state.permissions = ["view:vehicle_info", "view:vehicle_tasks"];
    const { offered, activeGroup } = renderHook(() =>
      useVehicleDetailsTabs(chosen, "unknown", () => undefined),
    ).result.current;
    expect(Object.values(offered).filter(Boolean)).toHaveLength(chosen === "marketing" ? 1 : 0);
    expect(activeGroup).toBe(chosen);
  });
});
