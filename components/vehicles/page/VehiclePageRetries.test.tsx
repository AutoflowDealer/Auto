/** What must survive on the page of one car: attempts without an answer, typing, and what a person may no longer see. */
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { CarAttempts } from "./CarAttempts";
import { VehiclePage } from "./VehiclePage";

const NOW = Date.UTC(2026, 11, 22, 7);
const DAY = 86_400_000;
const en = dictionaries.en;
const INFO = ["view:vehicles", "view:vehicle_info", "view:vehicle_leads", "view:vehicle_test_drives", "view:vehicle_tasks", "view:vehicle_work_orders", "view:vehicle_expenses"];
const MANAGER = [
  ...INFO, "view:settings", "edit:vehicles", "delete:vehicles", "create:vehicles", "view:cost_price", "view:customers", "view:users", "view:sales",
  "manage:test_drives", "create:sales", "edit:sales", "approve:requests", "confirm:finance_disbursement",
];
const SELLER = [...INFO, "edit:vehicles:request", "view:customers"];

type Args = Record<string, unknown>;
const state = vi.hoisted(() => ({
  permissions: [] as string[],
  answers: {} as Record<string, unknown>,
  /** Every read that was really asked for. */
  asked: [] as { name: string; args: Record<string, unknown> }[],
  sent: [] as { name: string; args: Record<string, unknown> }[],
  reply: (() => undefined) as (name: string) => unknown,
  said: [] as string[],
  went: [] as string[],
  link: { vehicleId: "car1" } as { vehicleId?: string },
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    state.asked.push({ name: getFunctionName(ref), args });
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
    usePaginatedQuery: (ref: never, args: never) => ({ results: read(ref, args)?.page ?? [], status: "Exhausted", loadMore: () => {} }),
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
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: keyof typeof dictionaries.en) => dictionaries.en[key] ?? key }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (text: string) => state.said.push(text), error: (text: string) => state.said.push(text) },
}));
vi.mock("@/components/vehicles/VehicleDialog", () => ({ VehicleDialog: () => null }));
vi.mock("@/components/vehicles/VehicleHistoryDialog", () => ({ VehicleHistoryDialog: () => null }));
vi.mock("@/components/vehicles/CorrectAcquisitionCostDialog", () => ({ CorrectAcquisitionCostDialog: () => null }));
vi.mock("@/components/vehicles/VehicleMarketingTab", () => ({ VehicleMarketingTab: () => null }));
vi.mock("@/components/vehicles/VehicleValuationsTab", () => ({ VehicleValuationsTab: () => null }));
/** The browser's own select, which a test can change without a real pointer. */
vi.mock("@/components/ui/select", () => ({
  Select: ({ value, onValueChange, disabled, children }: { value?: string; onValueChange: (value: string) => void; disabled?: boolean; children: ReactNode }) => (
    <select value={value ?? ""} disabled={disabled} onChange={(event) => onValueChange(event.target.value)}>
      <option value="" />
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => (
    <option value={value} label={value}>
      {children}
    </option>
  ),
}));

const car = (more: object = {}) => ({
  _id: "car1", _creationTime: NOW - 10 * DAY, orgId: "org1", make: "Kia", model: "Cerato", year: 2021, status: "AVAILABLE",
  sourceType: "STOCK", sellingPrice: 14_500, purchasePrice: 7_123, vin: "VIN1", imageUrls: [], ...more,
});
/** The same object for every read, as Convex answers: the page compares it with the one it had. */
const cars: Readonly<Record<string, unknown>> = { car1: car(), car2: car({ _id: "car2" }) };
const relations = (more: object = {}) => ({ sales: [], leads: [], expenses: [], tasks: [], testDrives: [], workOrders: [], ...more });
const deposit = (more: object = {}) => ({ _id: "dep1", _creationTime: NOW - DAY, orgId: "org1", amount: 500, status: "HELD", releaseCount: 0, ...more });
const order = (more: object = {}) => ({
  _id: "wo1", _creationTime: NOW, title: "Brakes", status: "OPEN", totalCost: 93,
  tasks: [{ id: "t1", description: "Pads", partsCost: 93, laborCost: 0, completed: false }], ...more,
});
const drive = (more: object = {}) => ({ _id: "drive1", _creationTime: NOW, startTime: NOW - DAY, customerId: "cust1", customerName: "Rami Saleh", salespersonId: "user1", salespersonName: "Dana", ...more });
const filled = (count: number, row: (index: number) => object) => Array.from({ length: count }, (_, index) => ({ _id: `row${index}`, _creationTime: NOW, ...row(index) }));

const text = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, "");
const panel = () => document.getElementById("car-now")!.closest("section")!.textContent!;
const button = (name: string | RegExp) => screen.queryByRole("button", { name }) as HTMLButtonElement | null;
const press = (name: string | RegExp, inside: HTMLElement = document.body) => fireEvent.click(within(inside).getByRole("button", { name }));
const dialog = () => screen.getByRole("dialog");
const submit = () => act(async () => { fireEvent.submit(dialog().querySelector("form")!); });
const sentAs = (name: string): Args[] => state.sent.filter((one) => one.name === name).map(({ args }) => args);
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
/** The select that offers `value`, in the order they stand. */
const choices = (value: string, inside: HTMLElement = document.body) =>
  [...inside.querySelectorAll("select")].filter((one) => [...one.options].some((option) => option.value === value));

function openRow(title: string) {
  const row = [...document.querySelectorAll("details")].find((one) => one.querySelector("summary")!.textContent!.includes(title));
  if (!row) throw new Error(`no row ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
const page = () => (
  <CarAttempts>
    <VehiclePage linkValue={state.link.vehicleId!} />
  </CarAttempts>
);
/** Goes to the page of a car, as the router does: what is under the layout is made again. */
function goTo(rerender: (ui: ReactNode) => void, id: string) {
  state.link = { vehicleId: id };
  rerender(page());
}
/** An answer that is given by hand. */
function pending() {
  let answer = () => {};
  const promise = new Promise<void>((resolve) => { answer = resolve; });
  return { promise, answer: () => act(async () => { answer(); await promise; }) };
}
const noAnswer = () => { throw new Error("Connection lost"); };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(state, {
    permissions: MANAGER, asked: [], sent: [], said: [], went: [], link: { vehicleId: "car1" }, reply: () => undefined,
    answers: {
      "memberships:getMyMembership": () => ({ userId: "me", permissions: state.permissions, isSystemOwnerRole: false }),
      "orgSettings:get": { timezone: "Asia/Amman", currency: "JOD", reservationHoldDays: 3 },
      "vehicleLinks:getSupplierTarget": () => cars[state.link.vehicleId!],
      "vehicleStock:rows": { cars: [], notRead: [], waitingComplete: true },
      "vehicles:getRelations": relations(),
      "vehicles:getReservationHistory": [],
      "vehicles:getPricingHistory": [],
      "vehicles:getLandedCosts": null,
      "deposits:listByVehicle": (args: Args) => (args.vehicleId === "car1" ? [deposit()] : []),
      "deposits:listReceiptBankOptions": { banks: [{ _id: "bank1", name: "Arab Bank", currency: "JOD" }], truncated: false },
      "deposits:listRefundBankOptions": { banks: [{ _id: "bank1", name: "Arab Bank", currency: "JOD" }], truncated: false },
      "customers:list": { page: [{ _id: "cust1", firstName: "Rami", lastName: "Saleh" }], isDone: true, continueCursor: "" },
      "memberships:list": { page: [{ userId: "user1", userName: "Dana" }] },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("an open work order closes, and its amounts go, as soon as the cost permission is taken away", () => {
  state.answers["vehicles:getRelations"] = relations({ workOrders: [order()] });
  const { rerender } = render(page());
  openRow(en.CarRowRepairs);
  press(/^Open: /);
  expect(dialog().textContent).toContain("93.00 JOD");
  // The rows are still the ones that were sent before.
  state.permissions = MANAGER.filter((one) => one !== "view:cost_price");
  rerender(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(text()).toContain("Brakes");
  expect(text()).not.toContain("93");
  expect(button(/^Open: /)).toBeNull();
});

test("nothing is asked for that the server would refuse this person", () => {
  state.permissions = ["view:vehicles", "edit:vehicles", "view:customers"];
  render(page());
  openRow(en.CarRowHold);
  const asked = state.asked.map(({ name }) => name);
  for (const name of ["orgSettings:get", "vehicles:getRelations", "vehicles:getReservationHistory", "vehicles:getPricingHistory"]) expect(asked).not.toContain(name);
  expect(asked).toContain("deposits:listByVehicle");
  expect(button(en.CreateReservation)).toBeNull();
  expect(button(en.Forfeit)).toBeNull();
  expect(text()).not.toContain(en.CarHolds);
});

test("an amount has the currency saved with it, and none when the dealership's is not known", () => {
  state.permissions = MANAGER.filter((one) => one !== "view:settings");
  state.answers["orgSettings:get"] = null;
  state.answers["deposits:listByVehicle"] = [deposit({ currency: "USD" }), deposit({ _id: "dep2", amount: 77 })];
  render(page());
  const row = openRow(en.CarRowHold);
  expect(text()).toContain("14,500");
  expect(row.textContent).toContain("USD");
  expect(row.textContent).toContain("77");
  expect(text()).not.toContain("JOD");
  type(choices("CARD", row)[0]!, "CARD");
  expect(state.asked.filter(({ name }) => name === "deposits:listRefundBankOptions").at(-1)?.args).toEqual({ orgId: "org1", currency: "USD" });
});

/** Fills the reservation of the car on the screen, with a deposit by card. */
function fillReservation() {
  press(en.CarReserve);
  const row = openRow(en.CarRowHold);
  type(within(row).getByLabelText(en.SelectCustomer), "cust1");
  type(within(row).getByLabelText(en.DepositAmount), "500");
  type(choices("CARD", row)[0]!, "CARD");
  type(choices("bank1", row)[0]!, "bank1");
}

test("a reservation without an answer goes again exactly as it was, after another car, a failed read and a second press of the button", async () => {
  state.reply = noAnswer;
  state.answers["deposits:listByVehicle"] = [];
  const { rerender } = render(page());
  fillReservation();
  await act(async () => press(en.CreateReservation));
  press(en.CarReserve);
  expect(button(en.CreateReservation)!.disabled).toBe(false);
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  const found = state.answers["vehicleLinks:getSupplierTarget"];
  state.answers["vehicleLinks:getSupplierTarget"] = new Error("down");
  rerender(page());
  expect(text()).toContain(en.CarFailed);
  state.answers["vehicleLinks:getSupplierTarget"] = found;
  rerender(page());
  press(en.CarReserve);
  openRow(en.CarRowHold);
  await act(async () => press(en.CreateReservation));
  const [first, again, ...more] = sentAs("vehicles:createReservation");
  expect(first).toMatchObject({ customerId: "cust1", depositAmount: 500, depositMethod: "CARD", depositBankAccountId: "bank1" });
  expect(again).toEqual(first);
  expect(more).toEqual([]);
});

test("a reservation that is being sent cannot be pressed again by going to another car and back", async () => {
  const { promise, answer } = pending();
  state.reply = () => promise;
  state.answers["deposits:listByVehicle"] = [];
  const { rerender } = render(page());
  fillReservation();
  await act(async () => press(en.CreateReservation));
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  press(en.CarReserve);
  openRow(en.CarRowHold);
  expect(button(en.CreateReservation)!.disabled).toBe(true);
  await answer();
  expect(sentAs("vehicles:createReservation")).toHaveLength(1);
});

test("a payout holds its own deposit's buttons only, also after another car", async () => {
  const { promise, answer } = pending();
  state.reply = () => promise;
  state.answers["deposits:listByVehicle"] = (args: Args) => (args.vehicleId === "car1" ? [deposit(), deposit({ _id: "dep2", amount: 77 })] : []);
  const { rerender } = render(page());
  const buttons = () => within(openRow(en.CarRowHold)).getAllByRole("button", { name: en.Forfeit }) as HTMLButtonElement[];
  const [firstForfeit] = buttons();
  await act(async () => { fireEvent.click(firstForfeit!); });
  expect(buttons().map(({ disabled }) => disabled)).toEqual([true, false]);
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  expect(buttons().map(({ disabled }) => disabled)).toEqual([true, false]);
  await answer();
  expect(buttons().map(({ disabled }) => disabled)).toEqual([false, false]);
  expect(sentAs("deposits:release")).toHaveLength(1);
});

test.each([en.PayoutUnconfirmedRetry, en.PayoutUnconfirmedDismiss])("a payout nobody confirmed can still be settled after the deposit has left: %s", async (words) => {
  state.reply = noAnswer;
  const { rerender } = render(page());
  const row = openRow(en.CarRowHold);
  type(choices("CARD", row)[0]!, "CARD");
  type(choices("bank1", row)[0]!, "bank1");
  await act(async () => press(en.Refund, row));
  // Another decision is not sent while nobody knows what became of the first.
  await act(async () => press(en.Forfeit, row));
  expect(sentAs("deposits:release")).toHaveLength(1);
  state.answers["deposits:listByVehicle"] = (args: Args) => (args.vehicleId === "car1" ? [deposit({ status: "REFUNDED" })] : []);
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  openRow(en.CarRowHold);
  expect(button(en.Refund)).toBeNull();
  state.reply = () => undefined;
  await act(async () => press(words));
  expect(button(words)).toBeNull();
  const [first, ...again] = sentAs("deposits:release");
  expect(first).toMatchObject({ depositId: "dep1", resolution: "REFUNDED", refundMethod: "CARD", bankAccountId: "bank1" });
  expect(again).toEqual(words === en.PayoutUnconfirmedRetry ? [first] : []);
});

test("the note of a status request stays with its own car, and pressing again while it is sent asks once", async () => {
  state.permissions = SELLER;
  state.reply = noAnswer;
  const { rerender } = render(page());
  const note = () => within(dialog()).getByRole("textbox") as HTMLTextAreaElement;
  press(en.LotAskStatusAction);
  type(within(dialog()).getByRole("combobox"), "IN_REPAIR");
  type(note(), "The gearbox knocks");
  await submit();
  goTo(rerender, "car2");
  press(en.LotAskStatusAction);
  expect(note().value).toBe("");
  goTo(rerender, "car1");
  press(en.LotAskStatusAction);
  expect(note().value).toBe("The gearbox knocks");
  const { promise, answer } = pending();
  state.reply = () => promise;
  await submit();
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  press(en.LotAskStatusAction);
  await submit();
  expect(state.said.at(-1)).toBe(en.CarStillSending);
  await answer();
  const sent = sentAs("vehicleRequests:create");
  expect(sent).toHaveLength(2);
  expect(sent[1]).toEqual({ orgId: "org1", vehicleId: "car1", requestedStatus: "IN_REPAIR", notes: "The gearbox knocks" });
});

test.each(["customers:list", "memberships:list"])("a retained drive waits for its %s choice to be visible again", async query => {
  const { rerender } = render(page());
  const open = () => {
    openRow(en.CarRowAsked);
    press(en.LogTestDrive);
  };
  open();
  for (const [index, name] of ["Rami Saleh", "Dana"].entries()) {
    fireEvent.click(within(dialog()).getAllByRole("combobox")[index]!);
    fireEvent.click(within(dialog()).getByRole("option", { name }));
  }
  type(dialog().querySelector("textarea")!, "Keep this note");
  goTo(rerender, "car2");
  const original = state.answers[query];
  state.answers[query] = { page: [] };
  goTo(rerender, "car1");
  open();
  await submit();
  expect(sentAs("test_drives:create")).toHaveLength(0);
  expect(within(dialog()).getByRole("button", { name: en.StartDrive })).toHaveProperty("disabled", true);
  expect(within(dialog()).getByText(en.DrivePickerRestore)).toBeTruthy();
  state.answers[query] = original;
  rerender(page());
  expect(dialog().querySelector("textarea")!.value).toBe("Keep this note");
  await submit();
  expect(sentAs("test_drives:create")).toEqual([expect.objectContaining({
    vehicleId: "car1", customerId: "cust1", salespersonId: "user1", notes: "Keep this note",
  })]);
});

test("a test drive that is being written stays with its own car, and is recorded once", async () => {
  const { rerender } = render(page());
  const openForm = () => {
    openRow(en.CarRowAsked);
    press(en.LogTestDrive);
  };
  const notes = () => dialog().querySelector("textarea")!;
  openForm();
  for (const [index, name] of ["Rami Saleh", "Dana"].entries()) {
    fireEvent.click(within(dialog()).getAllByRole("combobox")[index]!);
    fireEvent.click(within(dialog()).getByRole("option", { name }));
  }
  type(notes(), "Wants the highway");
  goTo(rerender, "car2");
  openForm();
  expect(notes().value).toBe("");
  goTo(rerender, "car1");
  openForm();
  expect(notes().value).toBe("Wants the highway");
  const { promise, answer } = pending();
  state.reply = () => promise;
  await submit();
  await waitFor(() => expect(sentAs("test_drives:create")).toHaveLength(1));
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  openForm();
  await submit();
  await answer();
  expect(sentAs("test_drives:create")).toEqual([expect.objectContaining({ vehicleId: "car1", customerId: "cust1", salespersonId: "user1", notes: "Wants the highway" })]);
});

test("a new work order without an answer goes again under its own car's key, and another car gets another", async () => {
  state.reply = noAnswer;
  const { rerender } = render(page());
  const openForm = () => {
    openRow(en.CarRowRepairs);
    press(en.NewWorkOrder);
  };
  const title = () => within(dialog()).getByPlaceholderText(/Brake Replacement/) as HTMLInputElement;
  const fill = (words: string) => {
    type(title(), words);
    type(within(dialog()).getByPlaceholderText(/Front brake pads/), "Work");
  };
  const sent = async (count: number) => {
    await submit();
    await waitFor(() => expect(sentAs("workOrders:create")).toHaveLength(count));
  };
  openForm();
  fill("Gearbox");
  await sent(1);
  goTo(rerender, "car2");
  openForm();
  expect(title().value).toBe("");
  fill("Glass");
  await sent(2);
  goTo(rerender, "car1");
  openForm();
  expect(title().value).toBe("Gearbox");
  await sent(3);
  const [first, other, again] = sentAs("workOrders:create");
  expect(again).toEqual(first);
  expect(other).toMatchObject({ vehicleId: "car2", title: "Glass" });
  expect(other!.idempotencyKey).not.toBe(first!.idempotencyKey);
});

test("a test drive is finished only while the newest row says that the car is out", async () => {
  state.answers["vehicles:getRelations"] = relations({ testDrives: [drive()] });
  const { rerender } = render(page());
  openRow(en.CarRowAsked);
  press(en.CompleteDrive);
  state.answers["vehicles:getRelations"] = new Error("down");
  rerender(page());
  await submit();
  await waitFor(() => expect(state.said).toEqual([en.CarNotChecked]));
  state.answers["vehicles:getRelations"] = relations({ testDrives: [drive({ endTime: NOW })] });
  rerender(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(button(en.CompleteDrive)).toBeNull();
  expect(sentAs("test_drives:complete")).toEqual([]);
});

test.each([
  [en.LotStatusAction, "vehicles:update"],
  [en.LotArchive, "vehicles:softDelete"],
])("%s sends nothing while the car could not be read", async (words, change) => {
  const { rerender } = render(page());
  press(words);
  const select = within(dialog()).queryByRole("combobox");
  if (select) type(select, "IN_REPAIR");
  state.answers["vehicleLinks:getSupplierTarget"] = new Error("down");
  rerender(page());
  await submit();
  expect(sentAs(change)).toEqual([]);
  expect(state.said).toEqual([en.CarNotChecked]);
});

test("an archive that is answered once another car is open leaves that page alone", async () => {
  const { promise, answer } = pending();
  state.reply = () => promise;
  const { rerender } = render(page());
  press(en.LotArchive);
  await submit();
  goTo(rerender, "car2");
  await answer();
  expect(sentAs("vehicles:softDelete")).toEqual([{ orgId: "org1", vehicleId: "car1" }]);
  expect(state.went).toEqual([]);
});

test("a full list says that it may miss some, and nothing is counted or called none from it", () => {
  state.answers["deposits:listByVehicle"] = [];
  state.answers["vehicles:getReservationHistory"] = filled(100, () => ({ origin: "RESERVATION", status: "RELEASED", reservedAt: NOW, customerName: "A" }));
  state.answers["vehicles:getRelations"] = relations({
    tasks: filled(200, () => ({ title: "Wash", status: "PENDING", dueDate: NOW })),
    expenses: filled(200, () => ({ title: "Bill", status: "PAID", date: NOW, category: "OTHER", amount: 1 })),
  });
  render(page());
  const hold = openRow(en.CarRowHold);
  expect(hold.textContent).toContain(en.CarNewestShown);
  const repairs = openRow(en.CarRowRepairs);
  expect(repairs.textContent).toContain(en.CarNotAllShown);
  expect(repairs.querySelector("summary")!.textContent).not.toMatch(/\d/);
  const costs = openRow(en.CarRowCosts);
  expect(costs.textContent).toContain(en.CarNotAllShown);
  expect(costs.textContent!.replace(/[\u2066-\u2069]/g, "")).not.toMatch(/\b200\b/);
});

const reservation = (more: object = {}) => ({ _id: "hold1", _creationTime: NOW, origin: "RESERVATION", status: "ACTIVE", customerName: "Omar Haddad", reservedAt: NOW - DAY, ...more });

test.each([0, 1, 100])("a list of %i holds that are over does not prove that nobody holds the car: only its status says so", (count) => {
  state.answers["vehicles:getReservationHistory"] = filled(count, () => ({ origin: "RESERVATION", status: "RELEASED", reservedAt: NOW, customerName: "Omar" }));
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  const { rerender } = render(page());
  expect(panel()).toContain("Could not check who it is held for.");
  expect(panel()).not.toContain("Omar");
  const summary = () => openRow(en.CarRowHold).querySelector("summary")!.textContent;
  expect(summary()).toContain(en.CarHeldNow);
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "IN_REPAIR" });
  rerender(page());
  expect(summary()).toContain("Could not check if it is held");
  expect(text()).not.toContain("It has never been reserved.");
  state.answers["vehicleLinks:getSupplierTarget"] = car();
  rerender(page());
  expect(summary()).toContain(en.CarNotHeld);
});

test.each([
  ["a deposit", { origin: "DEPOSIT" }],
  ["a reservation without a date", {}],
  ["a reservation that still runs", { expiresAt: NOW + DAY }],
])("a car with a reservation that ended is still held by %s", (_, live) => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = [reservation({ expiresAt: NOW - DAY }), reservation({ _id: "hold2", customerName: "Lina Aziz", ...live })];
  render(page());
  const now = panel().replace(/[\u2066-\u2069]/g, "");
  expect(now).toContain("held for Lina Aziz");
  expect(now).toContain("but the car is still held.");
  expect(now).not.toContain("before you sell it");
});

test("a reservation that ended, alone in the list, does not send anyone to sell the car: another hold may be missing", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "RESERVED" });
  state.answers["vehicles:getReservationHistory"] = [reservation({ expiresAt: NOW - DAY })];
  render(page());
  const now = panel().replace(/[\u2066-\u2069]/g, "");
  expect(now).toContain("Check what holds it before you sell it");
  expect(now).not.toContain("or sell it");
});

test("reserving is offered only to someone who gets the form", async () => {
  state.permissions = ["view:vehicles", "edit:vehicles", "view:customers"];
  const { rerender } = render(page());
  expect(button(en.CarReserve)).toBeNull();
  state.permissions = [...state.permissions, "view:vehicle_info"];
  rerender(page());
  press(en.CarReserve);
  expect(await screen.findByRole("button", { name: en.CreateReservation })).toBeTruthy();
});

test("a payout nobody confirmed has no buttons once the approval right is taken away, and is not forgotten", async () => {
  state.reply = noAnswer;
  const { rerender } = render(page());
  const row = openRow(en.CarRowHold);
  await act(async () => press(en.Forfeit, row));
  // The notice comes up when a different decision is tried while the first has no answer.
  type(choices("CARD", row)[0]!, "CARD");
  type(choices("bank1", row)[0]!, "bank1");
  await act(async () => press(en.Refund, row));
  expect(button(en.PayoutUnconfirmedRetry)).toBeTruthy();
  state.permissions = MANAGER.filter((one) => one !== "approve:requests");
  rerender(page());
  expect(button(en.PayoutUnconfirmedRetry)).toBeNull();
  expect(button(en.PayoutUnconfirmedDismiss)).toBeNull();
  expect(row.textContent).toContain("Nobody knows yet if the last payout of this deposit went through.");
  state.permissions = MANAGER;
  rerender(page());
  expect(button(en.PayoutUnconfirmedRetry)).toBeTruthy();
});

test("an archive that is being sent is not sent again by going to another car and back", async () => {
  const { promise, answer } = pending();
  state.reply = () => promise;
  const { rerender } = render(page());
  press(en.LotArchive);
  await submit();
  goTo(rerender, "car2");
  goTo(rerender, "car1");
  press(en.LotArchive);
  await submit();
  expect(state.said).toEqual([en.CarStillSending]);
  await answer();
  expect(sentAs("vehicles:softDelete")).toHaveLength(1);
});

test("the button on a car in repair is named after the choice it opens", () => {
  state.answers["vehicleLinks:getSupplierTarget"] = car({ status: "IN_REPAIR" });
  render(page());
  press("Choose its new status");
  expect(within(dialog()).getByRole("combobox")).toBeTruthy();
});

test.each(["view:vehicle_tasks", "view:vehicle_test_drives"])("%s without view:vehicle_info still shows a held deposit, with its actions for an approver", (permission) => {
  state.permissions = ["view:vehicles", permission, "approve:requests"];
  render(page());
  const row = openRow(en.CarRowHold);
  for (const name of [en.Refund, en.Forfeit]) expect(within(row).getByRole("button", { name })).toBeTruthy();
});

describe("the page of a car, by default role", () => {
  const plan = (socialInbox: boolean) => ({ planDetails: { gates: { socialInbox } } });
  const marketing = () => text().includes(en.CarRowMarketing);

  test.each(DEFAULT_ROLE_TEMPLATES.map(({ name, permissions }) => [name, permissions] as const))("%s can open it; advertising needs view:settings, and a test drive what the server accepts", (_, permissions) => {
    state.permissions = [...permissions];
    state.answers["subscriptions:getMySubscription"] = plan(true);
    state.answers["vehicles:getRelations"] = relations({ testDrives: [drive()] });
    render(page());
    openRow(en.CarRowAsked);
    expect(panel()).toContain("on sale");
    expect(marketing()).toBe(state.permissions.includes("view:settings"));
    expect(button(en.LogTestDrive) !== null).toBe(state.permissions.includes("manage:test_drives"));
    expect(button(en.CompleteDrive) !== null).toBe(state.permissions.includes("manage:test_drives"));
  });

  test.each([["a plan without it", plan(false)], ["a refused plan read", new Error("refused")]])("%s opens the car without advertising", (_, answer) => {
    state.answers["subscriptions:getMySubscription"] = answer;
    render(page());
    expect(panel()).toContain("on sale");
    expect(marketing()).toBe(false);
  });
});
