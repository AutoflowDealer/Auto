/**
 * The windows that clear and return a customer's cheque, by themselves (moved from CollectionsTabFcCheque.test.tsx with
 * the cheques tab, SCRUM-1207). What each sends from the page is in ../cheques/ChequesWindows.test.tsx. SCRUM-760 keeps
 * the return of a CLEARED cheque off the page during the pilot; its window is ready for when that ends.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { commonAr } from "@/lib/i18n/domains/common";
import { salesAr } from "@/lib/i18n/domains/sales";
import { ClearChequeBankDialog } from "../ClearChequeBankDialog";
import type { ChequeRow } from "./collectionShared";
import { DepositChequeDialog } from "./DepositChequeDialog";
import { ReturnChequeDialog } from "./ReturnChequeDialog";

const stubs = vi.hoisted(() => ({
  banks: [] as { _id: string; name: string; currency: string }[],
  send: vi.fn<(args: Record<string, unknown>) => Promise<unknown>>(),
  t: (key: string): string => key,
  locale: "en" as "en" | "ar",
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => stubs.t(key), locale: stubs.locale }),
}));
vi.mock("convex/react", () => ({
  useQuery: () => ({ banks: stubs.banks, truncated: false }),
  useMutation: () => stubs.send,
}));

const bank = (id: string, name: string) => ({ _id: id, name, currency: "JOD" });
const cheque = (status: ChequeRow["status"], id = "c1"): ChequeRow => ({
  _id: id as Id<"postDatedCheques">, _creationTime: 0, orgId: "org1" as Id<"organizations">, customerId: "u1" as Id<"customers">,
  customerName: "Layla Haddad", bank: "Arab Bank", chequeNumber: "004512", chequeDate: Date.UTC(2026, 9, 12), amount: 20_000, status,
  createdBy: "me" as Id<"users">, createdAt: 0, updatedAt: 0,
});
const track = <T,>(answer: Promise<T>) => answer;
const clearing = () => {
  render(
    <ClearChequeBankDialog orgId={"org1" as Id<"organizations">} chequeId={cheque("DEPOSITED")._id} chequeLabel="Arab Bank #004512" onClose={() => {}} onCleared={() => {}} />,
  );
  return screen.getByRole("dialog");
};
const returning = (status: ChequeRow["status"]) => {
  render(<ReturnChequeDialog cheque={cheque(status)} track={track} onOpenChange={() => {}} />);
  return screen.getByRole("dialog");
};
const picker = (dialog: HTMLElement) => within(dialog).getByRole<HTMLButtonElement>("combobox");
async function choose(dialog: HTMLElement, name: string) {
  fireEvent.pointerDown(picker(dialog), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(name) }));
}
const button = (dialog: HTMLElement, name: string) => within(dialog).getByRole<HTMLButtonElement>("button", { name });
/** Sends, and waits until the window can be used again. */
async function submit(dialog: HTMLElement, name: string) {
  const before = stubs.send.mock.calls.length;
  fireEvent.click(button(dialog, name));
  await waitFor(() => expect(stubs.send).toHaveBeenCalledTimes(before + 1));
  await waitFor(() => expect(within(dialog).queryByRole("button", { name: "Saving" })).toBeNull());
}
const sent = () => stubs.send.mock.calls.map(([args]) => args);

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  stubs.send.mockReset();
  stubs.banks = [];
  stubs.t = (key) => key;
  stubs.locale = "en";
  toast.success.mockClear();
  toast.error.mockClear();
});

test("clearing requires choosing its bank, even when only one is offered", async () => {
  stubs.banks = [bank("bank1", "Operating bank")];
  stubs.send.mockResolvedValue("payment1");
  const dialog = clearing();
  expect(button(dialog, "Clear").disabled).toBe(true);
  await choose(dialog, "Operating bank");
  await submit(dialog, "Clear");
  expect(sent()[0]).toMatchObject({ orgId: "org1", chequeId: "c1", bankAccountId: "bank1" });
});

test("a lost clearing answer keeps the bank and the key, and a refusal releases both", async () => {
  stubs.banks = [bank("bank1", "First bank"), bank("bank2", "Second bank")];
  stubs.send
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockRejectedValueOnce(new ConvexError({ code: "CHEQUE_CLEAR_BANK_INVALID", message: "The selected bank account is inactive." }))
    .mockResolvedValue("payment1");
  const dialog = clearing();
  await choose(dialog, "First bank");
  await submit(dialog, "Clear");
  expect(picker(dialog).disabled).toBe(true);
  await submit(dialog, "Clear");
  expect(picker(dialog).disabled).toBe(false);
  await choose(dialog, "Second bank");
  await submit(dialog, "Clear");
  const [first, retry, fresh] = sent();
  expect(retry).toEqual(first);
  expect(fresh.bankAccountId).toBe("bank2");
  expect(fresh.idempotencyKey).not.toBe(first.idempotencyKey);
});

test("a clearing to be sent again names its bank when that is no longer offered", async () => {
  stubs.banks = [bank("bank1", "First bank")];
  stubs.send.mockImplementationOnce(async () => {
    stubs.banks = [];
    throw new TypeError("Failed to fetch");
  });
  const dialog = clearing();
  await choose(dialog, "First bank");
  await submit(dialog, "Clear");
  expect(within(dialog).getByRole("status").textContent).toBe("ChequeClearRetryBank First bank");
});

test("a fee on a returned cheque asks which bank took it", async () => {
  stubs.banks = [bank("fee-bank", "Fee bank")];
  stubs.send.mockResolvedValue(undefined);
  const dialog = returning("CLEARED");
  fireEvent.change(within(dialog).getByLabelText("BankFeeMinorOptional"), { target: { value: "500" } });
  expect(button(dialog, "Return").disabled).toBe(true);
  await choose(dialog, "Fee bank");
  await submit(dialog, "Return");
  expect(sent()[0]).toMatchObject({ orgId: "org1", chequeId: "c1", bankFeeMinor: 500, bankFeeBankAccountId: "fee-bank" });
});

test.each([
  ["HELD", "CHEQUE_ALREADY_RETURNED", "ServerError_CHEQUE_ALREADY_RETURNED"],
  ["CLEARED", "CHEQUE_BANK_FEE_INVALID", "ServerError_CHEQUE_BANK_FEE_INVALID"],
] as const)("a coded refusal of a %s cheque is said in Arabic, not as raw JSON: %s", async (status, code, key) => {
  const arabic: Readonly<Record<string, string>> = salesAr;
  stubs.locale = "ar";
  stubs.t = (one) => (one.startsWith("ServerError_") ? arabic[one] ?? one : one);
  stubs.send.mockRejectedValue(new ConvexError({ code, message: "In English." }));
  await submit(returning(status), "Return");
  expect(arabic[key]).toMatch(/[\u0600-\u06FF]/);
  expect(toast.error).toHaveBeenCalledWith(arabic[key]);
});

test("a refusal of a deposit that has only English words is not shown to someone who reads Arabic", async () => {
  stubs.locale = "ar";
  stubs.t = (one) => (one === "UnexpectedError" ? commonAr.UnexpectedError : one);
  stubs.send.mockRejectedValue(new ConvexError("Only held cheques can be deposited."));
  render(<DepositChequeDialog cheque={cheque("HELD")} who="Layla Haddad" amount="20,000" track={track} onOpenChange={() => {}} />);
  await submit(screen.getByRole("dialog"), "ChequesDepositDo");
  expect(commonAr.UnexpectedError).toMatch(/[\u0600-\u06FF]/);
  expect(toast.error).toHaveBeenCalledWith(commonAr.UnexpectedError);
});

test("a return refused for its key is sent next with a new one, and one whose answer was lost with the same", async () => {
  stubs.send
    .mockRejectedValueOnce(new ConvexError({ code: "CHEQUE_RETURN_KEY_CONFLICT", message: "Already sent with other details." }))
    .mockRejectedValueOnce(new Error("connection lost"))
    .mockResolvedValue(undefined);
  const dialog = returning("CLEARED");
  for (let time = 0; time < 3; time += 1) await submit(dialog, "Return");
  const [refused, lost, again] = sent().map(({ idempotencyKey }) => idempotencyKey);
  expect(lost).not.toBe(refused);
  expect(again).toBe(lost);
});

test("a lost answer about a return with a fee freezes its reason, its fee and its bank", async () => {
  stubs.banks = [bank("fee-bank", "Fee bank")];
  stubs.send
    .mockImplementationOnce(async () => {
      stubs.banks = [];
      throw new TypeError("Failed to fetch");
    })
    .mockResolvedValue(undefined);
  const dialog = returning("CLEARED");
  const reason = within(dialog).getByPlaceholderText<HTMLTextAreaElement>("ReturnReason");
  const fee = within(dialog).getByLabelText<HTMLInputElement>("BankFeeMinorOptional");
  fireEvent.change(reason, { target: { value: "Bounced" } });
  fireEvent.change(fee, { target: { value: "500" } });
  await choose(dialog, "Fee bank");
  await submit(dialog, "Return");
  expect(within(dialog).getByRole("status").textContent).toBe("ChequeReturnRetrySameDetails Fee bank");
  expect([reason.disabled, fee.disabled, picker(dialog).disabled]).toEqual([true, true, true]);
  await submit(dialog, "Return");
  expect(sent()[1]).toEqual(sent()[0]);
});
