import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { economicDateInputToMs, economicTodayDateInput } from "@/lib/dateInput";
import { DashboardLiquidity } from "./DashboardLiquidity";

const mocks = vi.hoisted(() => ({
  liquidity: vi.fn(),
  /** What asking for the accounts answers: undefined while loading, an Error when it failed. */
  accounts: undefined as unknown,
  accountsAsked: [] as unknown[],
  record: vi.fn(),
  report: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("convex/react", () => ({
  useQuery: mocks.liquidity,
  usePaginatedQuery: () => ({ results: [], status: "Exhausted" }),
  useQueries: (queries: Record<string, { query: FunctionReference<"query">; args: object }>) =>
    Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => {
      mocks.accountsAsked.push([getFunctionName(query), args]);
      return [key, mocks.accounts];
    })),
  useMutation: (ref: FunctionReference<"mutation">) => {
    if (getFunctionName(ref) !== "bankTransfers:record") throw new Error("Unexpected Dashboard mutation");
    return mocks.record;
  },
}));
vi.mock("@/components/layout/OptionalWidgetBoundary", () => ({ reportWidgetError: mocks.report }));
vi.mock("@/components/ui/sonner", () => ({ toast: mocks.toast }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => key }),
}));
vi.mock("@/hooks/use-permissions", () => ({ usePermissions: () => ({ canManageFinance: true }) }));

const orgId = "dealer" as Id<"organizations">;
const localBank = "local-bank" as Id<"bankAccounts">;
const dollarBank = "dollar-bank" as Id<"bankAccounts">;
const closedBank = { _id: "closed-bank", name: "Closed Bank", currency: "JOD", isActive: false };
const accounts = [
  { _id: localBank, name: "Local Bank", currency: "JOD", isActive: true },
  { _id: dollarBank, name: "Dollar Bank", currency: "USD", isActive: true },
  closedBank,
];
const liquidity = (cashMinor: number, bankMinor: number) => ({
  cash: [{ currency: "JOD", balanceMinor: cashMinor }],
  banks: [{ id: localBank, balanceMinor: bankMinor }],
  bankTotals: [{ currency: "JOD", balanceMinor: bankMinor }],
  cashAndBankTotals: [{ currency: "JOD", balanceMinor: cashMinor + bankMinor }],
});
const DAY_1 = Date.UTC(2026, 11, 22);
const DAY_2 = Date.UTC(2026, 11, 23);
const card = (now = DAY_1 + 9 * 3_600_000) => <DashboardLiquidity orgId={orgId} now={now} canViewTransfers />;
const openTransfer = () => {
  fireEvent.click(screen.getByRole("button", { name: "ShowTransfer" }));
  return within(screen.getByRole("dialog"));
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.liquidity.mockReturnValue(liquidity(8_885_524, 219_000));
  mocks.accounts = accounts;
  mocks.accountsAsked = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("a transfer is recorded on the dashboard, and a retry after a lost response is the same command", async () => {
  mocks.record.mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce({});
  const view = render(card());
  expect(mocks.accountsAsked).toEqual([]);
  const form = openTransfer();
  expect(mocks.accountsAsked[0]).toEqual(["bankAccounts:list", { orgId }]);
  expect(form.queryAllByRole("option", { name: /Closed Bank/ })).toEqual([]);
  expect(form.getByRole("link", { name: "ShowViewTransfers" }).getAttribute("href"))
    .toBe("/dealer/accounting?section=cash#bank-transfers");

  // Chosen the wrong way round, then swapped.
  fireEvent.change(form.getByLabelText("BankTransferFrom"), { target: { value: localBank } });
  fireEvent.change(form.getByLabelText("BankTransferTo"), { target: { value: "cash" } });
  fireEvent.click(form.getByRole("button", { name: "BankTransferSwap" }));
  fireEvent.change(form.getByLabelText("Amount"), { target: { value: "126.400" } });
  fireEvent.change(form.getByLabelText("BankTransferReference"), { target: { value: " TR-105 " } });
  const submit = form.getByRole("button", { name: "BankTransferRecord" });
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledWith("BankTransferRecordFailed"));

  // The first attempt had in fact been posted, so the live figures change under the open dialog.
  mocks.liquidity.mockReturnValue(liquidity(8_759_124, 345_400));
  view.rerender(card());
  expect(screen.getByText("ShowCashBox").closest("dl")?.textContent).toContain("8,759.124");
  expect(form.getByLabelText("BankTransferFrom")).toHaveProperty("value", "cash");
  expect(form.getByLabelText("BankTransferTo")).toHaveProperty("value", localBank);
  expect(form.getByLabelText("Amount")).toHaveProperty("value", "126.400");
  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  expect(mocks.toast.success).toHaveBeenCalledWith("BankTransferRecorded");
  expect(mocks.record).toHaveBeenCalledTimes(2);
  const [[first], [second]] = mocks.record.mock.calls;
  expect(first).toEqual({
    orgId, fromBankAccountId: null, toBankAccountId: localBank, currency: "JOD", amountMinor: 126_400,
    accountingDate: economicDateInputToMs(economicTodayDateInput()), reference: "TR-105",
    idempotencyKey: expect.any(String),
  });
  expect(second).toEqual(first);
});

/** Only the date is faked: the timers that `waitFor` needs stay real. */
const clockAt = (now: number) => vi.useFakeTimers({ now, toFake: ["Date"] });
const fillTransfer = (form: ReturnType<typeof openTransfer>) => {
  fireEvent.change(form.getByLabelText("BankTransferFrom"), { target: { value: "cash" } });
  fireEvent.change(form.getByLabelText("BankTransferTo"), { target: { value: localBank } });
  fireEvent.change(form.getByLabelText("Amount"), { target: { value: "126.400" } });
  fireEvent.change(form.getByLabelText("BankTransferReference"), { target: { value: "TR-105" } });
};

test("a dashboard left open overnight offers and records the new day, not the day it was opened", async () => {
  clockAt(DAY_1 + 9 * 3_600_000);
  mocks.record.mockResolvedValue({});
  render(card());
  vi.setSystemTime(DAY_2 + 60_000);
  const form = openTransfer();
  expect(form.getByLabelText("BankTransferDate")).toHaveProperty("value", "2026-12-23");
  expect(form.getByLabelText("BankTransferDate")).toHaveProperty("max", "2026-12-23");
  fillTransfer(form);
  fireEvent.click(form.getByRole("button", { name: "BankTransferRecord" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(mocks.record.mock.calls[0][0]).toMatchObject({ accountingDate: DAY_2 });

  // Once recorded, the date is let go: the next transfer follows the day again.
  vi.setSystemTime(DAY_2 + 25 * 3_600_000);
  expect(openTransfer().getByLabelText("BankTransferDate")).toHaveProperty("value", "2026-12-24");
});

test("a picked date stays as the day changes, and a cleared one is refused rather than filled in again", () => {
  clockAt(DAY_2 - 60_000);
  const view = render(card());
  const form = openTransfer();
  fillTransfer(form);
  const date = form.getByLabelText("BankTransferDate");
  const submit = form.getByRole("button", { name: "BankTransferRecord" });
  fireEvent.change(date, { target: { value: "2026-12-20" } });
  vi.setSystemTime(DAY_2 + 60_000);
  view.rerender(card());
  expect(date).toHaveProperty("value", "2026-12-20");
  expect(submit).toHaveProperty("disabled", false);
  fireEvent.change(date, { target: { value: "" } });
  expect(date).toHaveProperty("value", "");
  expect(submit).toHaveProperty("disabled", true);
});

test("a retry after midnight is the same command, dated as it was first sent", async () => {
  clockAt(DAY_2 - 60_000);
  mocks.record.mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce({});
  render(card());
  const form = openTransfer();
  fillTransfer(form);
  const submit = form.getByRole("button", { name: "BankTransferRecord" });
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toHaveProperty("disabled", false));
  expect(mocks.toast.error).toHaveBeenCalledWith("BankTransferRecordFailed");

  vi.setSystemTime(DAY_2 + 60_000);
  fireEvent.click(form.getByRole("button", { name: "Cancel" }));
  const reopened = openTransfer();
  expect(reopened.getByLabelText("BankTransferDate")).toHaveProperty("value", "2026-12-22");
  fireEvent.click(reopened.getByRole("button", { name: "BankTransferRecord" }));
  await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2));
  const [[first], [second]] = mocks.record.mock.calls;
  expect(first).toMatchObject({ accountingDate: DAY_1, idempotencyKey: expect.any(String) });
  expect(second).toEqual(first);
});

test("the day changing under the open dialog keeps it open, and a retry is still the same command", async () => {
  clockAt(DAY_2 - 60_000);
  mocks.record.mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce({});
  const view = render(card(Date.now()));
  const form = openTransfer();
  fillTransfer(form);
  const submit = form.getByRole("button", { name: "BankTransferRecord" });
  fireEvent.click(submit);
  await waitFor(() => expect(submit).toHaveProperty("disabled", false));

  // The new day's figures are asked for and have not arrived.
  vi.setSystemTime(DAY_2 + 61 * 60_000);
  mocks.liquidity.mockReturnValue(undefined);
  view.rerender(card(Date.now()));
  expect(form.getByLabelText("Amount")).toHaveProperty("value", "126.400");
  expect(document.querySelector("[data-showroom-cash] .animate-pulse")).toBeNull();
  fireEvent.click(submit);
  await waitFor(() => expect(mocks.record).toHaveBeenCalledTimes(2));
  expect(mocks.record.mock.calls[1]).toEqual(mocks.record.mock.calls[0]);
});

test("the date an attempt was sent with stays with that transfer and is not given to another one", async () => {
  clockAt(DAY_2 - 60_000);
  mocks.record.mockRejectedValue(new Error("Lost response"));
  render(card());
  const form = openTransfer();
  const date = () => (form.getByLabelText("BankTransferDate") as HTMLInputElement).value;
  const submit = form.getByRole("button", { name: "BankTransferRecord" });
  const refer = (value: string) =>
    fireEvent.change(form.getByLabelText("BankTransferReference"), { target: { value } });
  const send = async (times: number) => {
    fireEvent.click(submit);
    await waitFor(() => expect(mocks.toast.error).toHaveBeenCalledTimes(times));
    await waitFor(() => expect(submit).toHaveProperty("disabled", false));
  };
  fillTransfer(form);
  await send(1);
  refer("TR-106");
  await send(2);

  vi.setSystemTime(DAY_2 + 60_000);
  refer("TR-107");
  expect(date()).toBe("2026-12-23");
  fireEvent.change(form.getByLabelText("Amount"), { target: { value: "99" } });
  expect(date()).toBe("2026-12-23");
  // Back to the first of the two unanswered attempts, typed a little differently.
  fireEvent.change(form.getByLabelText("Amount"), { target: { value: "126.4" } });
  refer(" TR-105");
  expect(date()).toBe("2026-12-22");
  await send(3);
  expect(mocks.record.mock.calls[2]).toEqual(mocks.record.mock.calls[0]);
  // A date somebody picks wins, for every transfer.
  fireEvent.change(form.getByLabelText("BankTransferDate"), { target: { value: "2026-12-20" } });
  expect(date()).toBe("2026-12-20");
  refer("TR-107");
  expect(date()).toBe("2026-12-20");
});

test("a transfer that was sent and not confirmed says that recording it again is a repeat", async () => {
  clockAt(DAY_1 + 9 * 3_600_000);
  mocks.record.mockRejectedValueOnce(new Error("Lost response")).mockResolvedValueOnce({});
  render(card());
  let form = openTransfer();
  const submit = form.getByRole("button", { name: "BankTransferRecord" });
  const type = (label: string, value: string) => fireEvent.change(form.getByLabelText(label), { target: { value } });
  /** The note is announced, and stands where the help was. */
  const said = () => [form.getByRole("status").textContent, form.queryByText("BankTransferEvidenceHelp") !== null];
  const help = ["", true], repeat = ["BankTransferRepeat", false];
  fillTransfer(form);
  expect(said()).toEqual(help);
  fireEvent.click(submit);
  expect(said()).toEqual(help);
  await waitFor(() => expect(submit).toHaveProperty("disabled", false));
  expect(said()).toEqual(repeat);

  for (const [label, other, sent] of [
    ["BankTransferReference", "TR-106", "TR-105"],
    ["Amount", "99", "126.4"],
    ["BankTransferDate", "2026-12-20", "2026-12-22"],
  ]) {
    type(label, other);
    expect(said()).toEqual(help);
    type(label, sent);
    expect(said()).toEqual(repeat);
  }

  fireEvent.click(submit);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  form = openTransfer();
  fillTransfer(form);
  expect(said()).toEqual(help);
});

test("every date a transfer was sent with is remembered until that date is confirmed", async () => {
  clockAt(DAY_2 + 9 * 3_600_000);
  render(card());
  let form = openTransfer();
  const date = () => form.getByLabelText<HTMLInputElement>("BankTransferDate");
  const pick = (value: string) => fireEvent.change(date(), { target: { value } });
  const note = () => form.getByRole("status").textContent;
  const send = () => fireEvent.click(form.getByRole("button", { name: "BankTransferRecord" }));
  const fail = async () => {
    mocks.record.mockRejectedValueOnce(new Error("Lost response"));
    send();
    await waitFor(() => expect(note()).toBe("BankTransferRepeat"));
  };
  /** Success empties the form, so the next date is untouched. */
  const succeedAndRefill = async () => {
    mocks.record.mockResolvedValueOnce({});
    send();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    form = openTransfer();
    fillTransfer(form);
  };
  fillTransfer(form);
  pick("2026-12-21");
  await fail();
  pick("2026-12-22");
  await fail();
  pick("2026-12-21");
  expect(note()).toBe("BankTransferRepeat");
  pick("2026-12-20");
  expect(note()).toBe("");

  // Another transfer succeeds: both dates are still remembered, and the latest one is offered.
  fireEvent.change(form.getByLabelText("BankTransferReference"), { target: { value: "TR-106" } });
  await succeedAndRefill();
  expect([date().value, note()]).toEqual(["2026-12-22", "BankTransferRepeat"]);
  pick("2026-12-21");
  await succeedAndRefill();
  expect([date().value, note()]).toEqual(["2026-12-22", "BankTransferRepeat"]);
  pick("2026-12-21");
  expect(note()).toBe("");
  pick("2026-12-22");
  await succeedAndRefill();
  expect([date().value, note()]).toEqual(["2026-12-23", ""]);

  const [[first], [second], , [firstAgain], [secondAgain]] = mocks.record.mock.calls;
  expect(firstAgain).toEqual(first);
  expect(secondAgain).toEqual(second);
});

test("the way to all transfers is closed while one is being sent", async () => {
  let lose = () => {};
  mocks.record.mockReturnValue(new Promise((_resolve, reject) => { lose = () => reject(new Error("Lost response")); }));
  render(card());
  const form = openTransfer();
  fillTransfer(form);
  const history = () => form.getByRole("link", { name: "ShowViewTransfers" });
  expect(history().getAttribute("aria-disabled")).toBeNull();
  fireEvent.click(form.getByRole("button", { name: "BankTransferRecord" }));
  expect(history().getAttribute("href")).toBeNull();
  expect(history().getAttribute("aria-disabled")).toBe("true");
  lose();
  await waitFor(() => expect(history().getAttribute("href")).toBe("/dealer/accounting?section=cash#bank-transfers"));
  expect(history().getAttribute("aria-disabled")).toBeNull();
});

test("a chosen account shows the balance the card holds, and nothing when there is none", () => {
  render(card());
  const form = openTransfer();
  const described = (name: string) =>
    document.getElementById(form.getByLabelText(name).getAttribute("aria-describedby") ?? "")?.textContent;
  fireEvent.change(form.getByLabelText("BankTransferFrom"), { target: { value: "cash" } });
  fireEvent.change(form.getByLabelText("BankTransferTo"), { target: { value: localBank } });
  expect(described("BankTransferFrom")).toMatch(/8,885\.524\u00a0JOD/);
  expect(described("BankTransferTo")).toMatch(/219\.000\u00a0JOD/);
  // The cash box holds no dollars, and this bank's balance is not verified.
  fireEvent.change(form.getByLabelText("BankTransferTo"), { target: { value: dollarBank } });
  expect(described("BankTransferFrom")).toBeUndefined();
  expect(described("BankTransferTo")).toBeUndefined();
});

test("while the accounts load the form is there, waiting for its choices", () => {
  mocks.accounts = undefined;
  render(card());
  const form = openTransfer();
  expect(form.getAllByRole("option", { name: "Loading" })).toHaveLength(2);
  expect(form.getByRole("button", { name: "BankTransferRecord" })).toHaveProperty("disabled", true);
});

test.each([
  ["none is active", [closedBank], "BankTransferNoAccounts"],
  ["they could not be read", new Error("Accounts failed"), "BankTransferAccountsUnavailable"],
])("the dialog says so when %s, and the card stays", (_case, answer, message) => {
  mocks.accounts = answer;
  render(card());
  const dialog = openTransfer();
  expect(dialog.getByText(message)).toBeTruthy();
  expect(dialog.queryByRole("button", { name: "BankTransferRecord" })).toBeNull();
  expect(dialog.getByRole("link", { name: "ShowViewTransfers" })).toBeTruthy();
  expect(screen.getByText("ShowCashBox")).toBeTruthy();
  expect(mocks.report.mock.calls).toEqual(answer instanceof Error ? [["dashboard-transfer-accounts", answer]] : []);
});

test("closing after the accounts failed to load asks for them again next time", () => {
  mocks.accounts = new Error("Accounts failed");
  render(card());
  fireEvent.keyDown(openTransfer().getByText("BankTransferAccountsUnavailable"), { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  mocks.accountsAsked = [];
  mocks.accounts = accounts;
  const form = openTransfer();
  expect(mocks.accountsAsked).not.toEqual([]);
  expect(form.getAllByRole("option", { name: /Local Bank/ })).toHaveLength(2);
});
