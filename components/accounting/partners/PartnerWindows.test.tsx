/** Partner money: what is asked, what is said before it is recorded, and what is sent (SCRUM-1207). */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { partnerEquityNeedsBank } from "@/convex/utils/partnerEquityBank";

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", async () => (await import("./__fixtures__/partnersServer")).convexReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/partners",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { askedFor, BOOKKEEPER, LOOKS_ONLY, MAIN, NOW, OWN_CURRENCY, sentTo, server } from "../cash/__fixtures__/cashServer";
import { openPart, openRow, openWindow, page, press, type, windowGone, words } from "../cash/__fixtures__/openCash";
import { ADD, BANKS, page as cut, partner, PARTNERS, rana, RANA, RECORD, SAMI, UNCERTAIN, usualDay } from "./__fixtures__/partnersServer";

const LOST = new Error("[CONVEX M(partnerEquity:recordEquityMovement)] [Request ID: 1] Server Error");
const dialog = () => screen.getByRole("dialog");
const choose = (name: string) => fireEvent.click(within(dialog()).getByLabelText(name));
const review = () => press(dialog(), "Review");
const record = () => press(dialog(), "Record it");
/** The step's own button comes once the step before it has ended. */
const pressNext = (name: string) => waitFor(() => press(dialog(), name));
const typedAmount = () => within(dialog()).getByLabelText<HTMLInputElement>(/How much/).value;

/** Opens a window of a partner's row. */
async function start(name = "Sami", button: "Put money in" | "Took money out" = "Put money in") {
  return openWindow(openRow(name), new RegExp(`^${button}`));
}
/** Fills cash in and reaches the review step. */
async function toReview(amount = "316.854", button: "Put money in" | "Took money out" = "Put money in", name = "Sami") {
  await start(name, button);
  type(dialog(), /How much/, amount);
  choose("Cash");
  review();
  await within(dialog()).findByText(/cannot be undone/);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  toast.success.mockReset();
  toast.error.mockReset();
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("money put in is reviewed first, then sent once with nothing added", async () => {
  await openPart("partners");
  await toReview();
  expect(words(dialog())).toContain("316.854 JOD goes into the cash box. By our latest figure the share becomes 75,316.854 JOD. It is not profit.");
  expect(words(dialog())).toContain("It cannot be undone from this page, so check the figure.");
  expect(sentTo(RECORD)).toEqual([]);
  record();
  await windowGone();
  expect(sentTo(RECORD)).toEqual([{
    idempotencyKey: expect.stringMatching(/.+/), orgId: "org-a", partnerId: SAMI, type: "CONTRIBUTION", amountMinor: 316_854,
    paymentMethod: "CASH", bankAccountId: undefined, notes: undefined,
  }]);
  expect(toast.success).toHaveBeenCalledWith("The money put in is recorded.");
});

test.each([
  ["Record it", RECORD, () => toReview()],
  ["Record it", RECORD, () => toReview("316.854", "Took money out")],
  ["Add the partner", ADD, async () => {
    await openWindow(document.body, "Add a partner");
    type(dialog(), /^Name/, "Huda");
    choose("No");
    review();
    await within(dialog()).findByText(/without money/);
  }],
])("one press of %s sends %s once, and so does a second press before the answer", async (name, command, fill) => {
  await openPart("partners");
  await fill();
  const button = await within(dialog()).findByRole("button", { name });
  expect(dialog().querySelectorAll("form button:not([type=button])")).toEqual(expect.objectContaining({ length: 1, 0: button }));
  let answer = (_: unknown) => {};
  server.command.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  fireEvent.click(button);
  expect(sentTo(command)).toHaveLength(1);
  fireEvent.click(button);
  fireEvent.submit(dialog().querySelector("form")!);
  expect(sentTo(command)).toHaveLength(1);
  answer("ok");
  await windowGone();
  expect(sentTo(command)).toHaveLength(1);
});

test("money taken out lowers the share, and is sent as a draw with its notes", async () => {
  await openPart("partners");
  await start("Sami", "Took money out");
  type(dialog(), /How much/, "500");
  choose("Cash");
  type(dialog(), /Notes/, "  For rent ");
  review();
  expect(words(dialog())).toContain("500 JOD leaves the cash box. By our latest figure the share becomes 74,500 JOD. It is not an expense, so profit does not change.");
  await pressNext("Record it");
  await windowGone();
  expect(sentTo(RECORD)[0]).toMatchObject({ type: "DRAW", amountMinor: 500_000, notes: "For rent" });
});

test("nothing is chosen for anyone, and an empty form says what it needs", async () => {
  await openPart("partners");
  await start();
  for (const radio of within(dialog()).getAllByRole<HTMLInputElement>("radio")) expect(radio.checked).toBe(false);
  review();
  await within(dialog()).findByText("Write an amount above zero.");
  expect(words(dialog())).toContain("Choose how.");
  expect(sentTo(RECORD)).toEqual([]);
});

test.each(["0", "-5", "1.2345", "abc"])("does not take %s as an amount", async (amount) => {
  await openPart("partners");
  await start();
  type(dialog(), /How much/, amount);
  choose("Cash");
  review();
  await waitFor(() => expect(within(dialog()).getByLabelText(/How much/).getAttribute("aria-invalid")).toBe("true"));
  expect(words(dialog())).not.toContain("cannot be undone");
});

test("no more can be taken out than the share, and the share itself can", async () => {
  await openPart("partners");
  await start("Sami", "Took money out");
  type(dialog(), /How much/, "75000.001");
  choose("Cash");
  review();
  await waitFor(() => expect(words(dialog())).toContain("That is more than the share, 75,000 JOD."));
  type(dialog(), /How much/, "75000");
  review();
  expect(words(dialog())).toContain("the share becomes 0 JOD");
});

const METHODS = { CASH: "Cash", BANK_TRANSFER: "Bank transfer", CHEQUE: "Cheque", CARD: "Card" } as const;
test.each([
  ["Put money in", "CONTRIBUTION"],
  ["Took money out", "DRAW"],
] as const)("asks for a bank exactly when the server does: %s", async (button, kind) => {
  await openPart("partners");
  await start("Sami", button);
  for (const [method, label] of Object.entries(METHODS)) {
    choose(label);
    const asked = Boolean(within(dialog()).queryByLabelText(/which bank account/i));
    expect(asked, label).toBe(partnerEquityNeedsBank(kind, method as keyof typeof METHODS));
  }
});

test("a bank is chosen by hand, named in the review, sent, and dropped when the way changes", async () => {
  await openPart("partners");
  await start();
  type(dialog(), /How much/, "10");
  choose("Bank transfer");
  review();
  await within(dialog()).findByText("Choose the bank account.");
  type(dialog(), /which bank account/i, MAIN);
  choose("Card");
  expect(within(dialog()).getByLabelText<HTMLSelectElement>(/which bank account/i).value).toBe("");
  type(dialog(), /which bank account/i, MAIN);
  review();
  expect(words(dialog())).toContain("10 JOD goes into Main account. By our latest figure the share becomes");
  await pressNext("Record it");
  await windowGone();
  expect(sentTo(RECORD)[0]).toMatchObject({ paymentMethod: "CARD", bankAccountId: MAIN });
});

test("a cheque that is put in goes to the cheques we hold, and a cheque out leaves the bank", async () => {
  await openPart("partners");
  await start();
  type(dialog(), /How much/, "10");
  choose("Cheque");
  review();
  expect(words(dialog())).toContain("goes into the cheques we hold");
  // "Go back" is off until the step has changed.
  await within(dialog()).findByText("Record it");
  press(dialog(), "Go back");
  await windowGone();
  await start("Sami", "Took money out");
  type(dialog(), /How much/, "10");
  choose("Cheque");
  type(dialog(), /which bank account/i, MAIN);
  review();
  expect(words(dialog())).toContain("10 JOD leaves Main account");
});

test.each([
  ["being read", undefined, "Reading the bank accounts"],
  ["not readable", new Error("offline"), "We could not read the bank accounts."],
  ["more than the server lists", { banks: [], truncated: true }, "There are too many bank accounts to list."],
  ["none", { banks: [], truncated: false }, "There is no active bank account in JOD."],
])("bank accounts that are %s are said to be so, and nothing goes on", async (_, answer, said) => {
  server.answers[BANKS] = answer;
  await openPart("partners");
  await start();
  type(dialog(), /How much/, "10");
  choose("Bank transfer");
  await waitFor(() => expect(words(dialog())).toContain(said));
  review();
  expect(words(dialog())).not.toContain("cannot be undone");
});

test("bank accounts are not read before a way needs one", async () => {
  await openPart("partners");
  await start();
  expect(askedFor(BANKS)).toEqual([]);
  choose("Bank transfer");
  expect(askedFor(BANKS)[0]).toEqual({ orgId: "org-a" });
});

test("the review can be left to change what was typed", async () => {
  await openPart("partners");
  await toReview();
  press(dialog(), "Change it");
  expect(typedAmount()).toBe("316.854");
  type(dialog(), /How much/, "20");
  review();
  expect(words(dialog())).toContain("20 JOD goes into the cash box");
});

test("a share that changed under the review sends nothing and is shown again", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  changed(() => { server.answers[PARTNERS] = [partner({ balanceMinor: 1_000 }), rana()]; });
  record();
  await within(dialog()).findByText(/The share changed while the window was open/);
  expect(sentTo(RECORD)).toEqual([]);
  expect(words(dialog())).toContain("the share becomes 317.854 JOD");
  record();
  await windowGone();
  expect(sentTo(RECORD)).toHaveLength(1);
});

test("a draw that the changed share no longer covers goes back to the amount", async () => {
  const { changed } = await openPart("partners");
  await toReview("500", "Took money out");
  changed(() => { server.answers[PARTNERS] = [partner({ balanceMinor: 1_000 }), rana()]; });
  record();
  await waitFor(() => expect(words(dialog())).toContain("That is more than the share, 1 JOD."));
  expect(sentTo(RECORD)).toEqual([]);
});

test.each([
  ["is not certain any more", [partner(UNCERTAIN), rana()], /Nothing can be recorded for this partner now/],
  ["is gone", [rana()], /Nothing can be recorded for this partner now/],
  ["cannot be read", new Error("offline"), /We could not check the share now/],
  ["is being read again", undefined, /We could not check the share now/],
])("sends nothing when at the press the partner %s", async (_, answer, said) => {
  const { changed } = await openPart("partners");
  await toReview();
  changed(() => { server.answers[PARTNERS] = answer; });
  record();
  await within(dialog()).findByText(said);
  expect(sentTo(RECORD)).toEqual([]);
});

test("while the list grows a partner on it can still be recorded for", async () => {
  server.answers[PARTNERS] = cut([partner()], "CanLoadMore");
  await openPart("partners");
  await toReview();
  record();
  await windowGone();
  expect(sentTo(RECORD)).toHaveLength(1);
});

test("a lost answer keeps the key and what was typed, through another partner and back", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  server.command.mockRejectedValueOnce(LOST);
  record();
  await within(dialog()).findByText(/No answer came/);
  press(dialog(), "Go back");
  await windowGone();
  // It did reach the books: the share moved, and the list says so.
  changed(() => { server.answers[PARTNERS] = [partner({ balanceMinor: 75_316_854, transactionCount: 3 }), rana()]; });
  await toReview("5", "Put money in", "Rana");
  record();
  await windowGone();
  await start();
  expect(typedAmount()).toBe("316.854");
  review();
  await pressNext("Record it");
  await windowGone();
  const [first, other, again] = sentTo(RECORD);
  expect(other).toMatchObject({ partnerId: RANA, amountMinor: 5_000 });
  expect(again).toEqual(first);
  expect(other!.idempotencyKey).not.toBe(first!.idempotencyKey);
});

test("after a lost answer, other notes are still the same movement and another amount is not", async () => {
  await openPart("partners");
  await toReview();
  server.command.mockRejectedValueOnce(LOST).mockRejectedValueOnce(LOST);
  record();
  await within(dialog()).findByText(/No answer came/);
  press(dialog(), "Change it");
  type(dialog(), /Notes/, "Second thoughts");
  review();
  await pressNext("Record it");
  await waitFor(() => expect(sentTo(RECORD)).toHaveLength(2));
  await within(dialog()).findByText(/No answer came/);
  press(dialog(), "Change it");
  type(dialog(), /How much/, "7");
  review();
  expect(words(dialog())).toContain("An earlier try got no answer. Look at the movements before you record something else.");
  await pressNext("Record it");
  await windowGone();
  const keys = sentTo(RECORD).map((one) => one.idempotencyKey);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

test("what the server refuses is said in its own words, and nothing typed is lost", async () => {
  await openPart("partners");
  await toReview();
  server.command.mockRejectedValueOnce(new ConvexError("This month is closed."));
  record();
  await within(dialog()).findByText("This month is closed.");
  press(dialog(), "Change it");
  expect(typedAmount()).toBe("316.854");
});

test("a second movement after one that was recorded has a key and a form of its own", async () => {
  await openPart("partners");
  await toReview();
  record();
  await windowGone();
  await start();
  expect(typedAmount()).toBe("");
  press(dialog(), "Go back");
  await windowGone();
  await toReview();
  record();
  await windowGone();
  const [first, second] = sentTo(RECORD);
  expect(second!.idempotencyKey).not.toBe(first!.idempotencyKey);
});

test("the window goes when the permission is withdrawn", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  const before = server.permissions;
  changed(() => { server.permissions = LOOKS_ONLY; });
  await windowGone();
  expect(sentTo(RECORD)).toEqual([]);
  changed(() => { server.permissions = before; });
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a lost answer keeps the key and what was typed when the permission is withdrawn and given back", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  server.command.mockRejectedValueOnce(LOST);
  record();
  await within(dialog()).findByText(/No answer came/);
  press(dialog(), "Go back");
  await windowGone();
  const before = server.permissions;
  changed(() => { server.permissions = LOOKS_ONLY; });
  changed(() => { server.permissions = before; });
  await start();
  expect.soft(typedAmount()).toBe("316.854");
  type(dialog(), /How much/, "316.854");
  choose("Cash");
  review();
  await pressNext("Record it");
  await windowGone();
  const [first, again] = sentTo(RECORD);
  expect(again).toEqual(first);
});

/** Presses the button, and takes the right to record away and gives it back while no answer has come. */
async function underWay(name: string, changed: (change: () => void) => void) {
  let answer = { ok: () => {}, lose: () => {} };
  server.command.mockImplementationOnce(() => new Promise((resolve, reject) => {
    answer = { ok: () => resolve("ok"), lose: () => reject(LOST) };
  }));
  press(dialog(), name);
  const before = server.permissions;
  changed(() => { server.permissions = LOOKS_ONLY; });
  await windowGone();
  changed(() => { server.permissions = before; });
  return answer;
}
/** Lets an answer that has come reach the page. */
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });

test("a success that comes late leaves a draft typed since alone", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  const { ok } = await underWay("Record it", changed);
  await start();
  type(dialog(), /How much/, "500");
  ok();
  await settle();
  expect(toast.success).toHaveBeenCalledTimes(1);
  expect(typedAmount()).toBe("500");
  review();
  await pressNext("Record it");
  await windowGone();
  const [first, next] = sentTo(RECORD);
  expect(next).toMatchObject({ amountMinor: 500_000, paymentMethod: "CASH" });
  expect(next!.idempotencyKey).not.toBe(first!.idempotencyKey);
});

test("a success that comes late clears the draft that still asks for the same", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  const { ok } = await underWay("Record it", changed);
  await start();
  expect(typedAmount()).toBe("316.854");
  ok();
  await settle();
  expect(typedAmount()).toBe("");
});

test("an answer that is lost late does not bring the old draft back, and its key is still known", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  const { lose } = await underWay("Record it", changed);
  await start();
  type(dialog(), /How much/, "500");
  lose();
  await settle();
  expect(typedAmount()).toBe("500");
  type(dialog(), /How much/, "316.854");
  review();
  await within(dialog()).findByText(/No answer came/);
  await pressNext("Record it");
  await windowGone();
  const [first, again] = sentTo(RECORD);
  expect(again).toEqual(first);
});

test("once a repeat was recorded, the first answer being lost changes nothing", async () => {
  const { changed } = await openPart("partners");
  await toReview();
  const { lose } = await underWay("Record it", changed);
  await start();
  review();
  await pressNext("Record it");
  await windowGone();
  lose();
  await settle();
  // The same figures again are a new movement now, and the review says so.
  await toReview();
  record();
  await windowGone();
  const [first, repeat, next] = sentTo(RECORD);
  expect(repeat).toEqual(first);
  expect(next!.idempotencyKey).not.toBe(first!.idempotencyKey);
});

test.each(["ok", "lose"] as const)("a late answer about a new partner leaves the one typed since alone (%s)", async (how) => {
  const { changed } = await openPart("partners");
  await openWindow(document.body, "Add a partner");
  type(dialog(), /^Name/, "Huda");
  choose("No");
  review();
  await within(dialog()).findByText(/without money/);
  const answer = await underWay("Add the partner", changed);
  await openWindow(document.body, "Add a partner");
  // Money whose amount is not typed yet is not the same as no money.
  choose("Yes");
  answer[how]();
  await settle();
  expect(within(dialog()).getByLabelText<HTMLInputElement>(/^Name/).value).toBe("Huda");
  expect(within(dialog()).getByLabelText<HTMLInputElement>("Yes").checked).toBe(true);
  choose("No");
  review();
  await pressNext("Add the partner");
  await windowGone();
  const [first, again] = sentTo(ADD);
  expect(again!.idempotencyKey === first!.idempotencyKey).toBe(how === "lose");
});

test("a currency whose decimals are not known offers no money window", async () => {
  server.answers[PARTNERS] = [partner({ currency: "د.أ" })];
  await openPart("partners");
  const row = openRow("Sami");
  expect(within(row).queryAllByRole("button")).toEqual([]);
});

test("a new partner without money", async () => {
  await openPart("partners");
  await openWindow(document.body, "Add a partner");
  press(dialog(), "Review");
  await within(dialog()).findByText("Write the name.");
  expect(words(dialog())).toContain("Choose yes or no.");
  type(dialog(), /^Name/, "  Huda ");
  choose("No");
  review();
  expect(words(dialog())).toContain("Huda is added without money.");
  expect(words(dialog())).toContain("It cannot be undone from this page, so check the name.");
  await pressNext("Add the partner");
  await windowGone();
  expect(sentTo(ADD)).toEqual([{
    idempotencyKey: expect.stringMatching(/.+/), orgId: "org-a", partnerName: "Huda", notes: undefined, openingContributionMinor: undefined,
    paymentMethod: undefined, bankAccountId: undefined,
  }]);
});

test("a new partner with money says where it goes, and a repeat keeps its key", async () => {
  await openPart("partners");
  await openWindow(document.body, "Add a partner");
  type(dialog(), /^Name/, "Huda");
  choose("Yes");
  type(dialog(), /How much/, "316.854");
  choose("Bank transfer");
  type(dialog(), /which bank account/i, MAIN);
  review();
  expect(words(dialog())).toContain("316.854 JOD goes into Main account and becomes the share of Huda. It is not profit.");
  expect(words(dialog())).toContain("It cannot be undone from this page");
  server.command.mockRejectedValueOnce(LOST);
  await pressNext("Add the partner");
  await within(dialog()).findByText(/No answer came/);
  await pressNext("Add the partner");
  await windowGone();
  const [first, again] = sentTo(ADD);
  expect(first).toMatchObject({ partnerName: "Huda", openingContributionMinor: 316_854, paymentMethod: "BANK_TRANSFER", bankAccountId: MAIN });
  expect(again).toEqual(first);
  expect(page()).toBeTruthy();
});

test.each([
  ["is being read", undefined],
  ["cannot be read", new Error("offline")],
])("while the dealership's currency %s, a partner can only be added without money", async (_, answer) => {
  // The accountant as a dealership gets the role, who may not read the settings.
  server.permissions = BOOKKEEPER;
  server.answers[OWN_CURRENCY] = answer;
  await openPart("partners");
  await openWindow(document.body, "Add a partner");
  type(dialog(), /^Name/, "Huda");
  choose("Yes");
  expect(within(dialog()).queryByLabelText(/How much/)).toBeNull();
  review();
  expect(words(dialog())).not.toContain("cannot be undone");
  choose("No");
  await pressNext("Review");
  expect(words(dialog())).toContain("Huda is added without money.");
});
