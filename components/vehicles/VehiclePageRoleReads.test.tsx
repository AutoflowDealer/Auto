/**
 * A refused Convex query throws while React renders, and the dashboard error boundary
 * then replaces the whole vehicles page. These render the real dialogs as each default
 * role against a mocked server that refuses what the real one refuses (see
 * `convex/vehiclePageRoleReads.test.ts`).
 *
 * NON-PILOT-CERTIFYING: opens the closed consignment buy-out to cover its bank rule.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Profiler } from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { readRefusal } from "@/test-utils/vehiclePageReadRules";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  hasSocialInbox: true,
  testDrives: [] as Array<Record<string, unknown>>,
  completed: [] as unknown[],
  listReads: [] as string[],
  listsLoading: false,
  permissionsLoading: false,
  planRefused: false,
  planPending: false,
  planOrgs: [] as unknown[],
  orgId: "org_1",
  reads: [] as string[],
  deposits: [] as unknown[],
  customers: [] as unknown[],
  staff: [] as unknown[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const answer = (reference: never, args: { purpose?: string }) => {
    const name = getFunctionName(reference);
    state.reads.push(name);
    const key = args?.purpose ? `${name}:${args.purpose}` : name;
    const refusal = readRefusal(key, state.permissions, state.hasSocialInbox);
    if (refusal) throw new ConvexError(refusal);
    if (name === "subscriptions:getMySubscription") {
      if (state.planRefused) throw new ConvexError("Forbidden: the plan read is refused");
      return { planDetails: { gates: { socialInbox: state.hasSocialInbox } } };
    }
    if (name === "vehicles:getRelations") {
      return { testDrives: state.testDrives, workOrders: [], leads: [], sales: [], tasks: [], expenses: [] };
    }
    if (name === "vehicles:getPurchaseCostLockState") return { locked: false };
    if (name === "deposits:listByVehicle") return state.deposits;
    return undefined;
  };
  return {
    useQuery: (reference: never, args: { purpose?: string } | "skip") =>
      args === "skip" ? undefined : answer(reference, args),
    // As Convex does, a failed query comes back as a value here instead of throwing.
    useQueries: (queries: Record<string, { query: never; args: { purpose?: string; orgId?: unknown } }>) =>
      Object.fromEntries(Object.entries(queries).map(([id, { query, args }]) => {
        state.planOrgs.push(args.orgId);
        if (state.planPending) return [id, undefined];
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
      const refusal = readRefusal(name, state.permissions, state.hasSocialInbox);
      if (refusal) throw new ConvexError(refusal);
      state.listReads.push(name);
      if (state.listsLoading) return page([], "LoadingFirstPage");
      if (name === "customers:list") return page(state.customers);
      if (name === "memberships:list") return page(state.staff);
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
import { useVehicleMarketingAccess } from "@/hooks/useVehicleMarketingAccess";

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
  state.listsLoading = false;
  state.permissionsLoading = false;
  state.planRefused = false;
  state.planPending = false;
  state.planOrgs = [];
  state.orgId = "org_1";
  state.reads = [];
  state.deposits = [];
  state.customers = [{ _id: "cust_1", firstName: "Dana", lastName: "K" }];
  state.staff = [{ userId: "user_1", userName: "Sam Seller" }];
});
afterEach(cleanup);

// The first test here pays the dialog's cold first render, which passed 5 s on a loaded machine.
describe("vehicle details, by default role", { timeout: 30_000 }, () => {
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

test("a refused plan read opens the vehicle without Marketing", () => {
  signInAs("MANAGER");
  state.planRefused = true;
  openDetails();
  expect(screen.getByRole("button", { name: "Overview" })).toBeTruthy();
  expect(marketingTab()).toBeNull();
});

test.each(["view:vehicle_tasks", "view:vehicle_test_drives"])(
  "%s without view:vehicle_info still lands on Overview, with the held deposit's actions",
  (permission) => {
    state.permissions = ["view:vehicles", permission, "approve:requests"];
    state.deposits = [{ _id: "dep_1", amount: 1000, status: "HELD", releaseCount: 0 }];
    openDetails();
    // Not "hidden": the actions have to be in a section that is showing.
    for (const name of ["Refund", "Forfeit"]) expect(screen.getByRole("button", { name })).toBeTruthy();
  },
);

test("view:settings without view:vehicle_info offers no Marketing: its post history is refused", () => {
  state.permissions = ["view:vehicles", "view:settings"];
  openDetails();
  expect(marketingTab()).toBeNull();
});

describe("losing Marketing while it is showing", () => {
  const details = (open: boolean, id = "veh_1") => (
    <VehicleDetailsDialog
      vehicle={{ ...(vehicle as object), _id: id } as never}
      open={open}
      onOpenChange={() => undefined}
      canViewPurchasePrice={false}
    />
  );
  const showMarketing = () => {
    signInAs("MANAGER");
    const view = render(details(true));
    fireEvent.click(screen.getByRole("button", { name: "Marketing" }));
    return view;
  };
  const without = (permission: string) => state.permissions.filter((held) => held !== permission);
  const expectShowing = (tab: string) => {
    expect(screen.getByRole("button", { name: tab }).getAttribute("aria-current")).toBe("page");
    const shown = [...document.querySelectorAll("[role=dialog] section")].filter((s) => !s.hasAttribute("hidden"));
    expect(shown.length, "a section is showing").toBeGreaterThan(0);
  };

  test("the permission is removed", () => {
    const view = showMarketing();
    state.permissions = without("view:settings");
    view.rerender(details(true));
    expectShowing("Overview");
  });

  test("the plan loses Social Inbox", () => {
    const view = showMarketing();
    state.hasSocialInbox = false;
    view.rerender(details(true));
    expectShowing("Overview");
  });

  test("closing and opening another vehicle", () => {
    const view = showMarketing();
    state.permissions = without("view:settings");
    view.rerender(details(false));
    view.rerender(details(true, "veh_2"));
    expectShowing("Overview");
  });

  test("without view:vehicle_info it falls back to a tab this person still has", () => {
    const view = showMarketing();
    state.permissions = ["view:vehicles", "view:vehicle_tasks"];
    view.rerender(details(true));
    expectShowing("Operations");
  });

  test("any other tab that stops being offered falls back the same way", () => {
    const view = showMarketing();
    fireEvent.click(screen.getByRole("button", { name: "Operations" }));
    state.permissions = state.permissions.filter(
      (held) => held !== "view:vehicle_tasks" && held !== "view:vehicle_work_orders",
    );
    view.rerender(details(true));
    expectShowing("Overview");
  });

  const nav = () => within(screen.getByLabelText("VehicleDetailsSections"));
  const current = () => nav().queryByRole("button", { current: "page" })?.textContent ?? null;
  // Some sections come and go with permissions, so each is known by its node, not its place.
  const ids = new WeakMap<Element, number>();
  let nextId = 0;
  const idOf = (node: Element) => ids.get(node) ?? (ids.set(node, ++nextId), nextId);
  const sections = () => [...document.querySelectorAll("[role=dialog] section")];
  const showing = () => sections().filter((section) => !section.closest("[hidden]")).map(idOf);
  const stillThere = (shown: number[]) => sections().map(idOf).filter((id) => shown.includes(id));
  const marketingReads = () => state.reads.filter((name) => /Integrations|socialPosting/.test(name));

  const WORLDS = {
    allowed: () => undefined,
    refused: () => void (state.hasSocialInbox = false),
    unknown: () => void (state.planPending = true),
  };
  const CASES = (["allowed", "refused", "unknown"] as const).flatMap((access) =>
    [false, true].flatMap((loading) =>
      ["Overview", "SalesActivity", "Operations", "Financials", "Marketing"].map(
        (tab) => [access, loading, tab] as const,
      ),
    ),
  );

  test.each(CASES)("plan %s, permissions loading %s, %s chosen: one group shows", (access, loading, tab) => {
    signInAs("MANAGER");
    const view = render(details(true));
    const overview = showing();
    fireEvent.click(nav().getByRole("button", { name: tab }));
    const chosen = showing();
    WORLDS[access]();
    state.permissionsLoading = loading;
    state.reads = [];
    view.rerender(details(true));
    // Only a known "no" moves anyone: permissions still loading are not one.
    const lost = tab === "Marketing" && access === "refused" && !loading;
    const expected = stillThere(lost ? overview : chosen);
    expect(expected.length).toBeGreaterThan(0);
    expect(showing()).toEqual(expected);
    const unknown = loading || access === "unknown";
    if (tab === "Marketing" && unknown) {
      expect(current()).toBe("Marketing");
      const [section] = sections().filter((each) => !each.closest("[hidden]"));
      expect(within(section as HTMLElement).getByText("Loading")).toBeTruthy();
      expect(marketingReads()).toEqual([]);
    } else {
      expect(current()).toBe(loading ? null : lost ? "Overview" : tab);
      if (unknown) expect(nav().queryByRole("button", { name: "Marketing" })).toBeNull();
    }
  });

  /** The current tab and the showing sections, at every committed render of the open dialog. */
  const recorded = () => {
    const renders: Array<[string | null, Array<string | null | undefined>]> = [];
    // Reopening builds new nodes, so the showing section is known by its heading.
    const snapshot = (): (typeof renders)[number] => [
      current(),
      sections().filter((each) => !each.closest("[hidden]")).map((each) => each.querySelector("h2")?.textContent),
    ];
    const record = () => renders.push(snapshot());
    const profiled = (open: boolean) => (
      <Profiler id="details" onRender={() => open && screen.queryByLabelText("VehicleDetailsSections") && record()}>
        {details(open)}
      </Profiler>
    );
    return { renders, snapshot, profiled };
  };

  test("a closed dialog does not know, even when a permission is missing", () => {
    signInAs("RECEPTION");
    expect(renderHook(() => useVehicleMarketingAccess(false)).result.current).toBe("unknown");
  });

  test.each([true, false])("view:settings withdrawn while closed, restored before reopening: %s", (restored) => {
    signInAs("MANAGER");
    const full = [...state.permissions];
    const { renders, snapshot, profiled } = recorded();
    const view = render(profiled(true));
    const overview = snapshot();
    fireEvent.click(nav().getByRole("button", { name: "Marketing" }));
    view.rerender(profiled(false));
    state.permissions = without("view:settings");
    view.rerender(profiled(false));
    if (restored) state.permissions = full;
    view.rerender(profiled(false));
    renders.length = 0;
    view.rerender(profiled(true));
    expect(renders.length).toBeGreaterThan(0);
    for (const render of renders) expect(render).toEqual(restored ? ["Marketing", ["Marketing"]] : overview);
  });

  test("reopening while the plan is unanswered keeps Marketing at every render", () => {
    signInAs("MANAGER");
    const { renders, profiled } = recorded();
    const view = render(profiled(true));
    fireEvent.click(nav().getByRole("button", { name: "Marketing" }));
    view.rerender(profiled(false));
    renders.length = 0;
    state.planPending = true;
    view.rerender(profiled(true));
    state.planPending = false;
    view.rerender(profiled(true));
    expect(renders.length).toBeGreaterThan(1);
    for (const render of renders) expect(render).toEqual(["Marketing", ["Marketing"]]);
  });

  test("after a known no, a later unknown does not bring Marketing back", () => {
    const view = showMarketing();
    state.hasSocialInbox = false;
    view.rerender(details(true));
    state.permissionsLoading = true;
    view.rerender(details(true));
    state.permissionsLoading = false;
    state.hasSocialInbox = true;
    view.rerender(details(true));
    expectShowing("Overview");
  });

  test("another organisation asks for its own plan", () => {
    const view = showMarketing();
    state.orgId = "org_2";
    state.planOrgs = [];
    view.rerender(details(true));
    expect(new Set(state.planOrgs)).toEqual(new Set(["org_2"]));
  });
});

describe("test drive rights withdrawn while the dialog is open", () => {
  const DENIED = "AccessNotAllowedActionDescription";
  const details = () => (
    <VehicleDetailsDialog vehicle={vehicle} open onOpenChange={() => undefined} canViewPurchasePrice={false} />
  );
  const submit = (name: "StartDrive" | "CompleteDrive") =>
    screen.getAllByRole("button", { name, hidden: true }).at(-1) as HTMLButtonElement;
  const open = async (action: "LogTestDrive" | "CompleteDrive") => {
    signInAs("MANAGER");
    state.testDrives = [inProgress];
    const view = render(details());
    await click(action);
    return () => view.rerender(details());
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
    state.permissions = without("create:sales");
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
    fireEvent.click(pickers("LogTestDriveDesc")[index]);
    state.permissions = without(permission);
    update();
    expect(screen.queryByText("No options available.")).toBeNull();
    expect(screen.getByText("NoAccess")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Search…"), { target: { value: "zz" } });
    expect(screen.queryByText("No results found.")).toBeNull();
    expect(screen.getByText("NoAccess")).toBeTruthy();
    expect(submit("StartDrive").disabled).toBe(true);
  });

  test("a saved drive cannot be completed without edit:sales", async () => {
    const update = await open("CompleteDrive");
    expect(submit("CompleteDrive").disabled).toBe(false);
    state.permissions = without("edit:sales");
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
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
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

  test("a new drive says the lists are loading, not that they are empty", async () => {
    signInAs("MANAGER");
    state.listsLoading = true;
    openDetails();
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
    openDetails();
    await click("CompleteDrive");
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
  });

  test("a saved choice beyond the loaded page is still named", async () => {
    signInAs("MANAGER");
    state.customers = [{ _id: "cust_2", firstName: "Omar", lastName: "A" }];
    state.staff = [{ userId: "user_2", userName: "Lina Lead" }];
    state.testDrives = [inProgress];
    openDetails();
    await click("CompleteDrive");
    expect(shownChoices()).toEqual(["Dana K", "Sam Seller"]);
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
