// @vitest-environment jsdom
/**
 * SCRUM-1242: `vehicles.getRelations` omits money fields a role may not read. The dialog renders the
 * rows without an amount or a total, and opens the work order editor only for a row with its costs.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const state = vi.hoisted(() => ({ withCosts: false }));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQueries: () => ({}),
    useQuery: (reference: never, args: unknown) => {
      if (args === "skip" || getFunctionName(reference) !== "vehicles:getRelations") return undefined;
      return {
        sales: [], leads: [], tasks: [], testDrives: [],
        expenses: [{
          _id: "exp_1", title: "Brake service", category: "REPAIR", status: "PAID", date: 1_700_000_000_000,
          ...(state.withCosts ? { amount: 120 } : {}),
        }],
        workOrders: [{
          _id: "wo_1", title: "Intake inspection", status: "OPEN", tasks: [{ id: "t1", description: "Inspect", completed: false }],
          ...(state.withCosts ? { totalCost: 75 } : {}),
        }],
      };
    },
    useMutation: () => async () => undefined,
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({}) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ hasPermission: () => state.withCosts, isLoading: false }),
}));
vi.mock("@/components/test_drives/TestDriveDialog", () => ({ TestDriveDialog: () => null }));
vi.mock("@/components/work_orders/WorkOrderDialog", () => ({ WorkOrderDialog: () => null }));
vi.mock("@/components/vehicles/VehicleValuationsTab", () => ({ VehicleValuationsTab: () => null }));
vi.mock("@/components/vehicles/VehicleMarketingTab", () => ({ VehicleMarketingTab: () => null }));

import { VehicleDetailsDialog } from "./VehicleDetailsDialog";

const VEHICLE = {
  _id: "veh_1", _creationTime: 0, orgId: "org_1", make: "Toyota", model: "Camry", year: 2024, vin: "VIN1242",
  sellingPrice: 25_000, mileage: 10, color: "White", fuelType: "Gas", transmission: "Auto", status: "AVAILABLE", imageUrls: [],
};

function renderDialog() {
  render(<VehicleDetailsDialog open onOpenChange={() => undefined} vehicle={VEHICLE as never} canViewPurchasePrice={state.withCosts} />);
}

function workOrderRow(): HTMLButtonElement {
  return screen.getByText("Intake inspection").closest("button") as HTMLButtonElement;
}

afterEach(() => cleanup());

describe("vehicle details money rows", () => {
  test("rows without cost fields show no amount or total and do not open the editor", () => {
    state.withCosts = false;
    renderDialog();

    expect(screen.getByText("Brake service")).toBeTruthy();
    expect(document.body.textContent).not.toContain("TotalExpenses");
    expect(document.body.textContent).not.toContain("JOD 0");
    expect(document.body.textContent).not.toContain("NaN");
    expect(workOrderRow().disabled).toBe(true);
    expect(workOrderRow().textContent).not.toContain("JOD");
  });

  test("rows with cost fields show the amount and total and open the editor", () => {
    state.withCosts = true;
    renderDialog();

    expect(document.body.textContent).toContain("120 JOD");
    expect(document.body.textContent).toContain("TotalExpenses");
    expect(workOrderRow().disabled).toBe(false);
    expect(workOrderRow().textContent).toContain("75.00 JOD");
  });
});
