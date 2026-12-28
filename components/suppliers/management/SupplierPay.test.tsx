import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SUPPLIER_SETTLEMENT_PILOT_METHODS } from "@/convex/utils/supplierSettlementContainment";
import {
  asked, AT, BANKS, OPEN_ACCOUNTS, ORG, owed, PAY, PAYABLE, payable, resetServer, sectionOf, server, statement, usualSupplier, written,
} from "./__fixtures__/suppliersServer";
import { openSupplier, textOf } from "./__fixtures__/openSuppliers";

vi.mock("convex/react", async () => (await import("./__fixtures__/suppliersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/suppliersServer")).nextNavigation);

const late = (minor: number) => () => statement(sectionOf([owed("pay-1", minor, { dueDate: "2026-12-12", daysOverdue: 10 })]));
const openWindow = () => {
  fireEvent.click(screen.getAllByRole("button", { name: "Pay 9,500 JOD" })[0]);
  return screen.getByRole("dialog");
};
const dialogText = () => textOf(screen.getByRole("dialog"));
const confirm = async () => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Record that/ })); });
};
const noForm = () => expect(screen.queryByRole("button", { name: /^Record that/ })).toBeNull();

beforeEach(() => {
  resetServer();
  usualSupplier();
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // React reports every read that fails in these tests.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("paying one amount", () => {
  test("sends what the Sourcing window sends, with the amount the reader saw", async () => {
    openSupplier();
    openWindow();
    expect(dialogText()).toContain("Pay Bloom Motors");
    expect(dialogText()).toContain("9,500 JOD");
    fireEvent.change(screen.getByRole("textbox", { name: /Note/ }), { target: { value: "  paid by hand " } });
    await confirm();
    expect(written(PAY)).toEqual([{
      orgId: ORG, payableId: "pay-1", expectedSettlementAmountMinor: 9_500_000, paymentNotes: "paid by hand",
      paymentMethod: "CASH", bankAccountId: undefined, taxAmount: 0, idempotencyKey: expect.stringMatching(/^mark-paid:/),
    }]);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  test("offers only the ways the server takes, and a transfer needs a listed bank account", async () => {
    openSupplier();
    const dialog = openWindow();
    const ways = within(dialog).getAllByRole("radio").map((radio) => (radio as HTMLInputElement).value);
    expect(ways).toEqual([...SUPPLIER_SETTLEMENT_PILOT_METHODS]);
    fireEvent.click(within(dialog).getByRole("radio", { name: "Bank Transfer" }));
    await confirm();
    expect(written(PAY)).toEqual([]);
    fireEvent.change(within(dialog).getByRole("combobox"), { target: { value: "bank-1" } });
    await confirm();
    expect(written(PAY)[0]).toMatchObject({ paymentMethod: "BANK_TRANSFER", bankAccountId: "bank-1" });
  });

  test.each([
    ["still loading", () => undefined, "Loading the bank accounts…"],
    ["too many", () => ({ banks: [{ _id: "bank-1", name: "Synthetic Bank", currency: "JOD" }], truncated: true }), "There are too many bank accounts to list here."],
    ["none", () => ({ banks: [], truncated: false }), "There is no active bank account in this currency."],
    ["failed", () => new Error("synthetic failure"), "The bank accounts could not be loaded."],
  ])("bank accounts %s: said in words, and a transfer is not sent", async (_, answer, words) => {
    server.answers[BANKS] = answer;
    openSupplier();
    fireEvent.click(within(openWindow()).getByRole("radio", { name: "Bank Transfer" }));
    expect(dialogText()).toContain(words);
    await confirm();
    expect(written(PAY)).toEqual([]);
  });

  test("sales tax is asked for only where the server takes it, and must be a real amount", async () => {
    openSupplier();
    openWindow();
    expect(screen.queryByRole("textbox", { name: /Sales tax/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));

    server.answers[PAYABLE] = () => payable({ vatReclassAllowed: true });
    openSupplier().changed(() => {});
    openWindow();
    const tax = screen.getByRole("textbox", { name: /Sales tax/ });
    fireEvent.change(tax, { target: { value: "-1" } });
    await confirm();
    expect(written(PAY)).toEqual([]);
    fireEvent.change(tax, { target: { value: "16.5" } });
    await confirm();
    expect(written(PAY)[0]).toMatchObject({ taxAmount: 16.5 });
  });

  test("a failed try keeps what was typed and is sent again under the same key", async () => {
    server.writes[PAY] = () => Promise.reject(new Error("[CONVEX M(sourcingPayables:markPaid)] [Request ID: synthetic] Server Error"));
    openSupplier();
    openWindow();
    fireEvent.change(screen.getByRole("textbox", { name: /Note/ }), { target: { value: "first" } });
    await confirm();
    expect(dialogText()).not.toMatch(/synthetic|CONVEX/);
    expect(within(screen.getByRole("dialog")).getByRole("alert")).toBeTruthy();
    expect((screen.getByRole("textbox", { name: /Note/ }) as HTMLTextAreaElement).value).toBe("first");
    await confirm();
    const keys = written(PAY).map(({ idempotencyKey }) => idempotencyKey);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  test("a second press while the first is on its way sends nothing more", async () => {
    let arrive: (value: unknown) => void = () => {};
    server.writes[PAY] = () => new Promise((resolve) => { arrive = resolve; });
    openSupplier();
    const form = openWindow().querySelector("form")!;
    // The form itself, so that it is not only the greyed button that holds the second one back.
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(written(PAY)).toHaveLength(1);
    expect((screen.getByRole("button", { name: "Saving…" }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { arrive(null); });
    expect(written(PAY)).toHaveLength(1);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // `sourcingPayables.markPaid` settles what is left (convex/sourcingPayables.test.ts, "new fractional instalments stay canonical").
  test("the rest of a partly paid amount is paid, to the fils", async () => {
    server.answers[OPEN_ACCOUNTS] = () => statement(sectionOf([owed("pay-1", 560)]));
    server.answers[PAYABLE] = () => payable({ status: "PARTIALLY_PAID", amountDue: 5, amountPaid: 4.44 });
    openSupplier();
    fireEvent.click(screen.getByRole("button", { name: "Pay 0.560 JOD" }));
    expect(dialogText()).toContain("Part of it was paid before. This pays all that is left.");
    await confirm();
    expect(written(PAY)).toMatchObject([{ payableId: "pay-1", expectedSettlementAmountMinor: 560 }]);
  });

  // Lifting a dispute leaves DUE_ON_SALE behind, and the server takes the payment as before the dispute.
  test.each(["PENDING", "NOT_YET_DUE", "DUE_ON_SALE"])("the window offers what the page's button offers: %s", async (status) => {
    server.answers[PAYABLE] = () => payable({ status });
    openSupplier();
    openWindow();
    expect(dialogText()).not.toContain("Part of it was paid before.");
    await confirm();
    expect(written(PAY)).toMatchObject([{ expectedSettlementAmountMinor: 9_500_000 }]);
  });
});

describe("what stops a payment", () => {
  test("an amount that moved while the window was open is said, and nothing is sent", async () => {
    const page = openSupplier();
    openWindow();
    page.changed(() => { server.answers[OPEN_ACCOUNTS] = late(4_000_000); });
    await confirm();
    expect(written(PAY)).toEqual([]);
    expect(dialogText()).toContain("The amount changed while this window was open. It is now 4,000 JOD. Nothing was recorded.");
    await confirm();
    expect(written(PAY)[0]).toMatchObject({ expectedSettlementAmountMinor: 4_000_000 });
  });

  test.each([
    ["DISPUTED", "It is in dispute, so it cannot be paid."],
    ["PAID", "This amount is no longer open."],
    ["CANCELLED", "This amount is no longer open."],
  ])("a payable that is %s is explained and has no form", (status, words) => {
    server.answers[PAYABLE] = () => payable({ status });
    openSupplier();
    openWindow();
    expect(dialogText()).toContain(words);
    noForm();
  });

  test("while the account is read again there is no form, and what was typed is still there after it", async () => {
    vi.useFakeTimers({ now: AT });
    const read = server.answers[OPEN_ACCOUNTS];
    server.answers[OPEN_ACCOUNTS] = (args) => (args.nowMs === AT ? read(args) : undefined);
    const page = openSupplier();
    openWindow();
    fireEvent.change(screen.getByRole("textbox", { name: /Note/ }), { target: { value: "half typed" } });
    act(() => { vi.advanceTimersByTime(3_600_000); });
    expect(asked(OPEN_ACCOUNTS).at(-1)).toMatchObject({ nowMs: AT + 3_600_000 });
    expect(dialogText()).toContain("Checking the amount…");
    noForm();

    page.changed(() => { server.answers[OPEN_ACCOUNTS] = read; });
    expect((screen.getByRole("textbox", { name: /Note/ }) as HTMLTextAreaElement).value).toBe("half typed");
    await confirm();
    expect(written(PAY)).toMatchObject([{ expectedSettlementAmountMinor: 9_500_000, paymentNotes: "half typed" }]);
  });

  test("an account that could be read only in part has no form, even when it holds this amount", () => {
    const page = openSupplier();
    openWindow();
    page.changed(() => {
      server.answers[OPEN_ACCOUNTS] = () => statement(sectionOf([owed("pay-1", 9_500_000)], { totals: [], complete: false, incompleteReason: "ROW_LIMIT" }));
    });
    expect(dialogText()).toContain("We could not check this amount");
    noForm();
  });

  test("a payment made elsewhere while the window is open leaves nothing to pay", () => {
    const page = openSupplier();
    openWindow();
    page.changed(() => {
      server.answers[PAYABLE] = () => payable({ status: "PAID" });
      server.answers[OPEN_ACCOUNTS] = () => statement(sectionOf([]));
    });
    expect(dialogText()).toContain("This amount is no longer open.");
    noForm();
  });

  test("a payable that was not read, or could not be, has no form", () => {
    server.answers[PAYABLE] = () => undefined;
    const page = openSupplier();
    openWindow();
    expect(dialogText()).toContain("Checking the amount…");
    noForm();
    page.changed(() => { server.answers[PAYABLE] = () => new Error("synthetic failure"); });
    expect(dialogText()).toContain("We could not check this amount");
    noForm();
  });

  test("a permission taken away while the window is open ends it and stops asking", () => {
    const page = openSupplier();
    openWindow();
    const before = asked(PAYABLE).length;
    page.changed(() => { server.permissions = ["view:finance", "view:cost_price"]; });
    expect(dialogText()).toContain("You can no longer pay from here.");
    noForm();
    expect(asked(PAYABLE)).toHaveLength(before);
  });
});
