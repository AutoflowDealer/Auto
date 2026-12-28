/** SCRUM-1207: a replacement typed for one cheque never reaches the next one. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import type { ChequeRow } from "./collectionShared";
import { ReplaceChequeDialog } from "./ReplaceChequeDialog";

const send = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({ useMutation: () => send, useQueries: () => ({ currency: "JOD" }) }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({ useLanguage: () => ({ t: (key: string) => key, locale: "en" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const cheque = (id: string, chequeNumber: string): ChequeRow => ({
  _id: id as Id<"postDatedCheques">,
  _creationTime: 0,
  orgId: "org1" as Id<"organizations">,
  customerId: "customer1" as Id<"customers">,
  customerName: "Layla Haddad",
  bank: "First Example Bank",
  chequeNumber,
  chequeDate: Date.UTC(2026, 11, 22),
  amount: 600,
  status: "RETURNED",
  createdBy: "me" as Id<"users">,
  createdAt: 0,
  updatedAt: 0,
});
const track = <T,>(answer: Promise<T>) => answer;
const FIRST = cheque("first", "000101");
const SECOND = cheque("second", "000202");
const FIELDS = ["Bank", "ChequeNumber", "ExpPrepaidAmountInput"] as const;
const typed = () => FIELDS.map((name) => screen.getByLabelText<HTMLInputElement>(name).value);
const day = () => screen.getByLabelText<HTMLInputElement>("ChequesField_date");

afterEach(() => {
  cleanup();
  send.mockReset();
});

test("what was typed for one cheque is gone when another one is opened", async () => {
  const view = render(<ReplaceChequeDialog cheque={FIRST} track={track} onOpenChange={() => {}} />);
  const usual = day().value;
  for (const [name, value] of [["Bank", "Second Example Bank"], ["ChequeNumber", "77"], ["ExpPrepaidAmountInput", "450"]])
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  fireEvent.change(day(), { target: { value: "2027-02-01" } });
  view.rerender(<ReplaceChequeDialog cheque={null} track={track} onOpenChange={() => {}} />);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  view.rerender(<ReplaceChequeDialog cheque={SECOND} track={track} onOpenChange={() => {}} />);
  expect(screen.getByRole("dialog").textContent).toContain("000202");
  expect(typed()).toEqual(["", "", ""]);
  expect(day().value).toBe(usual);
});

test("the replacement is sent for the cheque in the window, as it was reviewed", async () => {
  send.mockResolvedValue("new");
  const closed = vi.fn();
  render(<ReplaceChequeDialog cheque={SECOND} track={track} onOpenChange={closed} />);
  for (const [name, value] of [["Bank", "Second Example Bank"], ["ChequeNumber", "77"], ["ExpPrepaidAmountInput", "450"]])
    fireEvent.change(screen.getByLabelText(name), { target: { value } });
  fireEvent.change(day(), { target: { value: "2027-02-01" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Replace" }));
  await waitFor(() => expect(closed).toHaveBeenCalledWith(false));
  expect(send.mock.calls).toEqual([[{
    orgId: "org1", chequeId: "second", expectedStatus: "RETURNED", expectedFace: null,
    bank: "Second Example Bank", chequeNumber: "77", chequeDate: Date.UTC(2027, 1, 1), amount: 450,
  }]]);
});
