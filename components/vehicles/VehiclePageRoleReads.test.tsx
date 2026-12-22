/**
 * A refused Convex query throws while React renders, and the dashboard error boundary
 * then replaces the whole vehicles page. These render the real dialogs as each default
 * role against a mocked server that refuses what the real one refuses (see
 * `convex/vehiclePageRoleReads.test.ts`).
 *
 * NON-PILOT-CERTIFYING: opens the closed consignment buy-out to cover its bank rule.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { readRefusal } from "@/test-utils/vehiclePageReadRules";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  hasSocialInbox: true,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (reference: never, args: { purpose?: string } | "skip") => {
      if (args === "skip") return undefined;
      const name = getFunctionName(reference);
      const key = args?.purpose ? `${name}:${args.purpose}` : name;
      const refusal = readRefusal(key, state.permissions, state.hasSocialInbox);
      if (refusal) throw new ConvexError(refusal);
      if (name === "subscriptions:getMySubscription") {
        return { planDetails: { gates: { socialInbox: state.hasSocialInbox } } };
      }
      if (name === "vehicles:getRelations") {
        return { testDrives: [], workOrders: [], leads: [], sales: [], tasks: [], expenses: [] };
      }
      if (name === "vehicles:getPurchaseCostLockState") return { locked: false };
      if (name === "deposits:listByVehicle") return [];
      return undefined;
    },
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: () => undefined }),
    useMutation: () => async () => undefined,
    useAction: () => async () => undefined,
  };
});
// The buy-out is closed during the pilot; open it so its bank rule stays covered.
vi.mock("@/convex/utils/rt11DoorContainment", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/convex/utils/rt11DoorContainment")>()),
  isRt11DoorDisabled: () => false,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({}) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    hasPermission: (permission: string) => state.permissions.includes(permission),
    isLoading: false,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/test_drives/TestDriveDialog", () => ({ TestDriveDialog: () => null }));
vi.mock("@/components/work_orders/WorkOrderDialog", () => ({ WorkOrderDialog: () => null }));
vi.mock("@/components/custom-fields/CustomFieldsSection", () => ({
  CustomFieldsSection: () => null,
  useSaveCustomFieldValues: () => async () => undefined,
}));
vi.mock("@/components/payments/PaymentMethodSelect", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/payments/PaymentMethodSelect")>();
  return {
    ...actual,
    PaymentMethodSelect: ({ onValueChange }: { onValueChange: (method: string) => void }) => (
      <button type="button" onClick={() => onValueChange("BANK_TRANSFER")}>pay-by-bank</button>
    ),
  };
});

import { VehicleDetailsDialog } from "./VehicleDetailsDialog";
import { VehicleDialog } from "./VehicleDialog";

vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

const vehicle = {
  _id: "veh_1", year: 2024, make: "Toyota", model: "Camry", status: "AVAILABLE", mileage: 1000,
  sellingPrice: 20000, vin: "VIN123", color: "White", fuelType: "PETROL", transmission: "AUTOMATIC",
} as never;

const ROLE_NAMES = DEFAULT_ROLE_TEMPLATES.map((template) => template.name);

function signInAs(role: string) {
  const template = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === role);
  if (!template) throw new Error(`No default role ${role}`);
  state.permissions = [...template.permissions];
}

function openDetails() {
  render(<VehicleDetailsDialog vehicle={vehicle} open onOpenChange={() => undefined} canViewPurchasePrice={false} />);
}

const marketingTab = () => screen.queryByRole("button", { name: "Marketing" });

beforeEach(() => { state.hasSocialInbox = true; });
afterEach(cleanup);

describe("vehicle details, by default role", () => {
  test.each(ROLE_NAMES)("%s can open a vehicle; Marketing is offered only with view:settings", (role) => {
    signInAs(role);
    openDetails();
    expect(screen.getByRole("button", { name: "Overview" })).toBeTruthy();
    const offered = state.permissions.includes("view:settings");
    expect(marketingTab() !== null).toBe(offered);
    expect(screen.queryByText("InstagramNotConnected") !== null).toBe(false);
  });

  test("a plan without Social Inbox opens the vehicle without the Marketing tab", () => {
    signInAs("OWNER");
    state.hasSocialInbox = false;
    openDetails();
    expect(screen.getByRole("button", { name: "Overview" })).toBeTruthy();
    expect(marketingTab()).toBeNull();
  });
});

async function reachBankPayment() {
  fireEvent.change(screen.getByLabelText("Make"), { target: { value: "Toyota" } });
  fireEvent.change(screen.getByLabelText("Model"), { target: { value: "Synthetic" } });
  fireEvent.change(screen.getByLabelText("Color"), { target: { value: "Black" } });
  fireEvent.click(screen.getByRole("button", { name: "VehicleOwnershipOwned" }));
  for (const step of ["VehicleWizardDetails", "VehicleWizardAcquisitionCost"]) {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "WizardContinue" })); });
    expect(screen.getByText(step, { selector: "p" })).toBeTruthy();
  }
  fireEvent.change(screen.getByLabelText(/PurchasePrice/), { target: { value: "5000" } });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "pay-by-bank" })); });
}

describe("adding a bank-paid car", () => {
  test("a role that may only request is told it cannot choose the bank", async () => {
    signInAs("SALES");
    render(<VehicleDialog open onOpenChange={() => undefined} />);
    await reachBankPayment();
    expect(screen.getByText("ManualJournalBanksNoAccess")).toBeTruthy();
  });

  test("a buy-out asks for edit:vehicles, not create:vehicles", async () => {
    state.permissions = ["view:vehicles", "edit:vehicles"];
    const consigned = { ...(vehicle as object), sourceType: "SOURCED", sourceCost: 9000 } as never;
    render(<VehicleDialog open onOpenChange={() => undefined} vehicle={consigned} canEdit />);
    fireEvent.click(screen.getByRole("button", { name: "VehicleOwnershipOwned" }));
    fireEvent.change(screen.getByLabelText(/PurchasePrice/), { target: { value: "5000" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "pay-by-bank" })); });
    expect(screen.queryByText("ManualJournalBanksNoAccess")).toBeNull();
    expect(screen.getByText("DirectPaymentBankLabel *")).toBeTruthy();
  });

  test("control: a role that may create still gets the bank list", async () => {
    signInAs("MANAGER");
    render(<VehicleDialog open onOpenChange={() => undefined} canCreate />);
    await reachBankPayment();
    expect(screen.queryByText("ManualJournalBanksNoAccess")).toBeNull();
    expect(screen.getByText("DirectPaymentBankLabel *")).toBeTruthy();
  });
});
