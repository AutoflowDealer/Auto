/** SCRUM-974: every Collections cheque action sends the row the person reviewed, and a change closes the dialog. */
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";

const stubs = vi.hoisted(() => ({
  queryResults: new Map<string, unknown>(),
  paginated: new Map<string, unknown[]>(),
  mutations: new Map<string, (...args: unknown[]) => unknown>(),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock("@/hooks/useCurrencyFormatter", () => ({ useCurrencyFormatter: () => (n: number) => `${n} JOD` }));
vi.mock("@/hooks/useCommandIdentity", () => ({ useCommandIdentity: () => ({ for: () => "key1", retire: () => {} }) }));
vi.mock("@/components/accounting/collections/CashDrawerPanel", () => ({ CashDrawerPanel: () => null }));
vi.mock("@/components/accounting/collections/PaymentLinksPanel", () => ({ PaymentLinksPanel: () => null }));
vi.mock("@/components/accounting/collections/InstallmentCalendar", () => ({ InstallmentCalendar: () => null }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (reference: never) => stubs.queryResults.get(getFunctionName(reference)),
    usePaginatedQuery: (reference: never) => ({
      results: stubs.paginated.get(getFunctionName(reference)) ?? [],
      status: "Exhausted",
      loadMore: () => {},
    }),
    useMutation: (reference: never) => stubs.mutations.get(getFunctionName(reference)) ?? vi.fn(),
  };
});

import { CollectionsTab } from "./CollectionsTab";

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  stubs.queryResults.clear();
  stubs.paginated.clear();
  stubs.mutations.clear();
});

async function openChequesTab() {
  stubs.queryResults.set("collections:summary", {
    totalOutstanding: 0, overdueOutstanding: 0, dueToday: 0, collectedToday: 0, upcomingChequeTotal: 0,
  });
  render(<CollectionsTab />);
  const tab = screen.getByRole("tab", { name: "Cheques" });
  fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
  fireEvent.focus(tab);
  await screen.findAllByText("004512", undefined, { timeout: 3000 });
}

const cheque = (over: Record<string, unknown>) => ({
  _id: "c1", _creationTime: 0, orgId: "org1", chequeDate: Date.UTC(2026, 9, 12), customerName: "Layla Haddad",
  bank: "Arab Bank", chequeNumber: "004512", status: "HELD", amount: 20000, ...over,
});
describe("Collections, Cheques tab: each action sends the row that was reviewed (SCRUM-974)", () => {
  const row = (status: string) =>
    cheque({ _id: "c1", isFinanceCompanyCheque: false, status, amountMinor: 20_000_000, currency: "JOD" });
  const reviewed = (status: string) => ({ expectedStatus: status, expectedFace: { amountMinor: 20_000_000, currency: "JOD" } });
  const changedRefusal = () => new ConvexError({ code: "CHEQUE_CHANGED_SINCE_REVIEW", message: "changed" });

  async function open(name: "Return" | "Replace" | "Clear", mutation: string, status: string) {
    stubs.queryResults.set("collections:listReceiptBankOptions", {
      banks: [{ _id: "bank1", name: "Operating bank", currency: "JOD" }], truncated: false,
    });
    const send = vi.fn().mockRejectedValue(changedRefusal());
    stubs.mutations.set(mutation, send);
    stubs.paginated.set("collections:listCheques", [row(status)]);
    await openChequesTab();
    fireEvent.click(screen.getAllByRole("button", { name })[0]);
    return { send, dialog: await screen.findByRole("dialog") };
  }
  const closedWith = async (send: ReturnType<typeof vi.fn>, status: string) => {
    await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining(reviewed(status))));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  };

  test("a row shows the face it sends, and the amount only when no face is recorded", async () => {
    stubs.paginated.set("collections:listCheques", [
      { ...row("HELD"), amount: 17000 },
      cheque({ _id: "c2", chequeNumber: "004513", amount: 9000 }),
    ]);
    await openChequesTab();
    const cells = (number: string) => screen.getByText(number).closest("tr")!.textContent;
    expect(cells("004512")).toContain(formatMoneyDisplay(20_000, "JOD", "en"));
    expect(cells("004512")).not.toContain("17000 JOD");
    expect(cells("004513")).toContain("9000 JOD");
  });

  test("deposit sends the row's status and face", async () => {
    const send = vi.fn().mockResolvedValue(null);
    stubs.mutations.set("collections:depositCheque", send);
    stubs.paginated.set("collections:listCheques", [row("HELD")]);
    await openChequesTab();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    try {
      fireEvent.click(screen.getByRole("button", { name: "Deposit" }));
      await waitFor(() => expect(send).toHaveBeenCalledWith({ orgId: "org1", chequeId: "c1", ...reviewed("HELD") }));
    } finally {
      confirm.mockRestore();
    }
  });

  test("a return refused because the cheque changed closes the dialog", async () => {
    const { send, dialog } = await open("Return", "collections:returnCheque", "HELD");
    fireEvent.click(within(dialog).getAllByRole("button", { name: "Return" }).at(-1)!);
    await closedWith(send, "HELD");
  });

  test("a replacement refused because the cheque changed closes the dialog", async () => {
    stubs.paginated.set("collections:listCheques", [row("RETURNED")]);
    const { send, dialog } = await open("Replace", "collections:replaceCheque", "RETURNED");
    for (const [placeholder, value] of [["Bank", "Cairo Amman Bank"], ["ChequeNumber", "77"], ["Amount", "20000"]]) {
      fireEvent.change(within(dialog).getByPlaceholderText(placeholder), { target: { value } });
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "Replace" }));
    await closedWith(send, "RETURNED");
  });

  test("a retried clearance sends what was reviewed, even after the row changed and the dialog was reopened", async () => {
    const { send, dialog } = await open("Clear", "collections:clearCheque", "DEPOSITED");
    send.mockReset();
    send.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValue("payment1");
    fireEvent.pointerDown(within(dialog).getByRole("combobox", { name: "ReceiptBankAccount" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: /Operating bank/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    await within(dialog).findByRole("alert");
    // The row moves while the outcome is unknown; closing the dialog makes the list render the new row.
    stubs.paginated.set("collections:listCheques", [{ ...row("DEPOSITED"), amountMinor: 30_000_000 }]);
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Clear" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0]);
    expect(send.mock.calls[1][0]).toMatchObject(reviewed("DEPOSITED"));
  });
  test("a clearance refused because the cheque changed closes the dialog", async () => {
    const { send, dialog } = await open("Clear", "collections:clearCheque", "DEPOSITED");
    fireEvent.pointerDown(within(dialog).getByRole("combobox", { name: "ReceiptBankAccount" }),
      { button: 0, ctrlKey: false, pointerType: "mouse" });
    fireEvent.click(await screen.findByRole("option", { name: /Operating bank/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Clear" }));
    await closedWith(send, "DEPOSITED");
  });
});
