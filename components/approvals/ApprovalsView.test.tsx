/** The approvals page as a person uses it: real words, the server's answers invented. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import {
  ALL, APPROVE_PRICE, EDITS, FEED, NONE, balance, collection, deposit, dialog, edit, feed, mock, newCar, noCosts, orgId, page, press,
  price, push, refund, request, resetAnswers, send, status, type,
} from "./__fixtures__/approvalsPageFixture";
import type { Request } from "./approvalItems";

vi.mock("convex/react", async () => (await import("./__fixtures__/approvalsPageFixture")).convexReact());
vi.mock("@/components/providers/LanguageProvider", async () => ({
  useLanguage: (await import("./__fixtures__/approvalsPageFixture")).useEnglish,
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ code: "JOD" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({ timezone: "Asia/Amman", currency: "JOD" }) }));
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

const show = (items?: Request[], more?: object, can = ALL) => {
  if (items) mock.answers.set(FEED, feed(items, more));
  return render(<ApprovalsView orgId={orgId} can={can} moneyOnly={false} />);
};
const NOTHING = "No requests are waiting for you.";

beforeEach(resetAnswers);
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
    expect.stringContaining("Already decided"),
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

test("your own price needs another approver and you can still refuse it", async () => {
  show([{ ...price, approvalBlocked: true, ownPriceRequest: true }]);
  expect(page()).toContain("Someone else must approve the price you requested");
  expect(screen.queryByRole("button", { name: APPROVE_PRICE })).toBeNull();
  press("Refuse");
  await send("Refuse");
  expect(mock.mutate).toHaveBeenCalledWith("approvals:respondToApproval", {
    orgId, requestId: "p1", status: "REJECTED",
  });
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
  press("Check your last answer");
  await send("Send the same again");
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
  type(" no transfer ");
  press("Go back", dialog());
  push(FEED, feed([price, { ...deposit }]));
  push(FEED, feed([{ ...deposit }]));
  press("It did not arrive");
  expect(dialog().getByRole<HTMLTextAreaElement>("textbox").value).toBe(" no transfer ");
  await send("Record that it did not arrive");
  expect(mock.mutate.mock.calls).toEqual([["depositRequests:reject", { orgId, requestId: "d1", reason: "no transfer" }]]);
});

test("the reason for refusing a balance goes, trimmed, as its decision notes", async () => {
  show([balance]);
  press("Refuse");
  type("  no guarantee  ");
  await send("Refuse");
  expect(mock.mutate).toHaveBeenCalledWith(
    "cashSaleBalanceApprovals:decideBalanceApproval",
    expect.objectContaining({ status: "REJECTED", decisionNotes: "no guarantee" }),
  );
});

test("a balance the server refused to decide is sent again as a new attempt", async () => {
  mock.mutate.mockRejectedValueOnce(new ConvexError("Cannot decide it now"));
  show([balance]);
  press("Refuse");
  await send("Refuse");
  expect(mock.mutate).not.toHaveBeenCalled();
  type("too much");
  await send("Refuse");
  await send("Refuse");
  const [first, second] = mock.mutate.mock.calls;
  expect(second[1].idempotencyKey).not.toBe(first[1].idempotencyKey);
});

test("a request somebody else decided meanwhile is said plainly and leaves the list", async () => {
  mock.mutate.mockRejectedValueOnce(new ConvexError("Request already resolved"));
  show([price, deposit]);
  press(APPROVE_PRICE);
  await send(APPROVE_PRICE);
  expect(dialog().getByRole("alert").textContent).toContain("already decided or withdrawn");
  expect(dialog().queryByRole("button", { name: /^Approve/ })).toBeNull();
  expect(page()).toContain("One request is waiting");
  fireEvent.click(screen.getByText("Already decided"));
  await screen.findByText("Loading the decisions…");
  expect(screen.queryByTestId("approvals-decided")).toBeNull();
});

test("a new car whose owner is not named cannot be approved without naming them", async () => {
  mock.answers.set(EDITS, [{ _id: "e2", payload: { make: "Nissan" }, vehicle: null }]);
  show([newCar]);
  press("Approve and add it");
  expect(dialog().getByRole("group", { name: dictionaries.en.VehicleApprovalChooseOwnership })).toBeTruthy();
  await send("Approve and add it");
  expect(mock.mutate).not.toHaveBeenCalled();
  expect(dialog().getByText(/Say who owns the car/)).toBeTruthy();
});

test("a new car is not approved before the rest of its request is read", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  mock.answers.delete(EDITS);
  show([newCar]);
  press("Approve and add it");
  await send("Approve and add it");
  expect(dialog().getByText(/Wait until the rest/)).toBeTruthy();
  push(EDITS, new Error("no"));
  expect(dialog().queryByRole("button", { name: "Approve and add it" })).toBeNull();
  expect(dialog().getByText(/before the rest of the request is read/)).toBeTruthy();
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
  show([{ ...edit, withheld: ["COST"] }]);
  expect(page()).toContain("Some figures are not shown to you.");
});

test("links go only to pages this person may open", () => {
  const car = { ...price, vehicleId: "v1" as Request["vehicleId"], applicationId: "a1" as Request["applicationId"] };
  show([car], {}, NONE);
  expect(screen.queryByRole("link")).toBeNull();
  cleanup();
  show([car], {}, { ...ALL, deals: false });
  expect(screen.getByRole("link").getAttribute("href")).toBe("/org1/vehicles?highlightId=v1");
});

test("what is decided elsewhere comes after everything that is decided here", () => {
  const drawer = request("CASH_DRAWER", "x1", { subject: "2026-11", amount: 850, difference: -20 });
  show([drawer, price]);
  expect(document.querySelector("section")!.textContent).toContain("Kia Sportage");
  push(FEED, feed([drawer]));
  expect(screen.queryByRole("button", { name: /Approve|Refuse/ })).toBeNull();
});

test("what was decided since the page opened stays in the closed row at the foot", async () => {
  show([price]);
  press("Refuse");
  await send("Refuse");
  fireEvent.click(screen.getByText("Already decided"));
  expect((await screen.findByTestId("approvals-decided")).textContent).toMatch(/Kia Sportage.*Refused/);
});

test("a request keeps the currency it was asked in", () => {
  show([{ ...price, currency: "USD" }]);
  expect(page()).toContain("15,400 USD");
  expect(page()).not.toContain("JOD");
});

test("website condition shows the old and requested value", () => {
  mock.answers.set(EDITS, [{ _id: "e1", payload: { websiteCondition: "new" }, vehicle: { websiteCondition: "used" } }]);
  show([edit]);
  press("Approve the change");
  expect(dialog().getByText("Website vehicle condition")).toBeTruthy();
  expect(dialog().getByText(/Used.*becomes.*New/)).toBeTruthy();
});
