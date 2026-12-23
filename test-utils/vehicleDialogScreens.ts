/** Reads and steps shared by the vehicle dialog tests. They touch only the rendered screen. */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { expect } from "vitest";

export const detailsNav = () => within(screen.getByLabelText("VehicleDetailsSections"));
export const currentTab = () => detailsNav().queryByRole("button", { current: "page" })?.textContent ?? null;
export const detailsSections = () => [...document.querySelectorAll("[role=dialog] section")];

// Some sections come and go with permissions, so each is known by its node, not its place.
const ids = new WeakMap<Element, number>();
let nextId = 0;
const idOf = (node: Element) => ids.get(node) ?? (ids.set(node, ++nextId), nextId);
export const showingSections = () =>
  detailsSections().filter((section) => !section.closest("[hidden]")).map(idOf);
export const stillThere = (shown: number[]) => detailsSections().map(idOf).filter((id) => shown.includes(id));

export function expectShowing(tab: string) {
  expect(screen.getByRole("button", { name: tab }).getAttribute("aria-current")).toBe("page");
  const shown = detailsSections().filter((section) => !section.hasAttribute("hidden"));
  expect(shown.length, "a section is showing").toBeGreaterThan(0);
}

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
