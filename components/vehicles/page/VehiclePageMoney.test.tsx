/**
 * The money rules of the car's page: how a landed cost and a deposit refund name the account the money leaves by,
 * and what stays closed. Moved here from the tests of the details window that the page replaced.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { CarAttempts } from "./CarAttempts";
import { VehiclePage } from "./VehiclePage";

const NOW = Date.UTC(2026, 11, 22, 7);
const DAY = 86_400_000;
const en = dictionaries.en;
const MANAGER = [
  "view:vehicles", "view:vehicle_info", "view:vehicle_leads", "view:vehicle_expenses", "edit:vehicles", "view:cost_price",
  "view:customers", "view:sales", "create:sales", "approve:requests", "confirm:finance_disbursement",
];

const state = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  asked: new Set<string>(),
  sent: [] as { name: string; args: Record<string, unknown> }[],
  reply: (() => undefined) as () => unknown,
  toasted: [] as string[],
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: unknown) => {
    if (args === "skip") return undefined;
    state.asked.add(getFunctionName(ref));
    return state.answers[getFunctionName(ref)];
  };
  return {
    useQuery: read,
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: () => {} }),
    useQueries: (queries: Record<string, { query: never; args: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      state.sent.push({ name: getFunctionName(ref), args });
      return state.reply();
    },
  };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ vehicleId: "car1" }), useRouter: () => ({ push: () => {}, replace: () => {} }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: keyof typeof dictionaries.en) => dictionaries.en[key] ?? key }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: () => {}, error: (said: string) => state.toasted.push(said) } }));
vi.mock("@/components/payments/PaymentMethodSelect", () => ({
  PaymentMethodSelect: ({ value, onValueChange, ariaLabel, disabled }: { value?: string; onValueChange: (value: string) => void; ariaLabel?: string; disabled?: boolean }) => (
    <select aria-label={ariaLabel ?? "method"} value={value ?? ""} disabled={disabled} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      <option value="CASH">Cash</option>
      <option value="BANK_TRANSFER">Bank</option>
    </select>
  ),
}));

const deposit = (more: object = {}) => ({ _id: "dep1", _creationTime: NOW - DAY, orgId: "org1", amount: 500, status: "HELD", releaseCount: 0, ...more });
const sentAs = (name: string) => state.sent.filter((one) => one.name === name).map(({ args }) => args);
const page = () => (
  <CarAttempts>
    <VehiclePage linkValue="car1" />
  </CarAttempts>
);
function openRow(title: string) {
  const row = [...document.querySelectorAll("details")].find((one) => one.querySelector("summary")!.textContent!.includes(title));
  if (!row) throw new Error(`no row ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
const costs = () => within(openRow("Costs"));
const press = (name: string, inside = within(document.body)) => fireEvent.click(inside.getByRole("button", { name }));
const save = () => costs().getByRole("button", { name: en.SaveLandedCost }) as HTMLButtonElement;
const amounts = () => costs().getAllByLabelText(en.CostItemAmount) as HTMLInputElement[];
const methods = () => costs().getAllByRole("combobox", { name: en.PaymentMethodLabel }) as HTMLSelectElement[];
const refundMethod = () => within(openRow(en.CarRowHold)).getByRole("combobox", { name: /method/i }) as HTMLSelectElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  state.asked.clear();
  state.sent = [];
  state.toasted = [];
  state.reply = () => undefined;
  state.answers = {
    "memberships:getMyMembership": { userId: "me", permissions: MANAGER, isSystemOwnerRole: false },
    "orgSettings:get": { timezone: "Asia/Amman", currency: "JOD", reservationHoldDays: 3 },
    "vehicleLinks:getSupplierTarget": {
      _id: "car1", _creationTime: NOW - 10 * DAY, orgId: "org1", make: "Kia", model: "Cerato", year: 2021, status: "AVAILABLE",
      sourceType: "STOCK", sellingPrice: 14_500, purchasePrice: 7_123, imageUrls: [],
    },
    "vehicleStock:rows": { cars: [], notRead: [], waitingComplete: true },
    "vehicles:getRelations": { sales: [], leads: [], expenses: [], tasks: [], testDrives: [], workOrders: [] },
    "vehicles:getReservationHistory": [],
    "vehicles:getPricingHistory": [],
    "vehicles:getLandedCosts": null,
    "vehicles:listAcquisitionBankOptions": { banks: [{ _id: "bank1", name: "Arab Bank", currency: "JOD" }], truncated: false },
    "deposits:listByVehicle": [],
    "customers:list": { page: [], isDone: true, continueCursor: "" },
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("a landed cost paid from the bank is not saved until an account is chosen", async () => {
  render(page());
  press(en.AddCostItem, costs());
  fireEvent.change(amounts()[0]!, { target: { value: "300" } });
  fireEvent.change(methods()[0]!, { target: { value: "BANK_TRANSFER" } });
  expect(save().disabled).toBe(true);
  fireEvent.change(costs().getByLabelText(`${en.DirectPaymentBankLabel} *`), { target: { value: "bank1" } });
  await act(async () => { fireEvent.click(save()); });
  expect(sentAs("vehicles:upsertLandedCosts")[0]).toMatchObject({
    items: [{ amount: 300, paymentMethod: "BANK_TRANSFER", bankAccountId: "bank1" }],
  });
});

test("an older bank-paid cost that names no account is held for finance review", () => {
  state.answers["vehicles:getLandedCosts"] = { items: [{ label: "Legacy transport", amount: 300, paymentMethod: "BANK_TRANSFER" }] };
  render(page());
  expect(costs().getByText(en.LandedCostLegacyBankReview)).toBeTruthy();
  expect(costs().queryByRole("button", { name: en.AddCostItem })).toBeNull();
  expect(costs().queryByRole("button", { name: en.SaveLandedCost })).toBeNull();
});

test("a paid cost stays as it was, a new one can be added, and no amount goes below zero", async () => {
  state.answers["vehicles:getLandedCosts"] = { items: [{ label: "Transport", amount: 100, paymentMethod: "CASH" }] };
  render(page());
  expect(amounts()[0]!.disabled).toBe(true);
  expect(methods()[0]!.disabled).toBe(true);
  expect(costs().getByText(en.ServerError_PAID_LANDED_COST_CHANGE_PILOT_DISABLED)).toBeTruthy();
  press(en.AddCostItem, costs());
  expect(amounts()[1]!.disabled).toBe(false);
  fireEvent.change(amounts()[1]!, { target: { value: "20" } });
  fireEvent.change(amounts()[1]!, { target: { value: "-100" } });
  expect(amounts()[1]!.value).toBe("20");
  await act(async () => { fireEvent.click(save()); });
  expect(sentAs("vehicles:upsertLandedCosts")[0]!.items).toEqual([
    { label: "Transport", amount: 100, paymentMethod: "CASH" },
    { label: "", amount: 20, paymentMethod: "CASH" },
  ]);
});

test("the way of refunding chosen for one part of a deposit is not kept for what is left of it", () => {
  state.answers["deposits:listByVehicle"] = [deposit()];
  const { rerender } = render(page());
  fireEvent.change(refundMethod(), { target: { value: "CASH" } });
  expect(refundMethod().value).toBe("CASH");
  state.answers["deposits:listByVehicle"] = [deposit({ releaseCount: 1 })];
  rerender(page());
  expect(refundMethod().value).toBe("");
});

test("a payout the server refused is let go: the next one is a new command", async () => {
  state.answers["deposits:listByVehicle"] = [deposit()];
  state.reply = () => { throw new ConvexError("Refused"); };
  render(page());
  const refund = async () => {
    fireEvent.change(refundMethod(), { target: { value: "CASH" } });
    await act(async () => press(en.Refund, within(openRow(en.CarRowHold))));
  };
  await refund();
  await refund();
  const [first, second] = sentAs("deposits:release");
  expect(second!.idempotencyKey).not.toBe(first!.idempotencyKey);
});

test("a deposit from the opening balances is marked, and can be neither refunded nor kept", () => {
  state.answers["deposits:listByVehicle"] = [deposit({ origin: "OPENING" })];
  render(page());
  const row = within(openRow(en.CarRowHold));
  expect(row.getByTestId("opening-deposit-badge")).toBeTruthy();
  expect(row.getByText(en.OpeningDepositActionsUnavailable)).toBeTruthy();
  expect(row.queryByRole("combobox", { name: /method/i })).toBeNull();
  for (const button of row.queryAllByRole("button", { name: new RegExp(`^(${en.Refund}|${en.Forfeit})$`) })) {
    expect((button as HTMLButtonElement).disabled).toBe(true);
  }
});

test("without the cost permission the landed costs are never asked for", () => {
  state.answers["memberships:getMyMembership"] = { userId: "me", permissions: MANAGER.filter((one) => one !== "view:cost_price"), isSystemOwnerRole: false };
  render(page());
  openRow(en.CarExpenses);
  expect(state.asked.has("vehicles:getLandedCosts")).toBe(false);
});

test("a reservation keeps its key until the server takes it, and the next one is a new command", async () => {
  state.answers["customers:list"] = { page: [{ _id: "cust1", firstName: "Rami", lastName: "Saleh" }], isDone: true, continueCursor: "" };
  const refusals: Error[] = [
    new Error("Idempotency key reused with different request content. Use a new key for a different operation."),
    new ConvexError({ code: "RESERVATION_EXPIRY_INVALID", message: "Reservation expiry must be a finite time in the future." }),
  ];
  state.reply = () => {
    const refusal = refusals.shift();
    if (refusal) throw refusal;
  };
  render(page());
  const reserve = async () => {
    if (!screen.queryByLabelText(en.SelectCustomer)) press("Reserve it for a customer");
    fireEvent.change(await screen.findByLabelText(en.SelectCustomer), { target: { value: "cust1" } });
    await act(async () => press("Create Reservation"));
  };
  await reserve();
  await reserve();
  await reserve();
  await reserve();
  const [first, second, taken, next] = sentAs("vehicles:createReservation").map(({ idempotencyKey }) => idempotencyKey);
  expect([second, taken]).toEqual([first, first]);
  expect(next).not.toBe(first);
  expect(state.toasted).toEqual([en.ReservationAttemptChanged, en.ServerError_RESERVATION_EXPIRY_INVALID]);
});

test("a reservation's last day starts at the dealership's hold period", async () => {
  render(page());
  press("Reserve it for a customer");
  const date = await screen.findByDisplayValue(/^2026-12-25/);
  expect(date).toBeTruthy();
});
