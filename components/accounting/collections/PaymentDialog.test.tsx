/** SCRUM-1207: what is typed for one debt never reaches another, and each debt's payment keeps its own identity until it succeeds. */
import { useState } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { PaymentDialog } from "./PaymentDialog";

type Sent = { receivableId: string; amount: number; reference?: string; notes?: string; method: string; bankAccountId?: string; idempotencyKey: string };
const recordPayment = vi.hoisted(() => vi.fn<(sent: Sent) => Promise<unknown>>());
const offered = vi.hoisted(() => ({ banks: [] as unknown[] }));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", () => ({
  useQuery: (_: never, args: unknown) =>
    args === "skip" ? undefined : { banks: offered.banks, truncated: false },
  useMutation: () => recordPayment,
}));

const debt = (id: string) => ({
  _id: id as Id<"receivables">,
  customerName: `Customer ${id}`,
  title: `Debt ${id}`,
  sourceType: "OTHER" as const,
  outstandingAmount: 500,
});

/** The window stays mounted while it is closed, as on the page. */
function Debts() {
  const [open, setOpen] = useState<ReturnType<typeof debt> | null>(null);
  return (
    <>
      {["one", "two"].map((id) => (
        <button key={id} onClick={() => setOpen(debt(id))}>{`pay ${id}`}</button>
      ))}
      <PaymentDialog receivable={open} onOpenChange={(now) => !now && setOpen(null)} />
    </>
  );
}

const openFor = async (id: string) => {
  fireEvent.click(screen.getByText(`pay ${id}`));
  return within(await screen.findByRole("dialog"));
};
type Window = Awaited<ReturnType<typeof openFor>>;
const field = (window: Window, name: RegExp) => window.getByPlaceholderText<HTMLInputElement>(name);
const type = (window: Window, name: RegExp, value: string) => fireEvent.change(field(window, name), { target: { value } });
const cancel = async (window: Window) => {
  fireEvent.click(window.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const choose = async (window: Window, list: string, option: RegExp) => {
  fireEvent.keyDown(window.getByRole("combobox", { name: list }), { key: "ArrowDown" });
  fireEvent.click(await screen.findByRole("option", { name: option }));
};
/** Sends and waits for the answer, which leaves the button ready again or the window closed. */
async function send(window: Window, button = "Record") {
  const before = recordPayment.mock.calls.length;
  fireEvent.click(window.getByRole("button", { name: button }));
  await waitFor(() => expect(recordPayment).toHaveBeenCalledTimes(before + 1));
  await waitFor(() => expect(screen.queryByRole("button", { name: "Saving" })).toBeNull());
  return recordPayment.mock.calls[before][0];
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  offered.banks = [{ _id: "bank-a", name: "Bank A", currency: "JOD" }];
  recordPayment.mockReset().mockResolvedValue("payment");
  render(<Debts />);
});
afterEach(cleanup);

test("what was typed for one debt is gone when another is opened", async () => {
  const first = await openFor("one");
  type(first, /^AmountDue/, "120");
  type(first, /^Reference/, "R-1");
  type(first, /^NotesLabel/, "for debt one");
  await choose(first, "PaymentMethodLabel", /Bank Transfer/);
  await choose(first, "ReceiptBankAccount", /Bank A/);
  await cancel(first);

  const second = await openFor("two");
  expect([/^AmountDue/, /^Reference/, /^NotesLabel/].map((name) => field(second, name).value)).toEqual(["", "", ""]);
  expect(second.queryByRole("combobox", { name: "ReceiptBankAccount" })).toBeNull();
  type(second, /^AmountDue/, "30");
  expect(await send(second)).toMatchObject({ receivableId: "two", amount: 30, method: "CASH", reference: undefined, notes: undefined });
});

test("a bank payment whose answer was lost is sent again with its bank, also when the bank is no longer offered", async () => {
  recordPayment.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const window = await openFor("one");
  type(window, /^AmountDue/, "120");
  await choose(window, "PaymentMethodLabel", /Bank Transfer/);
  await choose(window, "ReceiptBankAccount", /Bank A/);
  const lost = await send(window);
  expect(lost).toMatchObject({ method: "BANK_TRANSFER", bankAccountId: "bank-a" });
  await cancel(window);
  offered.banks = [];
  expect(await send(await openFor("one"), "DuesSendAgain")).toEqual(lost);
});

test("a retry for one debt keeps its identity, also after the window was closed, and the next debt gets another", async () => {
  recordPayment.mockRejectedValue(new TypeError("Failed to fetch"));
  const first = await openFor("one");
  type(first, /^AmountDue/, "120");
  const lost = await send(first);
  expect(await send(first, "DuesSendAgain")).toEqual(lost);
  await cancel(first);

  const second = await openFor("two");
  type(second, /^AmountDue/, "120");
  expect((await send(second)).idempotencyKey).not.toBe(lost.idempotencyKey);
  await cancel(second);

  recordPayment.mockResolvedValue("payment");
  const again = await openFor("one");
  expect(await send(again, "DuesSendAgain")).toEqual(lost);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  const later = await openFor("one");
  type(later, /^AmountDue/, "10");
  expect((await send(later)).idempotencyKey).not.toBe(lost.idempotencyKey);
});
