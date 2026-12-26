/** The approvals page while things change under it: requests that leave, answers that are lost, lists that are cut. */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  ALL, APPROVE_PRICE, BALANCES, EDITS, FEED, NO_COST_LIST, NONE, PRICES, REFUNDS, balance, collection, deposit, dialog, edit, feed,
  listOf, mock, newCar, noCosts, orgId, page, press, price, push, refund, request, resetAnswers, send, status, type,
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
    <button type="button" onClick={() => onValueChange("CASH")}>
      CASH
    </button>
  ),
}));

import { ApprovalsView } from "./ApprovalsView";

const show = (items: Request[], more?: object, can = ALL) => {
  mock.answers.set(FEED, feed(items, more));
  return render(<ApprovalsView orgId={orgId} can={can} moneyOnly={false} />);
};

beforeEach(() => {
  resetAnswers();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LEFT: [string, unknown, RegExp][] = [
  ["left the list", feed([price]), /no longer waits for your decision/],
  ["now waits for somebody else", feed([{ ...deposit, waitsForOther: true }]), /Somebody else has to decide/],
  ["is of a kind that could not be read", feed([], { unreadKinds: ["DEPOSIT"] }), /cannot see now whether/],
  ["could not be read at all", new Error("no"), /cannot see now whether/],
];
test.each(LEFT)("an open request that %s offers no answer, says why and keeps what was typed", (_, answer, why) => {
  show([deposit]);
  press("It did not arrive");
  type("no transfer");
  push(FEED, answer);
  expect(dialog().queryByRole("button", { name: /arrive|record/i })).toBeNull();
  expect(dialog().getByRole("alert").textContent).toMatch(why);
  expect(dialog().getByText("no transfer")).toBeTruthy();
  push(FEED, feed([deposit]));
  expect(dialog().getByRole<HTMLTextAreaElement>("textbox").value).toBe("no transfer");
});

test("a request that left the list keeps its names in the dialog, not its figures", () => {
  show([price, deposit]);
  press(APPROVE_PRICE);
  push(FEED, feed([deposit]));
  const text = screen.getByRole("dialog").textContent;
  expect(text).toContain("Kia Sportage");
  expect(text).not.toMatch(/15,400|400|VIN1/);
});

test("a figure the server withholds while the dialog is open leaves the dialog too", () => {
  show([price]);
  press(APPROVE_PRICE);
  expect(dialog().getByText("Above list price")).toBeTruthy();
  push(FEED, feed([{ ...price, requestedProfit: undefined, minimumProfit: undefined, withheld: ["PROFIT"] }]));
  expect(dialog().queryByText("Above list price")).toBeNull();
  expect(dialog().getByText("Some figures are not shown to you.")).toBeTruthy();
});

test("details that can no longer be read are not shown as current", () => {
  show([price]);
  press(APPROVE_PRICE);
  expect(dialog().getByText("VIN1")).toBeTruthy();
  push(PRICES, new Error("Forbidden"));
  expect(page()).not.toContain("VIN1");
  expect(dialog().queryByRole("button", { name: /^Approve/ })).toBeNull();
});

test("while an answer is on its way the request stays as it was sent", async () => {
  let arrive: (value: null) => void = () => undefined;
  mock.mutate.mockReturnValueOnce(new Promise<null>((done) => (arrive = done)));
  show([price]);
  press(APPROVE_PRICE);
  await send(APPROVE_PRICE);
  push(FEED, feed([]));
  push(PRICES, []);
  expect(dialog().getByText("VIN1")).toBeTruthy();
  expect(dialog().queryByText(/no longer waits/)).toBeNull();
  await act(async () => arrive(null));
  expect(screen.queryByRole("dialog")).toBeNull();
});

const REVOKED: [Request, string | RegExp, string, "requests" | "carChanges", unknown, RegExp][] = [
  [price, APPROVE_PRICE, PRICES, "requests", [], /15,400|VIN1/],
  [edit, "Approve the change", EDITS, "carChanges", [], /13,900/],
];
test.each(REVOKED)("a sent request leaves the dialog with the right to decide it: %o", async (item, open, name, right, after, figures) => {
  mock.mutate.mockReturnValueOnce(new Promise<null>(() => undefined));
  const { rerender } = show([item]);
  press(open);
  expect(screen.getByRole("dialog").textContent).toMatch(figures);
  await send(open);
  push(FEED, feed([deposit]));
  push(name, after);
  expect(screen.getByRole("dialog").textContent).toMatch(figures);
  rerender(<ApprovalsView orgId={orgId} can={{ ...ALL, [right]: false }} moneyOnly={false} />);
  push(name, new Error("Forbidden"));
  expect(page()).not.toMatch(figures);
});

const PAGED: [Request, string, (id: string) => object, string][] = [
  [refund, REFUNDS, (id) => ({ _id: id, method: "CASH", sourceChequeLabel: `Cheque ${id}` }), "Cheque r1"],
  [balance, BALANCES, (id) => ({ approvalId: id, decisionMode: "OWNER_SELF" }), "This is your own request"],
];
test.each(PAGED)("the details of an old request are looked for beyond the first page: %o", (item, name, row, found) => {
  const pages: Record<string, object> = {
    first: { page: [row("x1")], isDone: false, continueCursor: "c1" },
    c1: { page: [], isDone: false, continueCursor: "c2" },
    c2: { page: [row(item.id)], isDone: true, continueCursor: "" },
  };
  mock.answers.set(name, ({ paginationOpts }: { paginationOpts: { cursor: string | null } }) => pages[paginationOpts.cursor ?? "first"]);
  show([item]);
  press(/^Approve/);
  expect(page()).toContain(found);
});

test("a list that never ends is not read for ever", () => {
  let asked = 0;
  const pages = new Map<string | null, object>();
  mock.answers.set(REFUNDS, ({ paginationOpts: { cursor } }: { paginationOpts: { cursor: string | null } }) => {
    if (!pages.has(cursor)) pages.set(cursor, { page: [], isDone: false, continueCursor: `c${++asked}` });
    return pages.get(cursor);
  });
  show([refund]);
  expect(page()).toContain("The rest of the request could not be read.");
  expect(asked).toBeLessThanOrEqual(20);
});

test("details that are nowhere to be found close approval, not refusing, and can be asked for again", async () => {
  mock.answers.set(REFUNDS, { page: [], isDone: true, continueCursor: "" });
  show([refund]);
  expect(page()).toContain("before the rest of the request is read");
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^Approve/ })).toBeNull();
  press("Refuse");
  await send("Refuse");
  expect(mock.mutate).toHaveBeenCalledTimes(1);
});

type Cut = [item: Request, list: string, row: object, name: string, figure: string];
const CUT: Cut[] = [
  [refund, REFUNDS, { _id: "r9", amountMinor: 70500, currency: "JOD", createdAt: 1, payoutAvailable: true, requestedByMe: false, customerName: "Zaid" }, "Zaid", "70.500 JOD"],
  [balance, BALANCES, { approvalId: "b9", balanceMinor: 70500, invoiceMinor: 90000, appliedMinor: 19500, currency: "JOD", requestedAt: 1, promisedDate: 1, approvalAvailable: true, decisionMode: "MAY_DECIDE", customerName: "Zaid", vehicleLabel: "Kia Picanto" }, "Kia Picanto", "70.500 JOD"],
  [noCosts, NO_COST_LIST, { applicationId: "a9", dealReference: "D-000999", confirmVersion: 4 }, "D-000999", "D-000999"],
];
test.each(CUT)("later requests of a cut kind can be reached and decided: %o", async (item, name, row, text, figure) => {
  const loadMore = vi.fn();
  const known = { ...row, _id: item.id, approvalId: item.id, applicationId: item.id, confirmVersion: 3 };
  mock.answers.set(listOf(name), { results: [row, known], status: "CanLoadMore", loadMore });
  show([item], { cappedKinds: [item.kind] });
  expect(page()).not.toContain("appear as you decide");
  press(/^Show more/);
  const [found, ...others] = within(await screen.findByTestId(`approvals-more-${item.kind}`)).getAllByRole("listitem");
  expect(others).toHaveLength(0);
  expect((found.textContent ?? "").replaceAll("\u00a0", " ")).toContain(figure);
  press("Load more");
  expect(loadMore).toHaveBeenCalledTimes(1);
  fireEvent.click(within(found).getAllByText(text, { exact: false })[0]);
  const answer = item.kind === "NO_COSTS" ? /^Confirm/ : "Refuse";
  fireEvent.click(await within(found).findByRole("button", { name: answer }));
  expect(dialog().queryByText(/no longer waits/)).toBeNull();
  expect(dialog().getByRole("button", { name: answer })).toBeTruthy();
});

const NOT_MINE: [string, Request, string, object][] = [
  ["a refund this person asked for", refund, REFUNDS, { requestedByMe: true, payoutAvailable: true }],
  ["a balance of this person's own deal", balance, BALANCES, { decisionMode: "OWN_REQUEST", approvalAvailable: true }],
  ["a balance in a session that may not decide", balance, BALANCES, { decisionMode: "SESSION_REFUSED", approvalAvailable: true }],
];
test.each(NOT_MINE)("in the longer list %s offers no answer", async (_, item, name, row) => {
  const whole = { _id: "z9", approvalId: "z9", amountMinor: 1000, balanceMinor: 1000, invoiceMinor: 1, appliedMinor: 1, currency: "JOD", createdAt: 1, requestedAt: 1, promisedDate: 1, customerName: "Zaid", vehicleLabel: null, ...row };
  mock.answers.set(listOf(name), { results: [whole], status: "Exhausted", loadMore: vi.fn() });
  show([], { cappedKinds: [item.kind] });
  press(/^Show more/);
  const list = within(await screen.findByTestId(`approvals-more-${item.kind}`));
  // The question about a balance names the car, not the customer.
  fireEvent.click(list.getByText(item.kind === "REFUND" ? "Zaid" : /still owing/));
  await list.findByText("Zaid", { selector: "dd *" });
  expect(list.queryByRole("button", { name: /Approve|Refuse/ })).toBeNull();
});

test("a list of later requests that fails says so and can be asked again", async () => {
  mock.answers.set(listOf(REFUNDS), new Error("no"));
  show([refund], { cappedKinds: ["REFUND"] });
  press(/^Show more/);
  expect(page()).toContain("This part could not be loaded.");
  mock.answers.set(listOf(REFUNDS), { results: [], status: "Exhausted", loadMore: vi.fn() });
  press("Try again");
  expect((await screen.findByTestId("approvals-more-REFUND")).textContent).toContain("There are no more of these.");
});

test("a cut kind without a list of its own is said to have more, and nothing is promised", () => {
  show([deposit], { cappedKinds: ["DEPOSIT"] });
  expect(screen.getByTestId("approvals-partial").textContent).toBe("There are more of these than this page shows: Deposit.");
  expect(screen.queryByRole("button", { name: /^Show more/ })).toBeNull();
});

const LOST: [Request, string | RegExp, string | RegExp, (() => void)?][] = [
  [price, APPROVE_PRICE, APPROVE_PRICE],
  [price, "Refuse", "Refuse"],
  [deposit, "Yes, record it", "Yes, record it", () => press("CASH", dialog())],
  [deposit, "It did not arrive", "Record that it did not arrive", () => type("no transfer")],
  [balance, "Refuse", "Refuse", () => type("too much")],
  [refund, "Refuse", "Refuse"],
  [edit, "Approve the change", "Approve the change"],
  [status, "Refuse", "Refuse"],
  [noCosts, "Confirm nothing was spent", "Confirm nothing was spent"],
  [collection, "Refuse", "Refuse"],
];
test.each(LOST)("after a lost answer only the same one can follow, until it is known: %o, %s", async (item, open, ok, fill) => {
  mock.mutate.mockRejectedValueOnce(new Error("lost"));
  show([item]);
  press(open);
  fill?.();
  await send(ok);
  expect(dialog().getByText(/Send the same one again/)).toBeTruthy();
  for (const field of dialog().queryAllByRole("textbox")) expect(field.matches(":disabled")).toBe(true);
  press("Go back", dialog());
  expect(screen.queryByRole("button", { name: /(?:^Approve)|Refuse|record it|not arrive|Confirm/ })).toBeNull();
  press("Check your last answer");
  mock.mutate.mockRejectedValueOnce(new ConvexError("Cannot decide it now"));
  await send("Send the same again");
  expect(mock.mutate.mock.calls[1]).toEqual(mock.mutate.mock.calls[0]);
  expect(dialog().getByText(/Cannot decide it now/)).toBeTruthy();
  expect(dialog().getByRole("button", { name: ok })).toBeTruthy();
});

test("an answer that is not known yet can still be asked about after the request left the list", async () => {
  mock.mutate.mockRejectedValueOnce(new Error("lost"));
  show([refund]);
  press(/^Approve returning/);
  await send(/^Approve returning/);
  push(FEED, feed([]));
  await send("Send the same again");
  expect(mock.mutate.mock.calls[1]).toEqual(mock.mutate.mock.calls[0]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

const CLOSED: [string, Request, RegExp, unknown?][] = [
  ["a status for a car that is gone", { ...status, vehicleId: undefined }, /no longer in your cars/],
  ["an edit of a car that is gone", { ...edit, vehicleId: undefined }, /no longer in your cars/],
  ["an edit of a deleted car", edit, /no longer in your cars/, [{ _id: "e1", payload: { color: "Red" }, vehicle: { isDeleted: true } }]],
  ["a deposit in a currency the dealership left", { ...deposit, currency: "USD" }, /asked for in USD/],
];
test.each(CLOSED)("%s says so before anybody tries to approve it", (_, item, why, edits) => {
  if (edits) mock.answers.set(EDITS, edits);
  show([item]);
  expect(page()).toMatch(why);
  expect(screen.getAllByRole("button")).toHaveLength(1);
});


test("approving a car in Approvals acknowledges the displayed dealership fields", async () => {
  mock.answers.set(EDITS, [{
    _id: "e2",
    payload: { make: "Nissan", sourceType: "STOCK" },
    intake: [{ code: 12, name: "Sunroof", value: "Yes", existing: false }],
    vehicle: null,
  }]);
  show([newCar]);
  press("Approve and add it");
  expect(dialog().getByText("Sunroof")).toBeTruthy();
  await send("Approve and add it");
  expect(mock.mutate).toHaveBeenCalledWith("vehicleEdits:resolve", expect.objectContaining({
    requestId: "e2", status: "APPROVED", reviewedIntake: true,
  }));
});

test("a new car is not taken for one that is gone", () => {
  show([newCar]);
  expect(page()).not.toContain("no longer in your cars");
});

test("an old price request without its price warns, and does not promise a sale", () => {
  show([{ ...price, amount: undefined }]);
  expect(page()).toContain("saved without its price");
  expect(page()).toContain("does not allow a sale");
  expect(page()).not.toContain("may be sold");
});

test("cancelling a debt names the requested amount only as what was requested", () => {
  show([request("COLLECTION", "l2", { requestType: "CANCEL_RECEIVABLE", customerName: "Huda", amount: 300 })]);
  expect(screen.getByRole("heading", { level: 2 }).textContent).not.toContain("300");
  expect(page()).toContain("What is still owed at that moment will be cancelled.");
  expect(screen.getByText("Amount when it was requested").parentElement?.textContent).toContain("300");
});

test("a request of a type this page has no words for is still said in words", () => {
  show([request("COLLECTION", "l3", { customerName: "Huda" }), { ...status, approvalBlocked: true }]);
  expect(page()).not.toMatch(/Apv[A-Z]/);
});

const ELSEWHERE: [Request["kind"], string, string, string, string][] = [
  ["CASH_DRAWER", "Open accounting", "/org1/accounting/drawer", "Cash count, then Reports", "does not open accounting"],
  ["MANUAL_JOURNAL", "Open accounting", "/org1/accounting/manual", "Corrections by the accountant", "does not open accounting"],
  ["PAYROLL", "Open payroll", "/org1/payroll", "payroll page", "does not open payroll"],
];
test.each(ELSEWHERE)("%s names the place it is decided in, and leads there only who may go", (kind, name, href, tab, refused) => {
  const item = request(kind, "x1", { subject: "2026-11" });
  show([item]);
  expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(href);
  expect(page()).toContain(tab);
  cleanup();
  show([item], {}, NONE);
  expect(screen.queryByRole("link")).toBeNull();
  expect(page()).toContain(refused);
});
