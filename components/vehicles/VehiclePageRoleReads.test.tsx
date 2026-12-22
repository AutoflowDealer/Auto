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
  testDrives: [] as Array<Record<string, unknown>>,
  completed: [] as unknown[],
  listReads: [] as string[],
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
        return { testDrives: state.testDrives, workOrders: [], leads: [], sales: [], tasks: [], expenses: [] };
      }
      if (name === "vehicles:getPurchaseCostLockState") return { locked: false };
      if (name === "deposits:listByVehicle") return [];
      return undefined;
    },
    usePaginatedQuery: (reference: never, args: unknown) => {
      const page = (results: unknown[]) => ({ results, status: "Exhausted", loadMore: () => undefined });
      if (args === "skip") return page([]);
      const name = getFunctionName(reference);
      const refusal = readRefusal(name, state.permissions, state.hasSocialInbox);
      if (refusal) throw new ConvexError(refusal);
      state.listReads.push(name);
      if (name === "customers:list") return page([{ _id: "cust_1", firstName: "Dana", lastName: "K" }]);
      if (name === "memberships:list") return page([{ userId: "user_1", userName: "Sam Seller" }]);
      return page([]);
    },
    useMutation: (reference: never) => async (args: unknown) => {
      if (getFunctionName(reference) === "test_drives:complete") state.completed.push(args);
    },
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
vi.mock("@/components/ui/searchable-select", () => ({
  SearchableSelect: ({ value, options }: { value: string; options: Array<{ label: string }> }) => (
    <div>
      <span>selected:{value}</span>
      {options.map((option) => <span key={option.label}>{option.label}</span>)}
    </div>
  ),
}));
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

beforeEach(() => {
  state.hasSocialInbox = true;
  state.testDrives = [];
  state.completed = [];
  state.listReads = [];
});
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

const click = async (name: string) => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name, hidden: true })); });
};
const button = (name: string) => screen.queryByRole("button", { name, hidden: true });
const inProgress = {
  _id: "td_1", customerId: "cust_1", salespersonId: "user_1", startTime: 0,
  customerName: "Dana K", salespersonName: "Sam Seller",
};

describe("test drives on a vehicle", () => {
  test("a custom role without view:customers or view:users can still open a vehicle", () => {
    state.permissions = ["view:vehicles", "view:vehicle_info"];
    openDetails();
    expect(screen.getByRole("button", { name: "Overview" })).toBeTruthy();
  });

  test.each(ROLE_NAMES)("%s is offered only the test drive actions the server accepts", (role) => {
    signInAs(role);
    state.testDrives = [inProgress];
    openDetails();
    expect(button("LogTestDrive") !== null).toBe(state.permissions.includes("create:sales"));
    expect(button("CompleteDrive") !== null).toBe(state.permissions.includes("edit:sales"));
  });

  test("logging needs both lists as well as create:sales", () => {
    state.permissions = ["view:vehicles", "create:sales", "view:customers"];
    openDetails();
    expect(button("LogTestDrive")).toBeNull();
  });

  test("edit:sales alone can still complete a drive, without the lists", async () => {
    state.permissions = ["view:vehicles", "edit:sales"];
    state.testDrives = [inProgress];
    openDetails();
    await click("CompleteDrive");
    expect(screen.getByText("Dana K", { selector: "div[role=dialog] form span" })).toBeTruthy();
    expect(screen.getByText("Sam Seller", { selector: "div[role=dialog] form span" })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "CompleteDrive" }).at(-1)!);
    });
    expect(state.completed).toHaveLength(1);
  });

  test("the lists are there on every opening and a saved drive keeps its choices", async () => {
    signInAs("MANAGER");
    state.testDrives = [inProgress];
    openDetails();
    expect(state.listReads, "nothing is read while the dialog is closed").not.toContain("memberships:list");
    for (const attempt of [1, 2]) {
      await click("LogTestDrive");
      expect(screen.getByText("Dana K", { selector: "div[role=dialog] form span" }), `attempt ${attempt}`).toBeTruthy();
      expect(screen.getByText("Sam Seller", { selector: "div[role=dialog] form span" })).toBeTruthy();
      await click("Cancel");
    }
    await click("CompleteDrive");
    expect(screen.getByText("selected:cust_1")).toBeTruthy();
    expect(screen.getByText("selected:user_1")).toBeTruthy();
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
