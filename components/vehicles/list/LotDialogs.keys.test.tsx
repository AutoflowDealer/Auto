/**
 * The car's own dialogs hold the identity of an attempt whose answer never came. Closing a dialog is not an
 * answer, so the next try must carry the same identity: otherwise it adds a second car, or pays out twice.
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LotQueue } from "./useLotQueue";

const state = vi.hoisted(() => ({
  sent: [] as { name: string; args: Record<string, unknown> }[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => ({ locked: false }),
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => async (args: Record<string, unknown>) => {
      state.sent.push({ name: getFunctionName(ref), args });
      throw new Error("the answer never came");
    },
  };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/custom-fields/CustomFieldsSection", () => ({
  CustomFieldsSection: () => null,
  useSaveCustomFieldValues: () => async () => undefined,
}));
/** These two stand in for the real dialogs: the same element afterwards means the dialog was never unmounted. */
type Told = Readonly<{ open: boolean; vehicle: { _id: string } | null }>;
vi.mock("@/components/vehicles/VehicleDetailsDialog", () => ({
  VehicleDetailsDialog: ({ open, vehicle }: Told) => <p data-testid="details">{open ? `open on ${vehicle?._id}` : `closed on ${vehicle}`}</p>,
}));
vi.mock("@/components/vehicles/VehicleHistoryDialog", () => ({
  VehicleHistoryDialog: ({ open, vehicle }: Told) => <p data-testid="history">{open ? `open on ${vehicle?._id}` : `closed on ${vehicle}`}</p>,
}));

import { LotDialogs } from "./LotDialogs";

vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

const page = {
  orgId: "org1",
  access: { create: true, askCreate: false, edit: true, askEdit: false, remove: true, cost: true },
  said: { t: (key: string) => key, locale: "en", now: 0, timeZone: "Asia/Amman", currency: "JOD" },
};
const dialogs = (dialog: unknown) => <LotDialogs q={{ page, dialog, setDialog: () => {}, mark: () => {} } as unknown as LotQueue} />;

beforeEach(() => {
  state.sent = [];
  let made = 0;
  vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function addCar() {
  fireEvent.change(screen.getByLabelText("Make"), { target: { value: "Kia" } });
  fireEvent.change(screen.getByLabelText("Model"), { target: { value: "Cerato" } });
  fireEvent.change(screen.getByLabelText("Color"), { target: { value: "Black" } });
  fireEvent.click(screen.getByRole("button", { name: "VehicleOwnershipOwned" }));
  for (const step of ["VehicleWizardDetails", "VehicleWizardAcquisitionCost", "Photos", "VehicleWizardAvailability"]) {
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "WizardContinue" })); });
    expect(screen.getByText(step, { selector: "p" })).toBeTruthy();
  }
  const before = state.sent.length;
  fireEvent.click(screen.getByRole("button", { name: "AddVehicle" }));
  await waitFor(() => expect(state.sent.length).toBe(before + 1));
}

test("a car whose saving got no answer is sent again under the same key after the dialog was closed", async () => {
  const { rerender } = render(dialogs({ kind: "add" }));
  await addCar();
  rerender(dialogs(null));
  expect(screen.queryByRole("dialog")).toBeNull();
  rerender(dialogs({ kind: "add" }));
  await addCar();
  const [first, second] = state.sent;
  expect([first.name, second.name]).toEqual(["vehicles:create", "vehicles:create"]);
  expect(first.args.idempotencyKey).toMatch(/^vehicle-create:/);
  expect(second.args.idempotencyKey).toBe(first.args.idempotencyKey);
});

test.each(["details", "history"] as const)("the %s dialog keeps what it holds between one opening and the next", (kind) => {
  const { rerender } = render(dialogs({ kind, car: { _id: "car1" } }));
  const first = screen.getByTestId(kind);
  expect(first.textContent).toBe("open on car1");
  rerender(dialogs(null));
  expect(screen.getByTestId(kind)).toBe(first);
  expect(first.textContent).toBe("closed on null");
  rerender(dialogs({ kind, car: { _id: "car1" } }));
  expect(screen.getByTestId(kind)).toBe(first);
  expect(first.textContent).toBe("open on car1");
});
