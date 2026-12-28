/** Every action of the page of cash and banks: what it sends, what it refuses, and what survives a lost answer (SCRUM-1207). */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("convex/react", async () => (await import("./__fixtures__/cashServer")).convexReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cash",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import {
  account, ACCOUNTS, BOOKS, book, december, NOW, offer, OFFERS, SECOND, sentTo, server, transfer, TRANSFERS, usualDay,
} from "./__fixtures__/cashServer";
import { openPart, openRow, openWindow, page, panel, press, said, type, windowGone, words } from "./__fixtures__/openCash";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  toast.success.mockReset();
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** What Convex's client throws when the server fell over without a reason of its own. */
const lost = new Error("[CONVEX M(bankAccounts:create)] [Request ID: 1] Server Error");
const main = () => document.querySelector<HTMLElement>("main")!;
const keys = (name: string) => sentTo(name).map(({ idempotencyKey }) => idempotencyKey);
const CREATE = "bankAccounts:create";
const REVERSE = "bankTransfers:reverse";
const RECORD = "bankTransfers:record";
const POST = "bankAccounts:postLateOpeningBalance";

describe("adding a bank", () => {
  test("sends exact minor units, in the dealership's currency until another is typed", async () => {
    await openPart();
    const dialog = await openWindow(main(), "Add a bank account");
    type(dialog, /Account name/, " Receiving bank ");
    type(dialog, /^Balance/, "-126.400");
    type(dialog, /^IBAN/, " JO11 ");
    press(dialog, "Add it");
    await windowGone();
    expect(sentTo(CREATE)).toEqual([{
      orgId: "org-a", name: "Receiving bank", bankName: undefined, iban: "JO11", accountNumber: undefined, currency: "JOD",
      openingBalanceMinor: -126_400, openingBalanceDate: december(24), isReconciliationTarget: false, notes: undefined,
    }]);
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  test("refuses a missing name, currency and date, each beside its own field", async () => {
    await openPart();
    const dialog = await openWindow(main(), "Add a bank account");
    type(dialog, /^Currency/, "J");
    type(dialog, /Statement date/, "");
    press(dialog, "Add it");
    await waitFor(() => expect(within(dialog).getAllByRole("alert").map(words)).toEqual([
      "Write a name for the account.", "Write the three letters of its currency, such as JOD.", "Choose the date.",
    ]));
    expect(server.sent).toEqual([]);
  });

  test("what was typed stays through a refusal and closing the window", async () => {
    server.command.mockRejectedValueOnce(lost);
    await openPart();
    const dialog = await openWindow(main(), "Add a bank account");
    type(dialog, /Account name/, "Receiving bank");
    press(dialog, "Add it");
    expect(await said(dialog)).toBe("An unexpected error occurred. Please try again later.");
    press(dialog, "Go back");
    const again = await openWindow(main(), "Add a bank account");
    expect(within(again).getByLabelText<HTMLInputElement>(/Account name/).value).toBe("Receiving bank");
  });
});

describe("moving matching and stopping a bank", () => {
  beforeEach(() => {
    server.answers[BOOKS] = [book(), book({ bankAccountId: SECOND, name: "Savings", balanceMinor: 5_000 })];
    server.answers[ACCOUNTS] = [account(), account({ _id: SECOND, name: "Savings", isReconciliationTarget: false })];
  });
  test("matching moves to the chosen account after a question", async () => {
    await openPart();
    const dialog = await openWindow(openRow("Savings"), "Match statements here: Savings");
    expect(server.sent).toEqual([]);
    press(dialog, "Switch to it");
    await windowGone();
    expect(server.sent).toEqual([{ name: "bankAccounts:setReconciliationTarget", args: { orgId: "org-a", bankAccountId: SECOND } }]);
  });

  test("a bank is stopped after a question that warns about matching", async () => {
    await openPart();
    const dialog = await openWindow(openRow("Main account"), "Stop using it: Main account");
    expect(words(dialog)).toContain("choose another account for matching");
    press(dialog, "Stop using it");
    await windowGone();
    expect(server.sent).toEqual([{ name: "bankAccounts:deactivate", args: { orgId: "org-a", bankAccountId: "bank-main" } }]);
  });

  test("the server's own reason for not stopping it is shown, and the window stays", async () => {
    server.command.mockRejectedValueOnce(new ConvexError({ code: "BAD", message: "Settle or cancel the opening deposit refunds reserved against this bank account first." }));
    await openPart();
    const dialog = await openWindow(openRow("Savings"), "Stop using it: Savings");
    press(dialog, "Stop using it");
    expect(await said(dialog)).toContain("Settle or cancel the opening deposit refunds");
  });

  test("an account that someone else stopped or chose meanwhile is sent nothing", async () => {
    const view = await openPart();
    const dialog = await openWindow(openRow("Savings"), "Match statements here: Savings");
    view.changed(() => { server.answers[ACCOUNTS] = [account({ isReconciliationTarget: false }), account({ _id: SECOND, name: "Savings" })]; });
    press(dialog, "Switch to it");
    expect(await said(dialog)).toContain("This changed while the window was open.");
    press(dialog, "Go back");
    const stop = await openWindow(openRow("Savings"), "Stop using it: Savings");
    view.changed(() => { server.answers[ACCOUNTS] = [account()]; });
    press(stop, "Stop using it");
    expect(await said(stop)).toContain("This changed while the window was open.");
    expect(server.sent).toEqual([]);
  });
});

describe("undoing a transfer", () => {
  const undo = () => openWindow(openRow("From The cash box to Main account"), /^This is wrong, undo it/);

  test("needs a reason, and keeps the transfer's own time when it is undone on its own day", async () => {
    await openPart();
    const dialog = await undo();
    expect(words(dialog)).toContain("1,500 JOD goes back from Main account to The cash box.");
    press(dialog, "Undo it");
    expect(await said(dialog)).toBe("Write the reason.");
    type(dialog, "Why?", " Wrong bank ");
    type(dialog, "On what date?", "2026-12-20");
    press(dialog, "Undo it");
    await windowGone();
    expect(sentTo(REVERSE)).toEqual([{
      orgId: "org-a", eventId: "move-1", accountingDate: transfer().accountingDate, reason: "Wrong bank", idempotencyKey: expect.any(String),
    }]);
  });

  test.each(["2026-12-19", "2026-12-25", ""])("refuses the day %j", async (day) => {
    await openPart();
    const dialog = await undo();
    type(dialog, "Why?", "Wrong bank");
    type(dialog, "On what date?", day);
    press(dialog, "Undo it");
    expect(await said(dialog)).toBe("Between the transfer date and today.");
    expect(server.sent).toEqual([]);
  });

  test("a lost answer keeps its key, through closing the window and another one between", async () => {
    server.answers[TRANSFERS] = {
      transfers: [transfer(), transfer({ eventId: "move-2" as never, fromBankName: "Main account", toBankName: null })], nextCursor: null,
    };
    server.command.mockRejectedValueOnce(lost).mockRejectedValueOnce(lost);
    await openPart();
    let dialog = await undo();
    type(dialog, "Why?", "Wrong bank");
    press(dialog, "Undo it");
    await said(dialog);
    press(dialog, "Go back");
    dialog = await openWindow(openRow("From Main account to The cash box"), /^This is wrong, undo it/);
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>("Why?").value).toBe("");
    type(dialog, "Why?", "Wrong bank");
    press(dialog, "Undo it");
    await said(dialog);
    press(dialog, "Go back");
    dialog = await undo();
    expect(within(dialog).getByLabelText<HTMLTextAreaElement>("Why?").value).toBe("Wrong bank");
    press(dialog, "Undo it");
    await windowGone();
    const [first, other, again] = keys(REVERSE);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
  });

  test("a transfer undone meanwhile is sent nothing", async () => {
    const view = await openPart();
    const dialog = await undo();
    type(dialog, "Why?", "Wrong bank");
    view.changed(() => { server.answers[TRANSFERS] = { transfers: [transfer({ reversed: true })], nextCursor: null }; });
    press(dialog, "Undo it");
    expect(await said(dialog)).toContain("This changed while the window was open.");
    expect(server.sent).toEqual([]);
  });
});

describe("a first balance recorded late", () => {
  beforeEach(() => { server.answers[OFFERS] = [offer()]; });
  const open = () => openWindow(panel(`late-${SECOND}`), "Record the 250 JOD");

  test("says the bank, the amount, the day and where it stays, then sends the figures it showed", async () => {
    await openPart();
    const dialog = await open();
    expect(words(dialog)).toContain("The balance of Savings goes up by 250 JOD from 5 December. It does not count as profit.");
    expect(words(dialog)).toContain("account of opening differences (1900)");
    expect(server.sent).toEqual([]);
    press(dialog, "Record the 250 JOD");
    await windowGone();
    expect(sentTo(POST)).toEqual([{
      orgId: "org-a", bankAccountId: SECOND, idempotencyKey: expect.any(String),
      expectedAmountMinor: 250_000, expectedOpeningBalanceDate: december(5),
    }]);
  });

  test("a second press while it is sent sends nothing", async () => {
    let finish: (value: unknown) => void = () => undefined;
    server.command.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    await openPart();
    const dialog = await open();
    press(dialog, "Record the 250 JOD");
    press(dialog, "Saving…");
    expect(sentTo(POST)).toHaveLength(1);
    finish("done");
    await windowGone();
  });

  test("a lost answer keeps its key", async () => {
    server.command.mockRejectedValueOnce(lost);
    await openPart();
    let dialog = await open();
    press(dialog, "Record the 250 JOD");
    await said(dialog);
    press(dialog, "Go back");
    dialog = await open();
    press(dialog, "Record the 250 JOD");
    await windowGone();
    expect(new Set(keys(POST)).size).toBe(1);
    expect(keys(POST)).toHaveLength(2);
  });

  test.each([
    ["en", "An opening balance has already been posted for this bank account.", "Record the 250 JOD"],
    ["ar", "سبق ترحيل رصيد افتتاحي لهذا الحساب البنكي.", "سجّل 250 د.أ"],
  ])("the server's coded refusal is said in %s, and the window stays", async (locale, reason, name) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    server.command.mockRejectedValueOnce(new ConvexError({ code: "LATE_BANK_OPENING_ALREADY_POSTED", message: "Coded" }));
    await openPart();
    const record = (place: HTMLElement) => [...place.querySelectorAll("button")].find((button) => words(button) === name)!;
    record(panel(`late-${SECOND}`)).click();
    const dialog = await screen.findByRole("dialog");
    record(dialog).click();
    expect(await said(dialog)).toContain(reason);
  });

  test("a balance corrected meanwhile is sent nothing", async () => {
    const view = await openPart();
    const dialog = await open();
    view.changed(() => { server.answers[OFFERS] = [offer({ amountMinor: 260_000 })]; });
    press(dialog, "Record the 250 JOD");
    expect(await said(dialog)).toContain("This changed while the window was open.");
    expect(server.sent).toEqual([]);
  });
});

test("moving money sends exact units, and a lost answer keeps its key through a refetch that fails", async () => {
  server.command.mockRejectedValueOnce(lost);
  const view = await openPart();
  const dialog = await openWindow(page(), "Move money between the box and the banks");
  type(dialog, "From", "cash");
  type(dialog, "To", "bank-main");
  // Typed on an Arabic keyboard.
  type(dialog, /Amount/, "١٢٦٫٤٠٠");
  type(dialog, /confirmation|reference/i, "Slip 90");
  const submit = within(dialog).getByRole<HTMLButtonElement>("button", { name: /^Record/ });
  submit.click();
  await waitFor(() => expect(sentTo(RECORD)).toHaveLength(1));
  view.changed(() => { server.answers[ACCOUNTS] = undefined; server.answers[BOOKS] = undefined; });
  view.changed(() => { usualDayAgain(); });
  expect(screen.getByRole("dialog")).toBe(dialog);
  within(dialog).getByRole<HTMLButtonElement>("button", { name: /Record|again/ }).click();
  await waitFor(() => expect(sentTo(RECORD)).toHaveLength(2));
  const [first, again] = sentTo(RECORD);
  expect(again).toEqual(first);
  expect(first).toMatchObject({ orgId: "org-a", fromBankAccountId: null, toBankAccountId: "bank-main", amountMinor: 126_400, reference: "Slip 90" });
});
test("two accounts in different currencies cannot be chosen for one transfer", async () => {
  server.answers[ACCOUNTS] = [account(), account({ _id: SECOND, name: "Dollars", currency: "USD", isReconciliationTarget: false })];
  await openPart();
  const dialog = await openWindow(page(), "Move money between the box and the banks");
  type(dialog, "From", SECOND);
  type(dialog, "To", "bank-main");
  expect(await said(dialog)).toBe("Choose two accounts in the same currency.");
  expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: /^Record/ }).disabled).toBe(true);
});
function usualDayAgain() {
  server.answers[ACCOUNTS] = [account()];
  server.answers[BOOKS] = [book()];
}
