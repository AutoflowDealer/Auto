/** The approvals page as a person uses it: real words, the server's answers invented. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { OrgId, Request } from "./approvalItems";

const mock = vi.hoisted(() => ({
  mutate: vi.fn(),
  answers: new Map<string, unknown>(),
  listeners: new Set<() => void>(),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const { useReducer, useEffect } = await import("react");
  const useAnswers = () => {
    const [, again] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      mock.listeners.add(again);
      return () => void mock.listeners.delete(again);
    }, []);
  };
  return {
    useQuery: (ref: never, args: unknown) => {
      useAnswers();
      return args === "skip" ? undefined : mock.answers.get(getFunctionName(ref));
    },
    useQueries: (asked: Record<string, { query: never }>) => {
      useAnswers();
      return Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, mock.answers.get(getFunctionName(query))]));
    },
    useMutation: (ref: never) => (args: unknown) => mock.mutate(getFunctionName(ref), args),
  };
});
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ code: "JOD" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({ timezone: "Asia/Amman" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/payments/PaymentMethodSelect", async (original) => ({
  ...(await original<typeof import("@/components/payments/PaymentMethodSelect")>()),
  PaymentMethodSelect: ({ onValueChange }: { onValueChange: (method: string) => void }) => (
    <>
      {["CASH", "BANK_TRANSFER", "CARD"].map((method) => (
        <button key={method} type="button" onClick={() => onValueChange(method)}>
          {method}
        </button>
      ))}
    </>
  ),
}));
vi.mock("@/components/deposits/DepositReceiptBankPicker", async (original) => ({
  ...(await original<typeof import("@/components/deposits/DepositReceiptBankPicker")>()),
  DepositReceiptBankPicker: ({ onChange }: { onChange: (id: string) => void }) => (
    <button type="button" onClick={() => onChange("bank1")}>
      Sample Bank
    </button>
  ),
}));

import { ApprovalsView } from "./ApprovalsView";

const FEED = "approvalFeed:waiting";
const orgId = "org1" as OrgId;
const request = (kind: Request["kind"], id: string, more: Partial<Request> = {}): Request =>
  ({ kind, id, askedAt: Date.now() - 3_600_000, askedByName: "Dana", currency: "JOD", waitsForOther: false, ...more }) as Request;
const price = request("PROFIT", "p1", { vehicleLabel: "Kia Sportage", amount: 15400, requestedProfit: 400, minimumProfit: 600 });
const deposit = request("DEPOSIT", "d1", { customerName: "Layla", amount: 500 });
const balance = request("CASH_BALANCE", "b1", { vehicleLabel: "Hyundai Tucson", customerName: "Omar", amount: 2500, invoiceAmount: 17900, paidAmount: 15400 });
const refund = request("REFUND", "r1", { customerName: "Sara", amount: 1250 });
const edit = request("VEHICLE_EDIT", "e1", { requestType: "UPDATE", vehicleLabel: "Toyota Corolla", amount: 13500 });
const newCar = request("VEHICLE_EDIT", "e2", { requestType: "CREATE", vehicleLabel: "Nissan Leaf", amount: 14900 });
const status = request("VEHICLE_STATUS", "s1", { requestType: "RESERVED", vehicleLabel: "Kia Rio" });
const collection = request("COLLECTION", "l1", { requestType: "REFUND", customerName: "Huda", amount: 300 });
const noCosts = request("NO_COSTS", "a1", { applicationId: "a1" as Request["applicationId"], declarationVersion: 3, subject: "D-001042" });

const feed = (items: Request[], more: object = {}) => ({ items, cappedKinds: [], unreadKinds: [], ...more });
const push = (name: string, value: unknown) =>
  act(() => {
    mock.answers.set(name, value);
    mock.listeners.forEach((again) => again());
  });
const show = (items?: Request[], more?: object, can = { deals: true, cars: true, customers: true }) => {
  if (items) mock.answers.set(FEED, feed(items, more));
  return render(<ApprovalsView orgId={orgId} can={can} moneyOnly={false} />);
};
const press = (name: string | RegExp, where: ReturnType<typeof within> | typeof screen = screen) => fireEvent.click(where.getByRole("button", { name }));
const dialog = () => within(screen.getByRole("dialog"));
const send = async (name: string | RegExp) => {
  await act(async () => press(name, dialog()));
};
/** Without the non-breaking space inside an amount. */
const page = () => (document.body.textContent ?? "").replaceAll("\u00a0", " ");
/** A value in a button's words is kept apart from their direction by U+2068. */
const APPROVE_PRICE = /^Approve \u206815,400/;
const NOTHING = "No requests are waiting for you.";

beforeEach(() => {
  mock.mutate.mockReset().mockResolvedValue(null);
  mock.answers.clear();
  mock.answers.set("approvals:listPendingApprovals", [{ _id: "p1", listPrice: 15000, vehicleVin: "VIN1" }]);
  mock.answers.set("retainedCreditRefunds:listRetainedCreditRefundApprovalQueue", { page: [{ _id: "r1", method: "CASH" }] });
  mock.answers.set("cashBalanceViews:listCashBalancePendingApprovals", { page: [{ approvalId: "b1", decisionMode: "MAY_DECIDE" }] });
  mock.answers.set("vehicleEdits:listPending", [
    { _id: "e1", payload: { sellingPrice: 13500, color: "Black" }, vehicle: { sellingPrice: 13900, color: "Black" } },
    { _id: "e2", payload: { make: "Nissan", sourceType: "STOCK" }, vehicle: null },
  ]);
  mock.answers.set("deposits:listReceiptBankOptions", { banks: [{ _id: "bank1", currency: "JOD", name: "Sample Bank" }], truncated: false });
});
afterEach(cleanup);

test("nothing waiting is said only after the whole answer has arrived", () => {
  show();
  expect(screen.getByTestId("approvals-loading")).toBeTruthy();
  expect(page()).not.toContain(NOTHING);
  push(FEED, feed([], { unreadKinds: ["REFUND"] }));
  expect(page()).not.toContain(NOTHING);
  expect(screen.getByTestId("approvals-partial").textContent).toContain("Money back to a customer");
  push(FEED, feed([], { cappedKinds: ["DEPOSIT"] }));
  expect(page()).not.toContain(NOTHING);
  push(FEED, feed([]));
  expect(page()).toContain(NOTHING);
});

test("a failed read says so, never that nothing waits, and can be asked again", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock.answers.set(FEED, new Error("PRIVATE_DETAIL"));
  show();
  expect(screen.getByRole("alert").textContent).toContain("could not be loaded");
  expect(page()).not.toContain(NOTHING);
  expect(page()).not.toContain("PRIVATE_DETAIL");
  mock.answers.set(FEED, feed([price]));
  press("Try again");
  await waitFor(() => expect(page()).toContain("Kia Sportage"));
  vi.restoreAllMocks();
});

test("a cut or partly read list never gives its count as the final one", () => {
  show([price, deposit], { cappedKinds: ["DEPOSIT"] });
  expect(page()).toContain("Request 1 of at least 2");
  push(FEED, feed([price, deposit], { unreadKinds: ["REFUND"] }));
  expect(page()).toContain("Request 1 of at least 2");
  push(FEED, feed([price, deposit]));
  expect(page()).toContain("Request 1 of 2 waiting");
});

test("the oldest request is asked in full, the others wait under it in order", () => {
  show([price, deposit, refund]);
  expect(within(document.querySelector("section")!).getByRole("heading").textContent).toContain("15,400");
  expect([...document.querySelectorAll("summary")].map((row) => row.textContent)).toEqual([
    expect.stringContaining("Layla"),
    expect.stringContaining("Sara"),
  ]);
  expect(page()).toContain("VIN1");
  expect(page()).toContain("The car may be sold at this price");
});

test("a request that waits for somebody else has no answer here and is not counted", async () => {
  show([{ ...balance, waitsForOther: true }, price]);
  expect(page()).toContain("One request is waiting for your decision");
  fireEvent.click(screen.getByText("Waiting for someone else"));
  fireEvent.click(await screen.findByText("Hyundai Tucson", { exact: false, selector: "summary *" }));
  push(FEED, feed([{ ...balance, waitsForOther: true }]));
  expect(page()).toContain(NOTHING);
  expect(screen.queryByRole("button", { name: /Approve|Refuse/ })).toBeNull();
});

test("a request that cannot be approved says why first, and can still be refused", async () => {
  show([{ ...refund, approvalBlocked: true }, { ...balance, approvalBlocked: true }]);
  expect(page()).toContain("Returning money here is off during the pilot");
  expect(document.querySelector("summary")!.textContent).toContain("Approving is off for now");
  expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  press("Refuse");
  await send("Refuse");
  expect(mock.mutate).toHaveBeenCalledWith(
    "retainedCreditRefunds:respondToRetainedCreditRefund",
    expect.objectContaining({ requestId: "r1", status: "REJECTED" }),
  );
});

test("approval that is switched off while its dialog is open cannot be sent any more", () => {
  show([refund]);
  press(/^Approve returning/);
  push(FEED, feed([{ ...refund, approvalBlocked: true }]));
  expect(dialog().queryByRole("button", { name: /^Approve/ })).toBeNull();
  expect(dialog().getByRole("alert").textContent).toContain("off during the pilot");
});

const PLAIN: [Request, string, string | RegExp, string, object][] = [
  [price, "APPROVED", APPROVE_PRICE, "approvals:respondToApproval", { orgId, requestId: "p1", status: "APPROVED" }],
  [price, "REJECTED", "Refuse", "approvals:respondToApproval", { orgId, requestId: "p1", status: "REJECTED" }],
  [noCosts, "APPROVED", "Confirm nothing was spent", "cashDealCloseout:confirmNoCosts", { orgId, applicationId: "a1", expectedVersion: 3 }],
  [edit, "APPROVED", "Approve the change", "vehicleEdits:resolve", { orgId, requestId: "e1", status: "APPROVED" }],
  [edit, "REJECTED", "Refuse", "vehicleEdits:resolve", { orgId, requestId: "e1", status: "REJECTED" }],
  [newCar, "APPROVED", "Approve and add it", "vehicleEdits:resolve", { orgId, requestId: "e2", status: "APPROVED" }],
  [status, "APPROVED", "Approve the new status", "vehicleRequests:resolve", { orgId, requestId: "s1", status: "APPROVED" }],
  [status, "REJECTED", "Refuse", "vehicleRequests:resolve", { orgId, requestId: "s1", status: "REJECTED" }],
];
test.each(PLAIN)("%o %s is sent as its own mutation expects", async (item, _status, button, mutation, args) => {
  show([item]);
  press(button);
  expect(mock.mutate).not.toHaveBeenCalled();
  await send(button);
  expect(mock.mutate.mock.calls).toEqual([[mutation, args]]);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(page()).toContain(NOTHING);
});

const KEYED: [Request, string | RegExp, string, object][] = [
  [refund, /^Approve returning/, "retainedCreditRefunds:respondToRetainedCreditRefund", { orgId, requestId: "r1", status: "APPROVED" }],
  [collection, "Approve returning it", "collections:respondToApproval", { orgId, requestId: "l1", status: "APPROVED" }],
  [balance, /still owing$/, "cashSaleBalanceApprovals:decideBalanceApproval", { orgId, approvalId: "b1", status: "APPROVED", decisionNotes: undefined }],
];
test.each(KEYED)("%o keeps its retry key after a lost answer, also over a refetch and another request", async (item, button, mutation, args) => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock.mutate.mockRejectedValueOnce(new Error("lost"));
  show([item, price]);
  press(button);
  await send(button);
  expect(dialog().getByText(/could not confirm that your decision was recorded/)).toBeTruthy();
  press("Go back", dialog());
  push(FEED, feed([price, { ...item }]));
  press(APPROVE_PRICE);
  press("Go back", dialog());
  push(FEED, feed([{ ...item }, price]));
  press(button);
  await send(button);
  const [first, second] = mock.mutate.mock.calls;
  expect(first).toEqual([mutation, { ...args, idempotencyKey: expect.any(String) }]);
  expect(second).toEqual(first);
  vi.restoreAllMocks();
});

test("no cost confirmation offers no refusal, only the way to the deal", () => {
  show([noCosts]);
  expect(screen.queryByRole("button", { name: "Refuse" })).toBeNull();
  expect(screen.getByRole("link", { name: /There was a cost/ }).getAttribute("href")).toContain("a1");
});

test("a deposit needs how it arrived, and its bank where a bank is needed", async () => {
  show([deposit]);
  press("Yes, record it");
  await send("Yes, record it");
  expect(dialog().getByText("Choose how the money arrived.")).toBeTruthy();
  press("BANK_TRANSFER", dialog());
  await send("Yes, record it");
  expect(dialog().getByText("Choose the bank it arrived in.")).toBeTruthy();
  press("Sample Bank", dialog());
  press("CARD", dialog());
  await send("Yes, record it");
  expect(mock.mutate).not.toHaveBeenCalled();
  press("Sample Bank", dialog());
  await send("Yes, record it");
  expect(mock.mutate.mock.calls).toEqual([
    ["depositRequests:confirm", { orgId, requestId: "d1", amount: 500, method: "CARD", bankAccountId: "bank1", idempotencyKey: expect.any(String) }],
  ]);
});

test("a cash deposit is recorded without a bank", async () => {
  show([deposit]);
  press("Yes, record it");
  press("BANK_TRANSFER", dialog());
  press("Sample Bank", dialog());
  press("CASH", dialog());
  await send("Yes, record it");
  expect(mock.mutate).toHaveBeenCalledWith("depositRequests:confirm", expect.objectContaining({ method: "CASH", bankAccountId: undefined }));
});

test("a deposit that did not arrive needs a reason, which outlives the dialog and a refetch", async () => {
  show([deposit]);
  press("It did not arrive");
  await send("Record that it did not arrive");
  expect(mock.mutate).not.toHaveBeenCalled();
  expect(dialog().getByText("Write why you refuse it.")).toBeTruthy();
  fireEvent.change(dialog().getByRole("textbox"), { target: { value: " no transfer " } });
  press("Go back", dialog());
  push(FEED, feed([price, { ...deposit }]));
  push(FEED, feed([{ ...deposit }]));
  press("It did not arrive");
  expect(dialog().getByRole<HTMLTextAreaElement>("textbox").value).toBe(" no transfer ");
  await send("Record that it did not arrive");
  expect(mock.mutate.mock.calls).toEqual([["depositRequests:reject", { orgId, requestId: "d1", reason: "no transfer" }]]);
});

test("after a lost answer about a balance only the same answer can follow, until the server refuses it", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock.mutate.mockRejectedValueOnce(new Error("lost"));
  show([balance]);
  press("Refuse");
  await send("Refuse");
  expect(mock.mutate).not.toHaveBeenCalled();
  fireEvent.change(dialog().getByRole("textbox"), { target: { value: "too much" } });
  await send("Refuse");
  expect(dialog().queryByRole("textbox")).toBeNull();
  expect(dialog().getByText(/Send the same one again/)).toBeTruthy();
  press("Go back", dialog());
  press(/^Approve with/);
  mock.mutate.mockRejectedValueOnce(new ConvexError("Cannot decide it now"));
  await send("Refuse");
  expect(mock.mutate.mock.calls[1]).toEqual(mock.mutate.mock.calls[0]);
  expect(dialog().getByText(/Cannot decide it now/)).toBeTruthy();
  expect(dialog().getByRole("textbox")).toBeTruthy();
  await send("Refuse");
  expect(mock.mutate.mock.calls[2][1].idempotencyKey).not.toBe(mock.mutate.mock.calls[0][1].idempotencyKey);
  vi.restoreAllMocks();
});

test("a request somebody else decided meanwhile is said plainly and leaves the list", async () => {
  mock.mutate.mockRejectedValueOnce(new ConvexError("Request already resolved"));
  show([price, deposit]);
  press(APPROVE_PRICE);
  await send(APPROVE_PRICE);
  expect(dialog().getByRole("alert").textContent).toContain("already decided or withdrawn");
  expect(dialog().queryByRole("button", { name: /^Approve/ })).toBeNull();
  expect(page()).toContain("One request is waiting");
  expect(page()).not.toContain("What you decided now");
});

test("the open request that somebody else decides stays readable in its dialog", () => {
  show([price, deposit]);
  press(APPROVE_PRICE);
  push(FEED, feed([deposit]));
  push("approvals:listPendingApprovals", []);
  expect(dialog().getByText("VIN1")).toBeTruthy();
});

test("a new car whose owner is not named cannot be approved without naming them", async () => {
  mock.answers.set("vehicleEdits:listPending", [{ _id: "e2", payload: { make: "Nissan" }, vehicle: null }]);
  show([newCar]);
  press("Approve and add it");
  expect(dialog().getByRole("group", { name: dictionaries.en.VehicleApprovalChooseOwnership })).toBeTruthy();
  await send("Approve and add it");
  expect(mock.mutate).not.toHaveBeenCalled();
  expect(dialog().getByText(/Say who owns the car/)).toBeTruthy();
});

test("a new car is not approved before the rest of its request is read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock.answers.delete("vehicleEdits:listPending");
  show([newCar]);
  press("Approve and add it");
  await send("Approve and add it");
  expect(dialog().getByText(/Wait until the rest/)).toBeTruthy();
  push("vehicleEdits:listPending", new Error("no"));
  await send("Approve and add it");
  expect(dialog().getByText(/before we know what it changes/)).toBeTruthy();
  expect(mock.mutate).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});

test("a car edit shows what changes, and only that", () => {
  show([edit]);
  const facts = [...document.querySelectorAll("dt")].map((name) => name.textContent);
  expect(facts).toEqual(["Car", "Price"]);
  expect(page()).toMatch(/13,900.*becomes.*13,500/);
});

test("a figure the server withheld is said to be withheld", () => {
  show([{ ...edit, withheld: "COST" } as Request]);
  expect(page()).toContain("Some figures are not shown to you.");
});

test("links go only to pages this person may open", () => {
  const car = { ...price, vehicleId: "v1" as Request["vehicleId"], applicationId: "a1" as Request["applicationId"] };
  show([car], {}, { deals: false, cars: false, customers: false });
  expect(screen.queryByRole("link")).toBeNull();
  cleanup();
  show([car], {}, { deals: false, cars: true, customers: true });
  expect(screen.getByRole("link").getAttribute("href")).toBe("/org1/vehicles?highlightId=v1");
});

const ELSEWHERE: [Request["kind"], string, string][] = [
  ["CASH_DRAWER", "Open collections", "/org1/accounting?section=receivables"],
  ["MANUAL_JOURNAL", "Open manual entries", "/org1/accounting?section=journal"],
  ["PAYROLL", "Open payroll", "/org1/payroll"],
];
test.each(ELSEWHERE)("%s is only led to, after everything that is decided here", (kind, name, href) => {
  show([request(kind, "x1", { subject: "2026-11", amount: 850, difference: -20 }), price]);
  expect(document.querySelector("section")!.textContent).toContain("Kia Sportage");
  push(FEED, feed([request(kind, "x1", { subject: "2026-11", amount: 850, difference: -20 })]));
  expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(href);
  expect(screen.queryByRole("button", { name: /Approve|Refuse/ })).toBeNull();
});

test("what was decided since the page opened stays in a closed list", async () => {
  show([price]);
  press("Refuse");
  await send("Refuse");
  fireEvent.click(screen.getByText("What you decided now"));
  expect((await screen.findByTestId("approvals-decided")).textContent).toMatch(/Kia Sportage.*Refused/);
});

test("a request keeps the currency it was asked in", () => {
  show([{ ...price, currency: "USD" }]);
  expect(page()).toContain("15,400 USD");
  expect(page()).not.toContain("JOD");
});
