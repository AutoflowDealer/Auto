/**
 * SCRUM-1255: the sourcing reply belongs to the picker as it is when the reply
 * lands. It goes to the current onChange, and nowhere once the picker is gone.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import VehiclePicker from "./VehiclePicker";

const en = dictionaries.en as Record<string, string>;

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
    isRtl: false,
  }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({ currency: "JOD" }) }));
vi.mock("@/components/suppliers/SupplierSelect", () => ({
  SupplierSelect: ({ onChange }: { onChange: (supplier: { id: string; displayName: string }) => void }) => (
    <button type="button" data-testid="pick-supplier" onClick={() => onChange({ id: "supplier_1", displayName: "S" })} />
  ),
}));

afterEach(cleanup);

/** Renders a picker, submits a sourced car priced 10,000 and leaves the reply pending. */
function submitSourcing(onChange: (id: string, price: number) => void) {
  let resolve: (id: string) => void = () => {};
  const onSourceVehicle = () => new Promise<string>((done) => { resolve = done; });
  const view = render(<VehiclePicker vehicles={[]} value="" onChange={onChange} onSourceVehicle={onSourceVehicle} />);
  fireEvent.click(screen.getByRole("button", { name: en.SelectAvailableVehicle }));
  fireEvent.click(screen.getByRole("button", { name: en.SourceVehicleForCustomer }));
  for (const [placeholder, value] of [["Toyota", "Kia"], ["Camry", "Rio"], ["White", "Red"]]) {
    fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });
  }
  const [cost, price] = screen.getAllByPlaceholderText("0.000");
  fireEvent.change(cost, { target: { value: "8000" } });
  fireEvent.change(price, { target: { value: "10000" } });
  fireEvent.click(screen.getByTestId("pick-supplier"));
  fireEvent.click(screen.getByRole("button", { name: en.CreateAndSelectVehicle }));
  return { ...view, onSourceVehicle, reply: () => act(async () => resolve("vehicle_sourced")) };
}

describe("SCRUM-1255: VehiclePicker's late sourcing reply", () => {
  test("goes to the onChange of the latest render, not the one captured at submit", async () => {
    const atSubmit = vi.fn();
    const latest = vi.fn();
    const { rerender, onSourceVehicle, reply } = submitSourcing(atSubmit);
    rerender(<VehiclePicker vehicles={[]} value="" onChange={latest} onSourceVehicle={onSourceVehicle} />);
    await reply();
    expect(atSubmit).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledWith("vehicle_sourced", 10_000);
  });

  test("is ignored once the picker has unmounted", async () => {
    const onChange = vi.fn();
    const { unmount, reply } = submitSourcing(onChange);
    unmount();
    await reply();
    expect(onChange).not.toHaveBeenCalled();
  });
});
