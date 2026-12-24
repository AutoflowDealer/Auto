// @vitest-environment jsdom
/**
 * SCRUM-1207: the vehicles page keeps one dialog mounted for every vehicle. What is typed for one vehicle's
 * reservation must not reach the next, and an unconfirmed attempt must still be there to send again as it was.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const state = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown>>,
  outcomes: [] as Array<"lost" | "ok">,
  toastError: [] as string[],
}));

vi.mock("@/components/ui/select", async () => {
  const React = await import("react");
  const Ctx = React.createContext<(v: string) => void>(() => undefined);
  return {
    Select: ({ onValueChange, children }: { onValueChange: (v: string) => void; children: React.ReactNode }) => (
      <Ctx.Provider value={onValueChange}>{children}</Ctx.Provider>
    ),
    SelectTrigger: () => null,
    SelectValue: () => null,
    SelectContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SelectItem: ({ value }: { value: string }) => {
      const pick = React.useContext(Ctx);
      return <button type="button" data-testid={`item-${value}`} onClick={() => pick(value)} />;
    },
  };
});
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQueries: () => ({}),
    useQuery: (reference: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(reference);
      if (name === "customers:list") return { page: [{ _id: "cust_1", firstName: "Dana", lastName: "K" }] };
      if (name === "vehicles:getRelations") return { testDrives: [], workOrders: [], leads: [], sales: [], tasks: [], expenses: [] };
      return undefined;
    },
    useMutation: (reference: never) => async (args: Record<string, unknown>) => {
      if (getFunctionName(reference) !== "vehicles:createReservation") return undefined;
      state.calls.push(args);
      if (state.outcomes.shift() === "lost") throw new Error("Network error: response lost");
      return undefined;
    },
  };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({ reservationHoldDays: 5 }) }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ hasPermission: () => true, isLoading: false }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: vi.fn(), error: (message: string) => state.toastError.push(message) },
}));
vi.mock("@/components/test_drives/TestDriveDialog", () => ({ TestDriveDialog: () => null }));
vi.mock("@/components/work_orders/WorkOrderDialog", () => ({ WorkOrderDialog: () => null }));
vi.mock("@/components/vehicles/VehicleValuationsTab", () => ({ VehicleValuationsTab: () => null }));
vi.mock("@/components/vehicles/VehicleMarketingTab", () => ({ VehicleMarketingTab: () => null }));
vi.mock("@/components/payments/PaymentMethodSelect", () => ({
  PaymentMethodSelect: ({ onValueChange, placeholder }: { onValueChange: (method: string) => void; placeholder?: string }) => (
    <button type="button" data-testid={`cash-${placeholder}`} onClick={() => onValueChange("CASH")} />
  ),
}));

import { VehicleDetailsDialog } from "./VehicleDetailsDialog";

const VEHICLE = {
  _id: "veh_1", year: 2024, make: "Toyota", model: "Camry", status: "AVAILABLE", mileage: 1000,
  sellingPrice: 20_000, vin: "VIN123", color: "White", fuelType: "PETROL", transmission: "AUTOMATIC",
};
const OTHER = { ...VEHICLE, _id: "veh_2" };

const about = (car: typeof VEHICLE | null) => (
  <VehicleDetailsDialog vehicle={car as never} open={car !== null} onOpenChange={() => undefined} canViewPurchasePrice />
);
const amount = () => screen.getAllByRole("spinbutton", { hidden: true })[0] as HTMLInputElement;
const expiry = () => document.querySelector<HTMLInputElement>('input[type="datetime-local"]')!;
const create = () => screen.getAllByRole("button", { name: "CreateReservation", hidden: true }).at(-1) as HTMLButtonElement;

function typeReservation() {
  fireEvent.click(screen.getByTestId("item-cust_1"));
  fireEvent.change(amount(), { target: { value: "50" } });
  fireEvent.change(expiry(), { target: { value: "2099-01-01T10:00" } });
}
function send() {
  fireEvent.click(screen.getByTestId("cash-DepositChooseMethod"));
  fireEvent.click(create());
}

beforeEach(() => {
  state.calls = [];
  state.outcomes = [];
  state.toastError = [];
});
afterEach(cleanup);

test("the expiry starts at the organization's hold period", () => {
  render(about(VEHICLE));
  const days = (new Date(expiry().value).getTime() - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(4.9);
  expect(days).toBeLessThan(5.1);
});

test("the customer, deposit and expiry typed for one vehicle are not there on the next one", async () => {
  const view = render(about(VEHICLE));
  const prefilled = expiry().value;
  typeReservation();

  view.rerender(about(null));
  view.rerender(about(OTHER));

  expect(amount().value).toBe("");
  expect(create().disabled).toBe(true);
  await waitFor(() => expect(expiry().value.slice(0, 10)).toBe(prefilled.slice(0, 10)));
});

test("a reservation whose response was lost can be sent again as it was after looking at another vehicle", async () => {
  state.outcomes = ["lost", "ok"];
  const view = render(about(VEHICLE));
  typeReservation();
  send();
  await waitFor(() => expect(state.toastError).toHaveLength(1));

  view.rerender(about(null));
  view.rerender(about(OTHER));
  expect(amount().value).toBe("");
  view.rerender(about(null));
  view.rerender(about(VEHICLE));
  expect(amount().value).toBe("50");
  send();

  await waitFor(() => expect(state.calls).toHaveLength(2));
  expect(state.calls[1]).toEqual(state.calls[0]);
  // Confirmed: nothing of it is left for the next reservation.
  await waitFor(() => expect(amount().value).toBe(""));
});
