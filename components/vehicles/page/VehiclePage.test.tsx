import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { CarAttempts } from "./CarAttempts";
import { VehiclePage } from "./VehiclePage";

const NOW = Date.UTC(2026, 11, 22, 7);
const DAY = 86_400_000;
const INFO = ["view:vehicles", "view:vehicle_info", "view:vehicle_leads", "view:vehicle_test_drives", "view:vehicle_tasks", "view:vehicle_work_orders", "view:vehicle_expenses"];
const MANAGER = [...INFO, "view:settings", "edit:vehicles", "delete:vehicles", "create:vehicles", "view:cost_price", "manage:finance", "view:customers", "view:sales", "create:sales", "approve:requests", "confirm:finance_disbursement"];
const SELLER = [...INFO, "edit:vehicles:request", "view:customers", "view:sales", "create:sales:request"];

type Sent = { name: string; args: Record<string, unknown> };
const state = vi.hoisted(() => ({
  permissions: [] as string[],
  answers: {} as Record<string, unknown>,
  sent: [] as { name: string; args: Record<string, unknown> }[],
  /** What the server does with a change. */
  reply: (() => undefined) as (name: string) => unknown,
  said: [] as string[],
  went: [] as string[],
  told: {} as Record<string, Record<string, unknown>>,
  locale: "en" as "en" | "ar",
  link: { vehicleId: "car1" } as { vehicleId?: string },
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const answer = state.answers[getFunctionName(ref)];
    return typeof answer === "function" ? answer(args) : answer;
  };
  return {
    useQuery: (ref: never, args: never) => {
      const answer = read(ref, args);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    useQueries: (queries: Record<string, { query: never; args: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      state.sent.push({ name, args });
      return state.reply(name);
    },
  };
});
const router = { push: (href: string) => void state.went.push(href), replace: () => {} };
vi.mock("next/navigation", () => ({ useParams: () => state.link, useRouter: () => router }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: state.locale,
    isRtl: state.locale === "ar",
    t: (key: keyof typeof dictionaries.en) => dictionaries[state.locale][key] ?? key,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (text: string) => state.said.push(text), error: (text: string) => state.said.push(text) },
}));
/** Stands for a dialog with tests of its own: here it matters what it is told. A declaration, because the mocks run before any constant. */
function told(name: string) {
  return (props: Record<string, unknown>) => {
    state.told[name] = props;
    return null;
  };
}
vi.mock("@/components/vehicles/VehicleDialog", () => ({ VehicleDialog: told("edit") }));
vi.mock("@/components/vehicles/VehicleHistoryDialog", () => ({ VehicleHistoryDialog: told("history") }));
vi.mock("@/components/vehicles/CorrectAcquisitionCostDialog", () => ({ CorrectAcquisitionCostDialog: told("cost") }));
vi.mock("@/components/test_drives/TestDriveDialog", () => ({ TestDriveDialog: told("drive") }));
vi.mock("@/components/work_orders/WorkOrderDialog", () => ({ WorkOrderDialog: told("order") }));
vi.mock("@/components/vehicles/VehicleMarketingTab", () => ({ VehicleMarketingTab: () => <p>marketing</p> }));
vi.mock("@/components/vehicles/VehicleValuationsTab", () => ({ VehicleValuationsTab: () => <p>valuations</p> }));
vi.mock("@/components/payments/PaymentMethodSelect", () => ({
  PaymentMethodSelect: ({ value, onValueChange, ariaLabel, disabled }: { value?: string; onValueChange: (value: string) => void; ariaLabel?: string; disabled?: boolean }) => (
    <select aria-label={ariaLabel} value={value ?? ""} disabled={disabled} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      <option value="CASH">Cash</option>
      <option value="CHEQUE">Cheque</option>
    </select>
  ),
}));

const car = (more: object = {}) => ({
  _id: "car1", _creationTime: NOW - 10 * DAY, orgId: "org1", make: "Kia", model: "Cerato", year: 2021, status: "AVAILABLE",
  sourceType: "STOCK", sellingPrice: 14_500, purchasePrice: 7_123, minimumProfit: 611, vin: "VIN1", imageUrls: [], ...more,
});
/** The server leaves these out for someone who may not see costs. */
const carWithoutCost = (more: object = {}) => car({ purchasePrice: undefined, minimumProfit: undefined, sourceCost: undefined, ...more });
const facts = (days: number, more: object = {}, waitingComplete = true) => ({
  cars: [{ vehicleId: "car1", stock: { since: NOW - days * DAY, basis: "ARRIVED", days }, lastPriceChange: null, waiting: [], ...more }],
  notRead: [], waitingComplete,
});
const relations = (more: object = {}) => ({ sales: [], leads: [], expenses: [], tasks: [], testDrives: [], workOrders: [], ...more });
const sale = (more: object = {}) => ({ _id: "sale1", _creationTime: NOW, status: "PENDING", saleDate: NOW - DAY, salePrice: 14_000, customerName: "Rami Saleh", salespersonName: "Dana", ...more });
const hold = (more: object = {}) => ({
  _id: "hold1", _creationTime: NOW, origin: "RESERVATION", status: "ACTIVE", customerName: "Rami Saleh", reservedAt: NOW - DAY, expiresAt: NOW + 3 * DAY, ...more,
});
const deposit = (more: object = {}) => ({ _id: "dep1", _creationTime: NOW - DAY, orgId: "org1", amount: 500, status: "HELD", releaseCount: 0, ...more });
const order = (more: object = {}) => ({ _id: "wo1", _creationTime: NOW, title: "Brakes", status: "OPEN", tasks: [], totalCost: 90, ...more });

const text = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, "");
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
const press = (name: string | RegExp, inside: HTMLElement = document.body) => fireEvent.click(within(inside).getByRole("button", { name }));
const link = (name: string) => screen.queryByRole("link", { name })?.getAttribute("href");
const panel = () => document.getElementById("car-now")!.closest("section")!.textContent!.replace(/[\u2066-\u2069]/g, "");
function openRow(title: string) {
  const row = [...document.querySelectorAll("details")].find((one) => one.querySelector("summary")!.textContent!.includes(title));
  if (!row) throw new Error(`no row ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
const page = (id = "car1") => (
  <CarAttempts>
    <VehiclePage linkValue={id} />
  </CarAttempts>
);
const sentAs = (name: string): Sent[] => state.sent.filter((one) => one.name === name);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(state, {
    permissions: MANAGER, sent: [], said: [], went: [], told: {}, locale: "en", link: { vehicleId: "car1" }, reply: () => undefined,
    answers: {
      "memberships:getMyMembership": () => ({ userId: "me", permissions: state.permissions, isSystemOwnerRole: false }),
      "orgSettings:get": { timezone: "Asia/Amman", currency: "JOD", reservationHoldDays: 3 },
      "vehicleLinks:getSupplierTarget": car(),
      "vehicleStock:rows": facts(10),
      "vehicles:getRelations": relations(),
      "vehicles:getReservationHistory": [],
      "vehicles:getPricingHistory": [],
      "vehicles:getLandedCosts": null,
      "vehicles:listAcquisitionBankOptions": { banks: [{ _id: "bank1", name: "Arab Bank", currency: "JOD" }], truncated: false },
      "deposits:listByVehicle": [],
      "customers:list": { page: [{ _id: "cust1", firstName: "Rami", lastName: "Saleh" }], isDone: true, continueCursor: "" },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test.each([
  ["a wrong address or a removed car", null],
  ["a car of another dealership", new ConvexError("Record not found in this organization.")],
])("%s shows the same page", (_name, answer) => {
  state.answers["vehicleLinks:getSupplierTarget"] = answer;
  render(page());
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("This car is not here");
  expect(link("Go to the list of cars")).toBe("/org1/vehicles");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(text()).not.toMatch(/organization|dealership|permission/i);
});

test("a read that failed is not 'not found': it says so, and another try brings the car", async () => {
  state.answers["vehicleLinks:getSupplierTarget"] = new Error("Server Error: private detail");
  const { rerender } = render(page());
  expect(screen.getByRole("alert").textContent).toContain("Could not load this car.");
  expect(text()).not.toContain("private detail");
  state.answers["vehicleLinks:getSupplierTarget"] = car();
  press("Try again");
  rerender(page());
  await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Kia Cerato"));
});

test("a car on sale with nothing to do says so, and offers a quote and a reservation", () => {
  render(page());
  expect(panel()).toContain("Nothing is needed on it now");
  expect(link("Make a quote")).toBe("/org1/sales?vehicleId=car1");
  expect(button("Reserve it for a customer")).toBeTruthy();
});

test("calm is said only after the facts answered and the requests were all looked at", () => {
  state.answers["vehicleStock:rows"] = undefined;
  const { rerender } = render(page());
  expect(panel()).toContain("Checking");
  expect(panel()).not.toContain("Nothing is needed");
  state.answers["vehicleStock:rows"] = facts(10, {}, false);
  rerender(page());
  expect(panel()).toContain("Could not check whether a request is waiting on it.");
  expect(panel()).not.toContain("Nothing is needed");
  state.answers["vehicleStock:rows"] = new Error("down");
  rerender(page());
  expect(panel()).toContain("could not be checked");
  expect(panel()).not.toContain("Nothing is needed");
});

test("a car here for long asks the manager for a new price, and the seller to ask for one", () => {
  state.answers["vehicleStock:rows"] = facts(70);
  const { unmount } = render(page());
  expect(panel()).toContain("Your decision");
  expect(panel()).toContain("70 days");
  press("Change the price");
  expect(state.told.edit).toMatchObject({ open: true, vehicle: { _id: "car1" }, canEdit: true });
  unmount();
  state.permissions = SELLER;
  state.answers["vehicleLinks:getSupplierTarget"] = carWithoutCost();
  render(page());
  expect(panel()).toContain("The manager's turn");
  press("Ask for a new price");
  expect(state.told.edit).toMatchObject({ open: true, canEdit: false, canViewCost: false });
});

test("a waiting request comes first, and only someone who may answer it is led to it", () => {
  state.answers["vehicleStock:rows"] = facts(70, { waiting: [{ kind: "PRICE", at: NOW - DAY, requestedPrice: 13_000 }] });
  const { unmount } = render(page());
  expect(panel()).toContain("waiting for an answer");
  expect(link("See the request and answer it")).toBe("/org1/vehicles?approvals=true");
  unmount();
  state.permissions = SELLER;
  render(page());
  expect(panel()).toContain("The manager's turn");
  expect(link("See the request and answer it")).toBeUndefined();
});

test("a held car names who it is for from its hold, and leads to the hold, not to a sale of another customer", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = [hold()];
  state.answers["vehicles:getRelations"] = relations({ sales: [sale({ customerName: "Omar Haddad" })] });
  render(page());
  expect(panel()).toContain("held for Rami Saleh");
  expect(panel()).toContain("The sales team's turn");
  expect(panel()).not.toContain("Omar");
  expect(link("Open the deal")).toBeUndefined();
  press("See the reservation");
  expect(document.activeElement?.textContent).toContain("Reservation and deposit");
});

test("a held car's customer is not named, on the page or in its rows, to someone who may not see customers", () => {
  state.permissions = MANAGER.filter((one) => one !== "view:customers");
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = [hold()];
  state.answers["vehicles:getRelations"] = relations({ sales: [sale()], leads: [{ _id: "l", _creationTime: NOW, stage: "NEW", customerName: "Rami Saleh" }] });
  render(page());
  for (const row of ["Who asked about it", "Reservation and deposit"]) openRow(row);
  expect(panel()).toContain("It is held");
  expect(text()).not.toContain("Rami");
});

test("who a car is held for is not called missing while the answer is on its way or failed", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = undefined;
  const { rerender } = render(page());
  expect(panel()).toContain("Checking");
  expect(panel()).not.toContain("Could not check");
  state.answers["vehicles:getReservationHistory"] = new Error("down");
  rerender(page());
  expect(panel()).toContain("Could not check who it is held for.");
  state.answers["vehicles:getReservationHistory"] = [];
  rerender(page());
  expect(panel()).toContain("Could not check who it is held for.");
});

test("a reservation past its date asks for a decision; a deposit keeps the car whatever its date says", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = [hold({ expiresAt: NOW - DAY })];
  const { rerender } = render(page());
  expect(panel()).toContain("A hold on it ended on");
  expect(panel()).toContain("Your decision");
  state.answers["vehicles:getReservationHistory"] = [hold({ origin: "DEPOSIT", expiresAt: NOW - DAY })];
  rerender(page());
  expect(panel()).toContain("held for Rami Saleh");
});

test("a sold car leads to the deal it was sold with and prints its contract, whatever other sales it has", () => {
  const opened = vi.spyOn(window, "open").mockReturnValue(null);
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "SOLD", soldBySaleId: "sale1" });
  state.answers["vehicles:getRelations"] = relations({ sales: [sale({ _id: "no", status: "PENDING", customerName: "Omar" }), sale({ status: "COMPLETED" })] });
  render(page());
  expect(panel()).toContain("sold to Rami Saleh");
  expect(panel()).toContain("Nothing is needed on it now");
  expect(link("Open the deal")).toBe("/org1/sales/sale1/deal");
  expect(link("Source another like this")).toBe("/org1/sales?sourceLikeVehicleId=car1");
  press("Print the sale contract");
  expect(opened).toHaveBeenCalledWith("/org1/sales/sale1/print", "_blank");
});

test("a sale is called not found only once the server answered without it, and then no buyer is named", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "SOLD", soldBySaleId: "older" });
  state.answers["vehicles:getRelations"] = undefined;
  const { rerender } = render(page());
  expect(panel()).not.toContain("could not be found");
  expect(panel()).not.toContain("Nothing is needed");
  state.answers["vehicles:getRelations"] = new Error("down");
  rerender(page());
  expect(panel()).toContain("Could not check its deal.");
  state.answers["vehicles:getRelations"] = relations({ sales: [sale({ customerName: "Omar" })] });
  rerender(page());
  expect(panel()).toContain("Its sale could not be found from here.");
  expect(panel()).not.toContain("Omar");
  expect(link("Open the deal")).toBeUndefined();
  expect(button("Print the sale contract")).toBeNull();
});

test("a car in repair is the workshop's turn and names the open work; the finished and the deleted are left out", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "IN_REPAIR" });
  state.answers["vehicles:getRelations"] = relations({
    workOrders: [order(), order({ _id: "2", title: "Paint", status: "COMPLETED" }), order({ _id: "3", title: "Glass", isDeleted: true })],
  });
  render(page());
  expect(panel()).toContain("The workshop's turn");
  expect(panel()).toContain("One work order is open: Brakes");
  expect(panel()).not.toMatch(/Paint|Glass/);
});

test("work orders are not spoken of to someone who may not see them, and 'none' waits for the answer", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "IN_REPAIR" });
  state.answers["vehicles:getRelations"] = undefined;
  const { rerender } = render(page());
  expect(panel()).not.toContain("No open work order");
  state.answers["vehicles:getRelations"] = relations();
  rerender(page());
  expect(panel()).toContain("No open work order is recorded.");
  state.permissions = MANAGER.filter((one) => one !== "view:vehicle_work_orders");
  rerender(page());
  expect(text()).not.toMatch(/work order/i);
});

test("without the cost permission no cost, least profit or repair cost shows, and nothing hints at one", () => {
  state.permissions = SELLER;
  state.answers["vehicleLinks:getSupplierTarget"] = carWithoutCost({ openingBalanceDraftId: "draft" });
  state.answers["vehicles:getRelations"] = relations({
    workOrders: [order({ totalCost: undefined })],
    expenses: [{ _id: "e", title: "Wash", status: "PAID", date: NOW, category: "CLEANING" }],
  });
  render(page());
  openRow("Expenses on it");
  openRow("Repairs and tasks");
  openRow("Details and photos");
  expect(text()).toContain("Wash");
  expect(text()).toContain("Brakes");
  expect(text()).not.toMatch(/bought it|landed|least profit|opening balance|its owner takes|costs/i);
  expect(button(/^Open: /)).toBeNull();
  expect(state.told.cost).toBeUndefined();
});

test("a sourced car shows what its owner takes, never a purchase price or a profit", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ sourceType: "SOURCED", sourceCost: 9_000, minimumProfit: undefined });
  render(page());
  const figures = screen.getByRole("region", { name: "The car in numbers" }).textContent!;
  expect(figures).toContain("Its owner takes");
  expect(figures).toContain("9,000");
  expect(text()).not.toMatch(/7,123|5,500|7,377/);
  openRow("Costs");
  expect(button("Correct purchase cost")).toBeNull();
});

test("no part says 'none' while its answer is on its way or after it failed", () => {
  for (const name of ["vehicles:getRelations", "vehicles:getReservationHistory", "vehicles:getPricingHistory", "deposits:listByVehicle", "vehicles:getLandedCosts"])
    state.answers[name] = undefined;
  const { rerender } = render(page());
  const rows = ["Who asked about it", "Reservation and deposit", "Costs", "Repairs and tasks", "What happened to it"];
  rows.forEach(openRow);
  const none = /\bNo \w+.* (is|are) recorded|No reservation was found|Nobody|Not held|no tasks/;
  expect(text()).not.toMatch(none);
  for (const name of ["vehicles:getRelations", "vehicles:getReservationHistory", "vehicles:getPricingHistory", "deposits:listByVehicle"]) state.answers[name] = new Error("down");
  rerender(page());
  expect(text()).not.toMatch(none);
  expect(screen.getAllByText("Could not load this part.").length).toBeGreaterThanOrEqual(5);
});

/** The browser tells a row that it was opened only after the press, so its form comes a moment later. */
const customerField = () => screen.findByLabelText<HTMLSelectElement>(dictionaries.en.SelectCustomer);
async function reserve() {
  fireEvent.change(await customerField(), { target: { value: "cust1" } });
  await act(async () => press("Create Reservation"));
}

test("a reservation that got no answer is sent under the same key, also after another car was looked at", async () => {
  state.reply = () => { throw new Error("no answer"); };
  const { rerender } = render(page());
  press("Reserve it for a customer");
  await reserve();
  state.answers["vehicleLinks:getSupplierTarget"] = car({ _id: "car2" });
  state.link = { vehicleId: "car2" };
  rerender(page("car2"));
  press("Reserve it for a customer");
  expect((await customerField()).value).toBe("");
  await reserve();
  state.answers["vehicleLinks:getSupplierTarget"] = car();
  state.link = { vehicleId: "car1" };
  rerender(page());
  press("Reserve it for a customer");
  expect((await customerField()).value).toBe("cust1");
  await act(async () => press("Create Reservation"));
  const [first, other, again] = sentAs("vehicles:createReservation").map(({ args }) => args);
  expect(again).toEqual(first);
  expect(other.idempotencyKey).not.toBe(first.idempotencyKey);
});

test("a deposit is taken only by someone who may, with a way of paying that was chosen", async () => {
  render(page());
  press("Reserve it for a customer");
  fireEvent.change(await customerField(), { target: { value: "cust1" } });
  fireEvent.change(screen.getByLabelText("Deposit Amount"), { target: { value: "500" } });
  expect((button("Create Reservation") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(within(openRow("Reservation and deposit")).getByRole("combobox", { name: /method/i }), { target: { value: "CASH" } });
  await act(async () => press("Create Reservation"));
  expect(sentAs("vehicles:createReservation")[0]!.args).toMatchObject({ orgId: "org1", vehicleId: "car1", customerId: "cust1", depositAmount: 500, depositMethod: "CASH", depositBankAccountId: undefined });
  cleanup();
  state.permissions = MANAGER.filter((one) => one !== "confirm:finance_disbursement");
  render(page());
  press("Reserve it for a customer");
  fireEvent.change(await screen.findByLabelText("Deposit Amount"), { target: { value: "500" } });
  expect(screen.getByTestId("reservation-deposit-needs-manager")).toBeTruthy();
});

test("the panel's button opens the reservation row and moves the keyboard there", () => {
  render(page());
  press("Reserve it for a customer");
  expect(document.activeElement?.textContent).toContain("Reservation and deposit");
  expect((document.activeElement?.parentElement as HTMLDetailsElement).open).toBe(true);
});

test("a reservation is released by whoever may change the car; one that came from a deposit is not", async () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = [hold(), hold({ _id: "dep1", origin: "DEPOSIT" })];
  render(page());
  openRow("Reservation and deposit");
  expect(screen.getAllByRole("button", { name: "Release Reservation" })).toHaveLength(1);
  await act(async () => press("Release Reservation"));
  expect(sentAs("vehicles:releaseReservation")[0]!.args).toEqual({ orgId: "org1", reservationId: "hold1" });
});

test("a refund that got no answer goes again under the same key after another car, and is released only by an approver", async () => {
  state.reply = () => { throw new Error("Connection lost"); };
  state.answers["deposits:listByVehicle"] = [deposit()];
  const { rerender } = render(page());
  const refund = async () => {
    const row = openRow("Reservation and deposit");
    const methods = within(row).getAllByRole("combobox").filter((one) => within(one).queryByRole("option", { name: "Cash" }));
    fireEvent.change(methods[0]!, { target: { value: "CASH" } });
    await act(async () => press(/refund/i, row));
  };
  await refund();
  state.answers["vehicleLinks:getSupplierTarget"] = car({ _id: "car2" });
  state.answers["deposits:listByVehicle"] = [];
  rerender(page("car2"));
  state.answers["vehicleLinks:getSupplierTarget"] = car();
  state.answers["deposits:listByVehicle"] = [deposit()];
  rerender(page());
  await refund();
  const [first, again] = sentAs("deposits:release").map(({ args }) => args);
  expect(first).toMatchObject({ orgId: "org1", depositId: "dep1", resolution: "REFUNDED", refundMethod: "CASH" });
  expect(again).toEqual(first);
  state.permissions = MANAGER.filter((one) => one !== "approve:requests");
  rerender(page());
  expect(button(/refund/i)).toBeNull();
});

test("typed costs stay when the car's read fails, and are not sent over costs someone else saved", async () => {
  state.answers["vehicles:getLandedCosts"] = { items: [{ label: "Customs", amount: 0, paymentMethod: "CASH" }] };
  const { rerender } = render(page());
  openRow("Costs");
  press("Add Item");
  fireEvent.change(screen.getAllByLabelText("Item")[1]!, { target: { value: "Shipping" } });
  state.answers["vehicleLinks:getSupplierTarget"] = new Error("down");
  rerender(page());
  expect(screen.getByRole("alert").textContent).toContain("Could not load this car.");
  state.answers["vehicleLinks:getSupplierTarget"] = car();
  rerender(page());
  openRow("Costs");
  expect((screen.getAllByLabelText("Item")[1] as HTMLInputElement).value).toBe("Shipping");
  state.answers["vehicles:getLandedCosts"] = { items: [{ label: "Insurance", amount: 0, paymentMethod: "CASH" }] };
  rerender(page());
  expect(text()).toContain("Someone saved other costs meanwhile");
  expect((button("Save Landed Cost") as HTMLButtonElement).disabled).toBe(true);
  press("Show what is saved now");
  expect((screen.getByLabelText("Item") as HTMLInputElement).value).toBe("Insurance");
  press("Add Item");
  fireEvent.change(screen.getAllByLabelText("Item")[1]!, { target: { value: "Shipping" } });
  await act(async () => press("Save Landed Cost"));
  expect(sentAs("vehicles:upsertLandedCosts").map(({ args }) => args)).toEqual([
    { orgId: "org1", vehicleId: "car1", items: [{ label: "Insurance", amount: 0, paymentMethod: "CASH" }, { label: "Shipping", amount: 0, paymentMethod: "CASH" }] },
  ]);
});

test("a status is not changed when the car moved while the window was open", async () => {
  const { rerender } = render(page());
  press("Change the status");
  fireEvent.change(within(screen.getByRole("dialog")).getByRole("combobox"), { target: { value: "IN_REPAIR" } });
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "IN_INSPECTION" });
  rerender(page());
  const save = () => act(async () => { fireEvent.submit(screen.getByRole("dialog").querySelector("form")!); });
  await save();
  expect(sentAs("vehicles:update")).toEqual([]);
  expect(state.said).toEqual([dictionaries.en.CarMoved]);
  await save();
  expect(sentAs("vehicles:update").map(({ args }) => args)).toEqual([{ orgId: "org1", vehicleId: "car1", status: "IN_REPAIR" }]);
});

test("the window closes with nothing sent when the car was held meanwhile, and a held or sold car offers neither", async () => {
  const { rerender } = render(page());
  press("Change the status");
  const choices = [...within(screen.getByRole("dialog")).getByRole("combobox").querySelectorAll("option")].map(({ value }) => value);
  expect(choices).not.toContain("RESERVED");
  expect(choices).not.toContain("SOLD");
  fireEvent.change(within(screen.getByRole("dialog")).getByRole("combobox"), { target: { value: "IN_REPAIR" } });
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  rerender(page());
  await act(async () => { fireEvent.submit(screen.getByRole("dialog").querySelector("form")!); });
  expect(sentAs("vehicles:update")).toEqual([]);
  expect(screen.queryByRole("dialog")).toBeNull();
  for (const status of ["RESERVED", "SOLD"]) {
    state.answers["vehicleLinks:getSupplierTarget"] = car({ status });
    rerender(page());
    expect(button("Edit")).toBeTruthy();
    expect(button("Change the status")).toBeNull();
    expect(button("Move to the archive")).toBeNull();
  }
});

test("archiving goes back to the list, and 'not found' is not shown on the way", async () => {
  state.reply = () => { state.answers["vehicleLinks:getSupplierTarget"] = null; };
  const { rerender } = render(page());
  press("Move to the archive");
  await act(async () => { fireEvent.submit(screen.getByRole("dialog").querySelector("form")!); });
  rerender(page());
  expect(sentAs("vehicles:softDelete")[0]!.args).toEqual({ orgId: "org1", vehicleId: "car1" });
  expect(state.went).toEqual(["/org1/vehicles"]);
  expect(text()).not.toContain("This car is not here");
});

test("a dialog closes when the permission behind it is taken away", () => {
  state.answers["vehicles:getRelations"] = relations({ workOrders: [order()] });
  const { rerender } = render(page());
  openRow("Costs");
  press("Correct purchase cost");
  expect(state.told.cost).toMatchObject({ open: true });
  state.permissions = MANAGER.filter((one) => one !== "manage:finance");
  state.told = {};
  rerender(page());
  expect(state.told.cost).toBeUndefined();
  openRow("Repairs and tasks");
  press(/^Open: /);
  expect(state.told.order).toMatchObject({ open: true, workOrder: { _id: "wo1" } });
  state.answers["vehicles:getRelations"] = relations({ workOrders: [order({ totalCost: undefined })] });
  rerender(page());
  expect(state.told.order).toMatchObject({ open: false, workOrder: null });
});

test("someone who may only look has no button that changes anything", () => {
  state.permissions = INFO;
  state.answers["vehicleLinks:getSupplierTarget"] = carWithoutCost();
  render(page());
  openRow("Reservation and deposit");
  for (const name of ["Edit", "Change the status", "Move to the archive", "Reserve it for a customer", "Create Reservation", "Ask for a change"]) expect(button(name)).toBeNull();
  expect(link("Make a quote")).toBeUndefined();
});

test("the count of customers says 'or more' when the server may have left some out", () => {
  const leads = Array.from({ length: 50 }, (_, index) => ({ _id: `l${index}`, _creationTime: NOW, stage: "NEW", customerName: "A" }));
  state.answers["vehicles:getRelations"] = relations({ leads });
  render(page());
  expect(text()).toContain("50 times or more");
});

test("what was picked from a list is read in Arabic, and what someone typed stays as it was", () => {
  state.locale = "ar";
  state.answers["vehicleLinks:getSupplierTarget"] = car({ transmission: "Automatic", fuelType: "Diesel" });
  state.answers["vehicles:getRelations"] = relations({
    leads: [{ _id: "l", _creationTime: NOW, stage: "NEW", customerName: "A", source: "Walk-in" }],
    expenses: ["MAINTENANCE", "Tinting"].map((category) => ({ _id: category, title: "Bill", status: "PAID", date: NOW, category, amount: 5 })),
  });
  render(page());
  for (const row of [dictionaries.ar.CarRowAsked, dictionaries.ar.CarRowCosts, dictionaries.ar.CarRowDetails]) openRow(row);
  for (const word of ["زيارة مباشرة", "صيانة", "Tinting", "أوتوماتيك", "ديزل"]) expect(text()).toContain(word);
  expect(text()).not.toMatch(/Walk-in|MAINTENANCE|Automatic|Diesel/);
});

test("the Arabic page speaks Arabic and points back the other way", () => {
  state.locale = "ar";
  render(page());
  expect(panel()).toContain("معروضة للبيع");
  expect(screen.getByRole("link", { name: "السيارات" }).textContent).toContain("→");
});
