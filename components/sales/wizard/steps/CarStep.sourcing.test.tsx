/**
 * Step 1 while cars are being sourced (SCRUM-1255): replies that come late, or
 * two at once, and the total they must add up to. The rest is in `CarStep.test.tsx`.
 */
import { useEffect, useReducer } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { getDictionary, type TranslationKey } from "@/lib/i18n/dictionaries";
import { saleServer } from "@/test-utils/saleWizardServer";

vi.mock("convex/react", async () => (await import("@/test-utils/saleWizardServer")).convexReact);
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: TranslationKey) => getDictionary("en")[key] ?? key,
    isRtl: false,
    locale: "en",
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/suppliers/SupplierSelect", () => ({
  SupplierSelect: ({ onChange }: { onChange: (supplier: { id: string; displayName: string }) => void }) => (
    <button type="button" onClick={() => onChange({ id: "supplier_1", displayName: "Tariq Motors" })}>
      pick supplier
    </button>
  ),
}));

import { SourceCarForm } from "../components/SourceCarForm";
import { useSaleFacts } from "../hooks/useSaleFacts";
import { readiness } from "../readiness";
import { fromStored, saleDraftReducer, toStored } from "../saleDraft";
import type { WizardData } from "../types";
import { CarStep } from "./CarStep";

/** What would be saved, after every change. */
let held: WizardData;

function Step({ start }: { start: WizardData }) {
  const [draft, dispatch] = useReducer(saleDraftReducer, start, fromStored);
  const sale = { draft, payment: "INSTALLMENT" as const, customerId: null };
  const facts = useSaleFacts("org_1" as Id<"organizations">, sale, "none");
  useEffect(() => {
    held = toStored(draft);
  }, [draft]);
  return (
    <CarStep
      draft={draft}
      dispatch={dispatch}
      onAskingPrice={dispatch}
      payment="INSTALLMENT"
      verdicts={facts.verdicts}
      blocker={readiness(sale, facts).blockers[1]}
      seed={undefined}
      onSeedUsed={vi.fn()}
      onNext={vi.fn()}
      onLater={vi.fn()}
    />
  );
}

const EMPTY: WizardData = { vehicleId: "", vehiclePrice: 0, desiredProfit: 0, downPayment: 0, termMonths: 84 };
const step = (start: Partial<WizardData>) => <Step start={{ ...EMPTY, ...start }} />;
const words = (key: TranslationKey) => getDictionary("en")[key];
const button = (name: string | RegExp) => screen.getByRole<HTMLButtonElement>("button", { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
const price = (index = 0) =>
  document.querySelector<HTMLInputElement>(`input[name="vehiclePrice${index ? `-${index}` : ""}"]`)!;
const form = () => screen.queryByTestId("source-car-form");

const TWO = [
  { vehicleId: "car_1" as Id<"vehicles">, unitPrice: 30_000 },
  { vehicleId: "car_2" as Id<"vehicles">, unitPrice: 10_000 },
];
const EMPTY_ROW = { vehicleId: "" as Id<"vehicles">, unitPrice: 0 };
const removers = () => screen.getAllByRole<HTMLButtonElement>("button", { name: /^Remove: / });
const sumOfCars = () => held.vehicleItems?.reduce((sum, line) => sum + line.unitPrice, 0);

/** Every request waits; `done` answers the latest one. */
function pending() {
  let done: (id: string) => void = () => {};
  saleServer.mutations["vehicles:createSourced"] = () =>
    new Promise((resolve) => {
      done = resolve;
    });
  return (id: string) => act(async () => done(id));
}

/** Fills and submits one open source form; the reply stays pending. */
function send(open: HTMLElement, sellingPrice: string) {
  const scope = within(open);
  const write = (label: TranslationKey, value: string) =>
    fireEvent.change(scope.getByLabelText(new RegExp(`^${words(label)}`)), { target: { value } });
  write("Make", "Kia");
  write("Model", "K5");
  write("Color", "White");
  write("SupplierCostLabel", "8000");
  write("SellingPriceLabel", sellingPrice);
  fireEvent.click(scope.getByRole("button", { name: "pick supplier" }));
  fireEvent.click(scope.getByRole("button", { name: words("CreateAndSelectVehicle") }));
}

function addBySourcing(sellingPrice: string) {
  press(words("WizSourceCar"));
  send(form()!, sellingPrice);
}

beforeEach(() => {
  saleServer.reset();
  vi.stubGlobal("CSS", { escape: (value: string) => value });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("while a car is being sourced", () => {
  test("the submitted sale price cannot be edited while the request is pending", async () => {
    const done = pending();
    render(step({ vehicleItems: TWO }));
    addBySourcing("12000");
    const input = within(form()!).getByLabelText<HTMLInputElement>(new RegExp(`^${words("SellingPriceLabel")}`));
    expect(input.matches(":disabled")).toBe(true);
    await done("car_new");
    expect(held.vehicleItems?.find(({ vehicleId }) => vehicleId === "car_new")?.unitPrice).toBe(12_000);
  });

  test("rows cannot be added or removed while the request is in flight, the screen says why, and can afterwards", async () => {
    const done = pending();
    render(step({ vehicleItems: TWO }));
    expect(screen.queryByText(words("CreatingSourcingVehicle"))).toBeNull();
    addBySourcing("12000");
    expect(removers().map((remover) => remover.disabled)).toEqual([true, true]);
    expect(button(words("WizContinue")).disabled).toBe(true);
    expect(button(words("WizLater")).disabled).toBe(true);
    fireEvent.click(removers()[1]);
    expect(removers()).toHaveLength(2);

    // Closing the form does not end the request: the list is back, and picking from it would add a row.
    press(words("BackToList"));
    press(/Honda/);
    expect(held.vehicleItems).toHaveLength(2);
    press("Cancel");
    expect(button(words("WizAddCar")).disabled).toBe(true);
    expect(button(words("WizSourceCar")).disabled).toBe(true);
    expect(removers().map((remover) => remover.disabled)).toEqual([true, true]);
    expect(screen.getByRole("status").textContent).toBe(words("CreatingSourcingVehicle"));

    await done("car_new");
    expect(button(words("WizAddCar")).disabled).toBe(false);
    expect(button(words("WizSourceCar")).disabled).toBe(false);
    expect(button(words("WizContinue")).disabled).toBe(false);
    expect(button(words("WizLater")).disabled).toBe(false);
    expect(removers().map((remover) => remover.disabled)).toEqual([false, false]);
    expect(screen.queryByText(words("CreatingSourcingVehicle"))).toBeNull();
  });

  test("an empty row cannot be removed while a car is being sourced for it", async () => {
    const done = pending();
    render(step({ vehicleItems: [TWO[0], EMPTY_ROW] }));
    addBySourcing("12000");
    press(words("BackToList"));
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
    await done("car_new");
    expect(button("Cancel")).toBeTruthy();
    // Its form was closed: the car is in stock, not on this sale.
    expect(held.vehicleItems?.map((line) => line.vehicleId)).toEqual(["car_1", ""]);
  });

  test("after an attempted row removal and a price change, the shown and saved total is the sum of the cars", async () => {
    const done = pending();
    render(step({ vehicleItems: TWO }));
    addBySourcing("12000");
    fireEvent.click(removers()[0]);
    fireEvent.change(price(), { target: { value: "32000" } });
    await done("car_new");

    expect([price(0).value, price(1).value, price(2).value]).toEqual(["32000", "10000", "12000"]);
    expect(held.vehiclePrice).toBe(54_000);
    expect(sumOfCars()).toBe(54_000);
    expect(screen.getByTestId("cars-total").textContent).toContain("54,000");
  });

  test.each([[[0, 1]], [[1, 0]]])("two replies before one commit (order %j) both stay on their rows", async (order) => {
    const resolvers: ((id: string) => void)[] = [];
    saleServer.mutations["vehicles:createSourced"] = () =>
      new Promise<string>((resolve) => {
        resolvers.push(resolve);
      });
    render(step({ vehicleItems: [TWO[0], EMPTY_ROW] }));
    press(/^Change: /);
    const rows = () => screen.getAllByRole("region", { name: words("WizChooseCar") });
    fireEvent.click(within(rows()[0]).getByRole("button", { name: words("WizSourceCar") }));
    fireEvent.click(within(rows()[1]).getByRole("button", { name: words("WizSourceCar") }));
    send(within(rows()[0]).getByTestId("source-car-form"), "32000");
    send(within(rows()[1]).getByTestId("source-car-form"), "12000");
    expect(resolvers).toHaveLength(2);

    await act(async () => {
      for (const row of order) resolvers[row](`car_new_${row}`);
    });

    expect(held.vehicleItems).toEqual([
      expect.objectContaining({ vehicleId: "car_new_0", unitPrice: 32_000 }),
      expect.objectContaining({ vehicleId: "car_new_1", unitPrice: 12_000 }),
    ]);
    expect(held).toMatchObject({ vehicleId: "car_new_0", vehiclePrice: 44_000 });
  });

  test("the saved price is the sum of the cars even when the stored total disagrees", () => {
    render(step({ vehiclePrice: 1, vehicleItems: TWO }));
    expect(screen.getByTestId("cars-total").textContent).toContain("40,000");
    expect(held).toMatchObject({ vehicleId: "car_1", vehiclePrice: 40_000 });
  });
});

describe("the source form's late reply", () => {
  const SEED = { make: "Kia", model: "K5", year: 2022, color: "White", fuelType: "PETROL", transmission: "AUTOMATIC" };

  function submitted(onCreated: (line: unknown) => void) {
    const done = pending();
    const onPending = vi.fn();
    const element = (created: (line: unknown) => void) => (
      <SourceCarForm seed={SEED} onCreated={created} onPending={onPending} onCancel={vi.fn()} />
    );
    const view = render(element(onCreated));
    send(form()!, "10000");
    return { ...view, done, element, onPending };
  }

  test("goes to the callback of the latest render, not the one captured at submit", async () => {
    const atSubmit = vi.fn();
    const latest = vi.fn();
    const { rerender, element, done, onPending } = submitted(atSubmit);
    rerender(element(latest));
    await done("car_new");
    expect(atSubmit).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledExactlyOnceWith({ vehicleId: "car_new", unitPrice: 10_000 });
    expect(onPending.mock.calls).toEqual([[1], [-1]]);
  });

  test("is ignored once the form has unmounted, and the request is still counted as over", async () => {
    const onCreated = vi.fn();
    const { unmount, done, onPending } = submitted(onCreated);
    unmount();
    await done("car_new");
    expect(onCreated).not.toHaveBeenCalled();
    expect(onPending.mock.calls).toEqual([[1], [-1]]);
  });
});
