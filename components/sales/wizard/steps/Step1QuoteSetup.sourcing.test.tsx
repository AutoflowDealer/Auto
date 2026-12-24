/**
 * SCRUM-1255: a "source a car" reply arrives late. It must act on the rows as
 * they are then, and the price Step 1 submits is the sum of those rows.
 * The pickers are the real ones; only the server and the supplier list are stubbed.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { WizardData } from "../types";

const en = dictionaries.en as Record<string, string>;

const stubs = vi.hoisted(() => ({
  create: (async () => "vehicle_sourced") as () => Promise<string>,
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
    isRtl: false,
    locale: "en",
  }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({
    code: "USD",
    symbol: "$",
    displayLabel: "USD",
    format: (n: number) => `${n}`,
    formatCompact: (n: number) => `${n}`,
  }),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const stock = [
    { _id: "vehicle_a", year: 2024, make: "Kia", model: "EV3", vin: "VINA", color: "White", sellingPrice: 30_000 },
  ];
  return {
    useQuery: (reference: never, args: { status?: string } | "skip") => {
      if (args === "skip") return undefined;
      const name = getFunctionName(reference);
      if (name === "approvals:profitApprovalStatus") return { status: "NOT_REQUIRED", margin: 1, minimumProfit: 0 };
      if (name === "vehicles:listAll") return args.status === "AVAILABLE" ? stock : [];
      return null;
    },
    useQueries: () => ({}),
    useMutation: () => () => stubs.create(),
  };
});
vi.mock("@/components/suppliers/SupplierSelect", () => ({
  SupplierSelect: ({ onChange }: { onChange: (supplier: { id: string; displayName: string }) => void }) => (
    <button type="button" data-testid="pick-supplier" onClick={() => onChange({ id: "supplier_1", displayName: "S" })} />
  ),
}));
vi.mock("../components/VehicleCostBar", () => ({ VehicleCostBar: () => null }));

import Step1QuoteSetup from "./Step1QuoteSetup";

let resolveCreate: (id: string) => void;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  stubs.create = () => new Promise<string>((resolve) => { resolveCreate = resolve; });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const oneCar = { vehicleId: "vehicle_a", vehiclePrice: 30_000, desiredProfit: 0, downPayment: 0, termMonths: 0 };

function renderCash(initialData: WizardData = oneCar) {
  const onNext = vi.fn<(data: WizardData) => void>();
  const view = render(<Step1QuoteSetup paymentType="CASH" initialData={initialData} onNext={onNext} />);
  return { ...view, onNext };
}

const addButton = () => screen.getByRole("button", { name: en.AddAnotherVehicle }) as HTMLButtonElement;
const removeButtons = () =>
  Array.from(document.querySelectorAll(".lucide-x"), (icon) => icon.closest("button") as HTMLButtonElement);
const priceInput = () => screen.getByLabelText(en.VehiclePriceJOD) as HTMLInputElement;

/** Opens the empty row's picker and submits a sourced car priced 10,000. */
function sourceOnEmptyRow() {
  fireEvent.click(screen.getByRole("button", { name: en.SelectAvailableVehicle }));
  fillSourceForm("10000");
}

/** Fills and submits the source form of the open picker. */
function fillSourceForm(sellingPrice: string) {
  fireEvent.click(screen.getByRole("button", { name: en.SourceVehicleForCustomer }));
  for (const [placeholder, value] of [["Toyota", "Kia"], ["Camry", "Rio"], ["White", "Red"]]) {
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
  }
  const [cost, price] = screen.getAllByPlaceholderText("0.000");
  fireEvent.change(cost, { target: { value: "8000" } });
  fireEvent.change(price, { target: { value: sellingPrice } });
  fireEvent.click(screen.getByTestId("pick-supplier"));
  fireEvent.click(screen.getByRole("button", { name: en.CreateAndSelectVehicle }));
}

async function next(onNext: ReturnType<typeof renderCash>["onNext"]) {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: en.Next })); });
  expect(onNext).toHaveBeenCalledOnce();
  return onNext.mock.calls[0][0];
}

const sumOfCars = (data: WizardData) => data.vehicleItems?.reduce((sum, item) => sum + item.unitPrice, 0);

describe("SCRUM-1255: a late sourcing reply", () => {
  test("after an attempted row removal and price change, the shown and submitted price is the sum of the cars", async () => {
    const { onNext } = renderCash();
    fireEvent.click(addButton());
    sourceOnEmptyRow();
    fireEvent.click(removeButtons()[1]);
    fireEvent.change(priceInput(), { target: { value: "32000" } });
    await act(async () => resolveCreate("vehicle_sourced"));

    const shown = priceInput().value;
    const sent = await next(onNext);
    expect(sent.vehiclePrice).toBe(sumOfCars(sent));
    expect(shown).toBe(String(sent.vehiclePrice));
  });

  test.each([[[0, 1]], [[1, 0]]])("two replies before one commit (order %j) both stay on their rows", async (order) => {
    const resolvers: ((id: string) => void)[] = [];
    stubs.create = () => new Promise<string>((resolve) => { resolvers.push(resolve); });
    const { onNext } = renderCash({
      ...oneCar,
      vehiclePrice: 40_000,
      vehicleItems: [
        { vehicleId: "vehicle_a", unitPrice: 30_000 },
        { vehicleId: "vehicle_b", unitPrice: 10_000 },
      ],
    });
    for (const [row, price] of [[0, "32000"], [1, "12000"]] as const) {
      const trigger = document.querySelectorAll(".lucide-chevron-down")[row].closest("button") as HTMLButtonElement;
      fireEvent.click(trigger);
      fillSourceForm(price);
      // Clicking elsewhere closes the form; its request stays in flight.
      fireEvent.mouseDown(document.body);
    }
    expect(resolvers).toHaveLength(2);

    await act(async () => { for (const row of order) resolvers[row](`vehicle_new_${row}`); });

    expect(priceInput().value).toBe("44000");
    const sent = await next(onNext);
    expect(sent.vehicleItems).toEqual([
      { vehicleId: "vehicle_new_0", unitPrice: 32_000 },
      { vehicleId: "vehicle_new_1", unitPrice: 12_000 },
    ]);
    expect(sent.vehiclePrice).toBe(44_000);
    expect(sent.vehicleId).toBe("vehicle_new_0");
  });

  test("a price typed for the car on screen is not put on the car that replaces it", async () => {
    const { onNext } = renderCash();
    fireEvent.click(document.querySelector(".lucide-chevron-down")?.closest("button") as HTMLButtonElement);
    fillSourceForm("32000");
    fireEvent.mouseDown(document.body);

    await act(async () => {
      resolveCreate("vehicle_sourced");
      // Let the reply reach the draft; act holds the render until the end.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      fireEvent.change(priceInput(), { target: { value: "29000" } });
    });

    expect(priceInput().value).toBe("32000");
    expect(await next(onNext)).toMatchObject({ vehicleId: "vehicle_sourced", vehiclePrice: 32_000 });
  });

  test("rows cannot be added or removed while the request is in flight, and can afterwards", async () => {
    renderCash();
    fireEvent.click(addButton());
    sourceOnEmptyRow();

    expect(addButton().disabled).toBe(true);
    expect(removeButtons().map((button) => button.disabled)).toEqual([true, true]);
    fireEvent.click(removeButtons()[0]);
    expect(removeButtons()).toHaveLength(2);

    await act(async () => resolveCreate("vehicle_sourced"));
    expect(addButton().disabled).toBe(false);
    expect(removeButtons().map((button) => button.disabled)).toEqual([false, false]);
    expect(priceInput().value).toBe("40000");
  });

  test("the submitted price is the sum of the cars even when the stored total disagrees", async () => {
    const { onNext } = renderCash({
      ...oneCar,
      vehiclePrice: 1,
      vehicleItems: [
        { vehicleId: "vehicle_a", unitPrice: 30_000 },
        { vehicleId: "vehicle_b", unitPrice: 10_000 },
      ],
    });
    expect(priceInput().value).toBe("40000");
    const sent = await next(onNext);
    expect(sent.vehiclePrice).toBe(40_000);
    expect(sent.vehicleId).toBe("vehicle_a");
  });
});
