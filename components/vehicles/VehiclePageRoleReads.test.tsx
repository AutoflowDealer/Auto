/**
 * A refused Convex query throws while React renders, and the dashboard error boundary
 * then replaces the whole vehicles page. These render the real dialogs as each default
 * role against a mocked server that refuses what the real one refuses (see
 * `convex/vehiclePageRoleReads.test.ts`). The car's own page has its cells in
 * `page/VehiclePageRetries.test.tsx`.
 *
 * NON-PILOT-CERTIFYING: opens the closed consignment buy-out to cover its bank rule.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useState } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { reachBankPayment } from "@/test-utils/vehicleDialogScreens";
import { readRefusal } from "@/test-utils/vehiclePageReadRules";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  testDrives: [] as Array<Record<string, unknown>>,
  completed: [] as unknown[],
  listReads: [] as string[],
  listsLoading: false,
  moreStatus: "Exhausted",
  nextStaff: vi.fn(),
  nextCustomers: vi.fn(),
  permissionsLoading: false,
  planOrgs: [] as unknown[],
  orgId: "org_1",
  customers: [] as unknown[],
  staff: [] as unknown[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const answer = (reference: never, args: { purpose?: string }) => {
    const name = getFunctionName(reference);
    const key = args?.purpose ? `${name}:${args.purpose}` : name;
    const refusal = readRefusal(key, state.permissions, true);
    if (refusal) throw new ConvexError(refusal);
    if (name === "subscriptions:getMySubscription") return { planDetails: { gates: { socialInbox: true } } };
    if (name === "vehicles:getPurchaseCostLockState") return { locked: false };
    return undefined;
  };
  return {
    useQuery: (reference: never, args: { purpose?: string } | "skip") =>
      args === "skip" ? undefined : answer(reference, args),
    // As Convex does, a failed query comes back as a value here instead of throwing.
    useQueries: (queries: Record<string, { query: never; args: { purpose?: string; orgId?: unknown } }>) =>
      Object.fromEntries(Object.entries(queries).map(([id, { query, args }]) => {
        state.planOrgs.push(args.orgId);
        try {
          return [id, answer(query, args)];
        } catch (error) {
          return [id, error];
        }
      })),
    usePaginatedQuery: (reference: never, args: unknown) => {
      const page = (results: unknown[], status = "Exhausted") => ({ results, status, loadMore: () => undefined });
      // As Convex does, a skipped query also reports that its first page is loading.
      if (args === "skip") return page([], "LoadingFirstPage");
      const name = getFunctionName(reference);
      const refusal = readRefusal(name, state.permissions, true);
      if (refusal) throw new ConvexError(refusal);
      state.listReads.push(name);
      if (state.listsLoading) return page([], "LoadingFirstPage");
      if (name === "customers:list") return { ...page(state.customers, state.moreStatus), loadMore: state.nextCustomers };
      if (name === "memberships:list") {
        expect(args).toMatchObject({ forTestDrive: true });
        return { ...page(state.staff, state.moreStatus), loadMore: state.nextStaff };
      }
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
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: state.orgId }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({}) }));
vi.mock("@/hooks/use-permissions", () => ({
  // As the real hook does, permissions still loading hold nothing.
  usePermissions: () => ({
    hasPermission: (permission: string) => !state.permissionsLoading && state.permissions.includes(permission),
    isLoading: state.permissionsLoading,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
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

import { CompleteDriveButton, LogTestDriveButton } from "@/components/test_drives/TestDriveButtons";
import { TestDriveDialog } from "@/components/test_drives/TestDriveDialog";
import { useVehicleMarketingAccess } from "@/hooks/useVehicleMarketingAccess";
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

/** The test drive buttons and their dialog, joined as the car's page joins them. */
function Drives() {
  const [open, setOpen] = useState(false);
  const [drive, setDrive] = useState<Record<string, unknown> | null>(null);
  const show = (chosen: Record<string, unknown> | null) => {
    setDrive(chosen);
    setOpen(true);
  };
  return (
    <>
      <LogTestDriveButton onClick={() => show(null)} />
      {state.testDrives.map((each) => (
        <CompleteDriveButton key={String(each._id)} onClick={() => show(each)} />
      ))}
      <TestDriveDialog open={open} onOpenChange={setOpen} vehicleId={"veh_1" as never} testDrive={drive} />
    </>
  );
}
const openDrives = () => render(<Drives />);

beforeEach(() => {
  state.testDrives = [];
  state.completed = [];
  state.listReads = [];
  state.listsLoading = false;
  state.moreStatus = "Exhausted";
  state.nextStaff.mockClear();
  state.nextCustomers.mockClear();
  state.permissionsLoading = false;
  state.planOrgs = [];
  state.orgId = "org_1";
  state.customers = [{ _id: "cust_1", firstName: "Dana", lastName: "K" }];
  state.staff = [{ userId: "user_1", userName: "Sam Seller" }];
});
afterEach(cleanup);

describe("whether a car's advertising may be read", () => {
  const access = (open = true) => renderHook(() => useVehicleMarketingAccess(open));

  test("view:settings without view:vehicle_info is refused: the post history is refused", () => {
    state.permissions = ["view:vehicles", "view:settings"];
    expect(access().result.current).toBe("refused");
    expect(state.planOrgs).toEqual([]);
  });

  test("while it is closed nothing is known, even when a permission is missing", () => {
    signInAs("RECEPTION");
    expect(access(false).result.current).toBe("unknown");
  });

  test("another organisation asks for its own plan", () => {
    signInAs("MANAGER");
    const view = access();
    state.orgId = "org_2";
    state.planOrgs = [];
    view.rerender();
    expect(new Set(state.planOrgs)).toEqual(new Set(["org_2"]));
  });
});

describe("test drive rights withdrawn while the dialog is open", { timeout: 30_000 }, () => {
  const DENIED = "AccessNotAllowedActionDescription";
  const submit = (name: "StartDrive" | "CompleteDrive") =>
    screen.getAllByRole("button", { name, hidden: true }).at(-1) as HTMLButtonElement;
  const open = async (action: "LogTestDrive" | "CompleteDrive") => {
    signInAs("MANAGER");
    state.testDrives = [inProgress];
    const view = openDrives();
    await click(action);
    return () => view.rerender(<Drives />);
  };
  const without = (permission: string) => state.permissions.filter((held) => held !== permission);
  const choose = (picker: HTMLElement, option: string) => {
    fireEvent.click(picker);
    fireEvent.click(screen.getByRole("option", { name: option }));
  };

  test("a new drive cannot be submitted, says why, and keeps what was typed", async () => {
    const update = await open("LogTestDrive");
    const [customer, salesperson] = pickers("LogTestDriveDesc");
    choose(customer, "Dana K");
    choose(salesperson, "Sam Seller");
    fireEvent.change(screen.getByPlaceholderText("AnyIssuesReported"), { target: { value: "scratch on door" } });
    expect(submit("StartDrive").disabled).toBe(false);
    expect(screen.queryByText(DENIED)).toBeNull();

    const held = state.permissions;
    state.permissions = without("manage:test_drives");
    update();
    expect(submit("StartDrive").disabled).toBe(true);
    expect(screen.getByText(DENIED)).toBeTruthy();

    state.permissions = held;
    update();
    expect(submit("StartDrive").disabled).toBe(false);
    expect(screen.queryByText(DENIED)).toBeNull();
    expect((screen.getByPlaceholderText("AnyIssuesReported") as HTMLTextAreaElement).value).toBe("scratch on door");
    expect(pickers("LogTestDriveDesc").map((picker) => picker.textContent)).toEqual(["Dana K", "Sam Seller"]);
  });

  test.each([
    ["view:customers", 0],
    ["view:users", 1],
  ] as const)("without %s the open picker says no access, not that it is empty", async (permission, index) => {
    const update = await open("LogTestDrive");
    state.moreStatus = "CanLoadMore";
    update();
    fireEvent.click(pickers("LogTestDriveDesc")[index]);
    expect(screen.getByText(index === 0 ? "LoadMoreCustomers" : "LoadMoreStaff")).toBeTruthy();
    state.permissions = without(permission);
    update();
    expect(screen.queryByText("No options available.")).toBeNull();
    expect(screen.getByText("NoAccess")).toBeTruthy();
    expect(screen.queryByText(index === 0 ? "LoadMoreCustomers" : "LoadMoreStaff")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Search"), { target: { value: "zz" } });
    expect(screen.queryByText("No results found.")).toBeNull();
    expect(screen.getByText("NoAccess")).toBeTruthy();
    expect(submit("StartDrive").disabled).toBe(true);
  });

  test("a saved drive cannot be completed without manage:test_drives", async () => {
    const update = await open("CompleteDrive");
    expect(submit("CompleteDrive").disabled).toBe(false);
    state.permissions = without("manage:test_drives");
    update();
    expect(submit("CompleteDrive").disabled).toBe(true);
    expect(screen.getByText(DENIED)).toBeTruthy();
  });

  test("permissions still loading shows no refusal", async () => {
    const update = await open("LogTestDrive");
    state.permissionsLoading = true;
    update();
    expect(screen.queryByText(DENIED)).toBeNull();
    fireEvent.click(pickers("LogTestDriveDesc")[0]);
    expect(screen.queryByText("NoAccess")).toBeNull();
    expect(screen.queryByText("No options available.")).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Loading");
  });
});

const click = async (name: string) => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name, hidden: true })); });
};
const button = (name: string) => screen.queryByRole("button", { name, hidden: true });
/** The customer and salesperson pickers of the open test drive dialog. */
function pickers(description: "LogTestDriveDesc" | "CompleteTestDriveDesc") {
  const dialog = screen.getByText(description).closest("[role=dialog]") as HTMLElement;
  return within(dialog).getAllByRole("combobox", { hidden: true });
}
const shownChoices = () => pickers("CompleteTestDriveDesc").map((picker) => picker.textContent);
const inProgress = {
  _id: "td_1", customerId: "cust_1", salespersonId: "user_1", startTime: 0,
  customerName: "Dana K", salespersonName: "Sam Seller",
};

describe("test drives on a vehicle", { timeout: 30_000 }, () => {
  test.each(ROLE_NAMES)("%s is offered only the test drive actions the server accepts", (role) => {
    signInAs(role);
    state.testDrives = [inProgress];
    openDrives();
    expect(button("LogTestDrive") !== null).toBe(state.permissions.includes("manage:test_drives"));
    expect(button("CompleteDrive") !== null).toBe(state.permissions.includes("manage:test_drives"));
  });

  test("sales authority alone cannot log or complete a drive", () => {
    state.permissions = ["view:vehicles", "view:users", "view:customers", "create:sales", "edit:sales"];
    state.testDrives = [inProgress];
    openDrives();
    expect(button("LogTestDrive")).toBeNull();
    expect(button("CompleteDrive")).toBeNull();
  });

  test("logging needs both lists as well as manage:test_drives", () => {
    state.permissions = ["view:vehicles", "manage:test_drives", "view:customers"];
    openDrives();
    expect(button("LogTestDrive")).toBeNull();
  });

  test("manage:test_drives alone can still complete a drive, without the lists", async () => {
    state.permissions = ["view:vehicles", "manage:test_drives"];
    state.testDrives = [inProgress];
    openDrives();
    await click("CompleteDrive");
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "CompleteDrive" }).at(-1)!);
    });
    expect(state.completed).toHaveLength(1);
  });

  test("the lists are there on every opening and a saved drive keeps its choices", async () => {
    signInAs("MANAGER");
    state.testDrives = [inProgress];
    openDrives();
    expect(state.listReads, "nothing is read while the dialog is closed").not.toContain("memberships:list");
    for (const attempt of [1, 2]) {
      await click("LogTestDrive");
      const [customer, salesperson] = pickers("LogTestDriveDesc");
      fireEvent.click(customer);
      expect(screen.getByRole("option", { name: "Dana K" }), `attempt ${attempt}`).toBeTruthy();
      fireEvent.click(customer);
      fireEvent.click(salesperson);
      expect(screen.getByRole("option", { name: "Sam Seller" })).toBeTruthy();
      await click("Cancel");
    }
    await click("CompleteDrive");
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
  });

  test("filtered pages can be continued even if no active staff were on the first page", async () => {
    signInAs("RECEPTION");
    state.staff = [];
    state.moreStatus = "CanLoadMore";
    const view = openDrives();
    await click("LogTestDrive");
    expect(screen.getByRole("dialog").classList.contains("warm-shell")).toBe(true);
    expect(screen.getByRole("dialog").classList.contains("showroom")).toBe(true);
    expect(screen.queryByText("LoadMoreStaff")).toBeNull();
    const salesperson = screen.getByRole("combobox", { name: "Salesperson" });
    fireEvent.click(salesperson);
    expect(screen.getByText("DrivePickerPartial")).toBeTruthy();
    expect(screen.getByPlaceholderText("Search")).toBeTruthy();
    await click("LoadMoreStaff");
    expect(state.nextStaff).toHaveBeenCalledWith(100);
    expect(state.nextCustomers).not.toHaveBeenCalled();
    fireEvent.click(salesperson);
    const customer = screen.getByRole("combobox", { name: "Customer" });
    fireEvent.click(customer);
    await click("LoadMoreCustomers");
    fireEvent.click(customer);
    fireEvent.click(salesperson);
    expect(state.nextCustomers).toHaveBeenCalledWith(100);
    state.moreStatus = "LoadingMore";
    view.rerender(<Drives />);
    expect(screen.getByRole("status").textContent).toBe("Loading");
    fireEvent.click(screen.getByRole("button", { name: "LoadMoreStaff" }));
    expect(state.nextStaff).toHaveBeenCalledTimes(1);
    state.moreStatus = "Exhausted";
    state.staff = [{ userId: "user_2", userName: "Lina Lead" }];
    view.rerender(<Drives />);
    expect(screen.queryByRole("button", { name: "LoadMoreStaff" })).toBeNull();
    expect(screen.getByRole("option", { name: "Lina Lead" })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Search"), { target: { value: "Missing" } });
    expect(screen.getByText("DrivePickerNoMatches")).toBeTruthy();
  });

  test("a new drive says the lists are loading, not that they are empty", async () => {
    signInAs("MANAGER");
    state.listsLoading = true;
    openDrives();
    await click("LogTestDrive");
    for (const picker of pickers("LogTestDriveDesc")) {
      fireEvent.click(picker);
      expect(screen.queryByText("No options available.")).toBeNull();
      expect(screen.getByRole("status").textContent).toBe("Loading");
      fireEvent.click(picker);
    }
  });

  test("a saved drive names its customer and salesperson while the lists load", async () => {
    signInAs("MANAGER");
    state.listsLoading = true;
    state.testDrives = [inProgress];
    openDrives();
    await click("CompleteDrive");
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
  });

  test("a saved choice beyond the loaded page is still named", async () => {
    signInAs("MANAGER");
    state.customers = [{ _id: "cust_2", firstName: "Omar", lastName: "A" }];
    state.staff = [{ userId: "user_2", userName: "Lina Lead" }];
    state.testDrives = [inProgress];
    openDrives();
    await click("CompleteDrive");
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
  });
});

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
