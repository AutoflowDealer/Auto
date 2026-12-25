/** A step through the add-vehicle dialog, for its tests. It touches only the rendered screen. */
import { act, fireEvent, screen } from "@testing-library/react";
import { expect } from "vitest";

/** Takes the add-vehicle wizard to an owned car paid by bank. */
export async function reachBankPayment() {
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
