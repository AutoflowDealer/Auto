/**
 * SCRUM-1207 and SCRUM-974: an action is always sent for the cheque it was opened from, with the state the person saw.
 * Through the page's real address, with the real windows. The rules are in docs/adr/2026-12-25-scrum1207-cheques-page.md.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { ACCOUNTANT, NOW, server } from "../dues/__fixtures__/duesServer";
import { openPart, openRow, openWindow, press, windowGone, words } from "../dues/__fixtures__/openDues";
import { AT_BANK, BACK, cheque, FINANCE, lists, only, OWN_CURRENCY, page, TODAY, usualCheques } from "./__fixtures__/chequesServer";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("convex/react", async () => (await import("../dues/__fixtures__/duesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cheques",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

const FACED = cheque("faced", "Omar Khalil", { amountMinor: 600_000, currency: "JOD" });
const FACE = { amountMinor: 600_000, currency: "JOD" };
const refusal = () => new ConvexError({ code: "CHEQUE_CHANGED_SINCE_REVIEW", message: "changed" });
const lost = () => new TypeError("Failed to fetch");

const open = () => openPart("cheques");
const sent = (name: string) => server.sent.filter((one) => one.name === `collections:${name}`).map(({ args }) => args);
/** A field by its label, with or without the currency behind it. The window of a returned cheque names its one only by the hint in it. */
const field = (window: HTMLElement, name: string) =>
  within(window).queryByLabelText<HTMLInputElement>((label) => label === name || label.startsWith(`${name} (`)) ??
  within(window).getByPlaceholderText<HTMLInputElement>(name);
const labelOf = (input: HTMLElement) => words(input.closest("label"));
const fill = (window: HTMLElement, name: string, value: string) => fireEvent.change(field(window, name), { target: { value } });
/** Presses a window's button, and waits for the command to have been answered. */
async function send(window: HTMLElement, button: string) {
  const before = server.sent.length;
  press(window, button);
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Saving/ })).toBeNull());
}
async function choose(window: HTMLElement, bank: string) {
  fireEvent.pointerDown(within(window).getByRole("combobox"), { button: 0, ctrlKey: false, pointerType: "mouse" });
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(bank) }));
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualCheques();
  toast.success.mockClear();
  toast.error.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("the main button asks about the first cheque, and sends that one as it was seen", async () => {
  await open();
  const window = await openWindow(document.getElementById("cheques-status")!.closest("section")!, /Rania Haddad/);
  expect(words(window)).toContain("First Example Bank #000099");
  expect(words(window)).toContain("Rania Haddad · 400 JOD");
  expect(words(window)).toContain("Our balance does not go up now, and the amount is still owed to us, until the bank clears the cheque.");
  expect(server.sent).toEqual([]);
  await send(window, "Yes, I deposited it");
  await windowGone();
  expect(sent("depositCheque")).toEqual([{ orgId: "org-a", chequeId: "late", expectedStatus: "HELD", expectedFace: null }]);
  expect(toast.success).toHaveBeenCalledWith("Cheque marked deposited.");
});

test("a deposit that is cancelled sends nothing", async () => {
  await open();
  press(await openWindow(openRow("Omar Khalil"), /^I deposited it/), "Cancel");
  await windowGone();
  expect(server.sent).toEqual([]);
});

test("each action is sent for the cheque it was opened from, with its status and face", async () => {
  only(FACED);
  await open();
  const row = openRow("Omar Khalil");
  await send(await openWindow(row, /^I deposited it/), "Yes, I deposited it");
  await windowGone();

  const back = await openWindow(row, /^It came back/);
  fill(back, "Return reason", "No money");
  await send(back, "Return");
  await windowGone();

  const replace = await openWindow(row, /^They replaced it/);
  for (const [hint, value] of [["Bank", "Second Example Bank"], ["Cheque number", "77"], ["Amount", "450"]]) fill(replace, hint, value);
  await send(replace, "Replace");
  await windowGone();

  const clear = await openWindow(row, /^It cleared/);
  await choose(clear, "Operating bank");
  await send(clear, "Clear");
  await windowGone();

  const one = { orgId: "org-a", chequeId: "faced", expectedStatus: "HELD", expectedFace: FACE };
  expect(sent("depositCheque")).toEqual([one]);
  expect(sent("returnCheque")).toEqual([{ ...one, returnReason: "No money" }]);
  expect(sent("replaceCheque")).toMatchObject([{ ...one, bank: "Second Example Bank", chequeNumber: "77", amount: 450 }]);
  expect(sent("clearCheque")).toMatchObject([{ ...one, bankAccountId: "bank-1" }]);
});

test("a finance company cheque is deposited with the face it was recorded with", async () => {
  await open();
  const window = await openWindow(openRow("First Example Finance"), /^I deposited it/);
  expect(words(window)).toContain("First Example Finance · 11,100 JOD");
  await send(window, "Yes, I deposited it");
  expect(sent("depositCheque")).toEqual([
    { orgId: "org-a", chequeId: FINANCE._id, expectedStatus: "HELD", expectedFace: { amountMinor: 11_100_000, currency: "JOD" } },
  ]);
});

test("the state that was seen is sent, also when the list behind the window has moved on", async () => {
  only(FACED);
  const { changed } = await open();
  const window = await openWindow(openRow("Omar Khalil"), /^I deposited it/);
  changed(() => only({ ...FACED, amountMinor: 900_000 }));
  await send(window, "Yes, I deposited it");
  expect(sent("depositCheque")[0]).toMatchObject({ expectedFace: FACE });
});

test.each(["Omar Khalil/They replaced it", "Omar Khalil/It came back"])("what was typed for one cheque is gone for the next: %s", async (one) => {
  lists({ HELD: page([TODAY, cheque("second", "Sara Hamdan", { chequeNumber: "000202" })]) });
  await open();
  const [name, act] = one.split("/");
  const hint = act === "It came back" ? "Return reason" : "Cheque number";
  const first = await openWindow(openRow(name), new RegExp(`^${act}`));
  fill(first, hint, "typed for the first");
  press(first, "Cancel");
  await windowGone();
  const next = await openWindow(openRow("Sara Hamdan"), new RegExp(`^${act}`));
  expect(words(next)).toContain("000202");
  expect(field(next, hint).value).toBe("");
});

/** The dealership's currency, the one recorded on the cheque, the step, amounts that come to nothing, and the smallest that does not. */
const SMALLEST = [
  ["a dealership in dollars", "USD", {}, "0.01", ["0.001", "0.004"], "0.01"],
  ["a dealership in dinars", "JOD", {}, "0.001", ["0.0004"], "0.001"],
  ["a cheque recorded in dollars, in a dealership in dinars", "JOD", { amountMinor: 60_000, currency: "USD" }, "0.01", ["0.001", "0.004"], "0.01"],
  // The server rounds what replaces a customer's cheque in the dealership's currency, so 0.001 would be saved as nothing.
  ["a cheque recorded in dinars, in a dealership in dollars", "USD", { amountMinor: 600_000, currency: "JOD" }, "0.001", ["0.001", "0.004"], "0.01"],
] as const;

test.each(SMALLEST)("a replacement steps by the smallest part of its currency, and is never sent for nothing: %s", async (_name, currency, face, step, nothing, smallest) => {
  server.settings = { currency, currencySymbol: "", timezone: "Asia/Amman" };
  only(cheque("one", "Omar Khalil", face));
  await open();
  const window = await openWindow(openRow("Omar Khalil"), /^They replaced it/);
  const replace = within(window).getByRole<HTMLButtonElement>("button", { name: "Replace" });
  fill(window, "Bank", "B");
  fill(window, "Cheque number", "7");
  const off = ["", "0", "-5", ...nothing].filter((amount) => {
    fill(window, "Amount", amount);
    return replace.disabled;
  });
  // The label names the currency the server records the replacement in, also when the old cheque carried another one.
  expect({ label: labelOf(field(window, "Amount")), step: field(window, "Amount").step, off })
    .toEqual({ label: `Amount (${currency})`, step, off: ["", "0", "-5", ...nothing] });
  fill(window, "Amount", smallest);
  await send(window, "Replace");
  expect(sent("replaceCheque")).toMatchObject([{ chequeId: "one", amount: Number(smallest) }]);
});

test("a replacement waits for the currency, and someone who may not read the settings can send one too", async () => {
  server.permissions = ACCOUNTANT.filter((permission) => permission !== "view:settings");
  server.answers[OWN_CURRENCY] = undefined;
  only(TODAY);
  const { changed } = await open();
  const window = await openWindow(openRow("Omar Khalil"), /^They replaced it/);
  for (const [name, value] of [["Bank", "B"], ["Cheque number", "7"], ["Amount", "450"]]) fill(window, name, value);
  const replace = within(window).getByRole<HTMLButtonElement>("button", { name: "Replace" });
  expect(replace.disabled).toBe(true);
  changed(() => (server.answers[OWN_CURRENCY] = "JOD"));
  expect(replace.disabled).toBe(false);
  await send(window, "Replace");
  expect(sent("replaceCheque")).toMatchObject([{ chequeId: "today", amount: 450 }]);
});

/** What the window of a replacement says about the currency it needs: on its way, and not read. */
const CURRENCY = [
  ["en", "Checking the currency", "We could not read the currency of the dealership, so the replacement cannot be recorded yet.", "Amount (JOD)"],
  ["ar", "عم نشوف العملة", "ما قدرنا نقرأ عملة المعرض، فما بنقدر نسجّل الشيك البديل لسا.", "المبلغ (د.أ)"],
] as const;

test.each(CURRENCY)("a currency that cannot be read is said in the window, and asked again without losing what was typed: %s", async (locale, reading, failed, label) => {
  const say = getDictionary(locale);
  const typed = [[say.Bank, "Second Example Bank"], [say.ChequeNumber, "77"], [say.Amount, "450"]] as const;
  vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
  server.answers[OWN_CURRENCY] = new Error("synthetic");
  only(TODAY);
  const { changed } = await open();
  await waitFor(() => expect(document.querySelector("[data-cheque]")).not.toBeNull());
  const window = await openWindow(openRow("Omar Khalil"), new RegExp(`^${say.ChequesDo_replace}`));
  const replace = () => within(window).getByRole<HTMLButtonElement>("button", { name: say.Replace });
  const alert = () => words(within(window).queryByRole("alert"));
  for (const [name, value] of typed) fill(window, name, value);
  expect(document.querySelector('[data-cheque="today"]')).not.toBeNull();
  expect(alert()).toBe(failed);
  expect(replace().disabled).toBe(true);

  // It lets go of the failure and asks again, and the second failure is said too.
  press(window, say.WorkRetry);
  expect([alert(), words(within(window).queryByRole("status"))]).toEqual(["", reading]);
  await waitFor(() => expect(alert()).toBe(failed));

  changed(() => (server.answers[OWN_CURRENCY] = undefined));
  expect(words(within(window).queryByRole("status"))).toBe(reading);
  expect(replace().disabled).toBe(true);
  changed(() => (server.answers[OWN_CURRENCY] = "JOD"));
  expect([alert(), within(window).queryByRole("status")]).toEqual(["", null]);
  expect(typed.map(([name]) => field(window, name).value)).toEqual(typed.map(([, value]) => value));
  expect(labelOf(field(window, say.Amount))).toBe(label);
  await send(window, say.Replace);
  await windowGone();
  expect(sent("replaceCheque")).toMatchObject([{ chequeId: "today", bank: "Second Example Bank", chequeNumber: "77", amount: 450 }]);
});

test("a window whose currency could not be read can be left, and the list behind it still works", async () => {
  server.answers[OWN_CURRENCY] = new Error("synthetic");
  await open();
  const row = openRow("Omar Khalil");
  press(await openWindow(row, /^They replaced it/), "Cancel");
  await windowGone();
  await send(await openWindow(row, /^I deposited it/), "Yes, I deposited it");
  expect(server.sent.map(({ name, args }) => [name, args.chequeId])).toEqual([["collections:depositCheque", "today"]]);
});

/** The window of a replacement in a dealership in dinars, all filled in, and what stands in it. */
async function filledInDinars() {
  only(TODAY);
  const { changed } = await open();
  const window = await openWindow(openRow("Omar Khalil"), /^They replaced it/);
  const day = getDictionary("en").ChequesField_date;
  for (const [name, value] of [["Bank", "B"], ["Cheque number", "7"], [day, "2027-02-01"], ["Amount", "450"]]) fill(window, name, value);
  const stands = () => ["Bank", "Cheque number", day, "Amount"].map((name) => field(window, name).value);
  expect(stands()).toEqual(["B", "7", "2027-02-01", "450"]);
  return { changed, window, stands };
}
/** The amount is empty and named in dollars, the rest still stands, and Replace waits until the amount is typed again. */
async function askedAgainInDollars({ window, stands }: Awaited<ReturnType<typeof filledInDinars>>) {
  const replace = within(window).getByRole<HTMLButtonElement>("button", { name: "Replace" });
  expect({ stands: stands(), off: replace.disabled }).toEqual({ stands: ["B", "7", "2027-02-01", ""], off: true });
  expect(labelOf(field(window, "Amount"))).toBe("Amount (USD)");
  fill(window, "Amount", "630");
  await send(window, "Replace");
  expect(sent("replaceCheque")).toMatchObject([{ bank: "B", chequeNumber: "7", chequeDate: Date.UTC(2027, 1, 1), amount: 630 }]);
}

test("an amount typed in one currency is typed again when the currency changes while the window is open", async () => {
  const opened = await filledInDinars();
  opened.changed(() => (server.answers[OWN_CURRENCY] = "USD"));
  await askedAgainInDollars(opened);
});

test("an amount typed in one currency is typed again when another one comes back after a failed read, and stays for the same one", async () => {
  const opened = await filledInDinars();
  const { changed, window, stands } = opened;
  const failsThenAnswers = async (currency: string) => {
    changed(() => (server.answers[OWN_CURRENCY] = new Error("synthetic")));
    expect(within(window).queryByRole("alert")).not.toBeNull();
    server.answers[OWN_CURRENCY] = currency;
    press(window, getDictionary("en").WorkRetry);
    await waitFor(() => expect([within(window).queryByRole("alert"), within(window).queryByRole("status")]).toEqual([null, null]));
  };
  await failsThenAnswers("JOD");
  expect(stands()).toEqual(["B", "7", "2027-02-01", "450"]);
  await failsThenAnswers("USD");
  await askedAgainInDollars(opened);
});

/** Each action, and the button of its window that sends it. */
const SENDS = [
  ["I deposited it", "Yes, I deposited it"],
  ["It came back", "Return"],
  ["They replaced it", "Replace"],
  ["It cleared", "Clear"],
] as const;
/** The window of an action on a cheque, with what it needs filled in. */
async function readyWindow(act: string, name = "Omar Khalil") {
  const window = await openWindow(openRow(name), new RegExp(`^${act}`));
  if (act === "They replaced it") for (const [name, value] of [["Bank", "B"], ["Cheque number", "7"], ["Amount", "450"]]) fill(window, name, value);
  if (act === "It cleared") await choose(window, "Operating bank");
  return window;
}

test.each(SENDS)("a cheque that changed since it was seen closes the window and says so: %s", async (act, button) => {
  server.command.mockRejectedValue(refusal());
  only(FACED);
  await open();
  const window = await readyWindow(act);
  await send(window, button);
  await windowGone();
  expect(toast.error).toHaveBeenCalledTimes(1);
  expect(toast.success).not.toHaveBeenCalled();
});

test("another refusal of a deposit is said, and the window stays", async () => {
  server.command.mockRejectedValue(new ConvexError("Only held cheques can be deposited."));
  await open();
  const window = await openWindow(openRow("Omar Khalil"), /^I deposited it/);
  await send(window, "Yes, I deposited it");
  expect(toast.error).toHaveBeenCalledWith("Only held cheques can be deposited.");
  expect(window.isConnected).toBe(true);
});

test("a clearing whose answer was lost is sent again as the same command, also after another cheque was opened", async () => {
  server.command.mockRejectedValueOnce(lost());
  const other = cheque("other", "Sara Hamdan", { status: "DEPOSITED", chequeNumber: "000202" });
  lists({ DEPOSITED: page([AT_BANK, other]) });
  const { changed } = await open();
  const first = await openWindow(openRow("Sami Zaid"), /^It cleared/);
  await choose(first, "Operating bank");
  await send(first, "Clear");
  await within(first).findByRole("alert");
  press(first, "Cancel");
  await windowGone();

  const second = await openWindow(openRow("Sara Hamdan"), /^It cleared/);
  await choose(second, "Second bank");
  await send(second, "Clear");
  await windowGone();

  // The row moved while nobody knew whether the first one went through.
  changed(() => lists({ DEPOSITED: page([{ ...AT_BANK, amountMinor: 1, currency: "JOD" }, other]) }));
  await send(await openWindow(openRow("Sami Zaid"), /^It cleared/), "Clear");
  const [once, between, again] = sent("clearCheque");
  expect(again).toEqual(once);
  expect(once).toMatchObject({ chequeId: "bank", bankAccountId: "bank-1", expectedStatus: "DEPOSITED", expectedFace: null });
  expect(between).toMatchObject({ chequeId: "other", bankAccountId: "bank-2" });
  expect(between.idempotencyKey).not.toBe(once.idempotencyKey);
});

/** Every way out of a window. */
const LEAVE: Readonly<Record<string, (window: HTMLElement) => void>> = {
  Cancel: (window) => press(window, "Cancel"),
  "the cross": (window) => press(window, "Close"),
  Escape: (window) => void fireEvent.keyDown(window, { key: "Escape" }),
  "a click beside it": () => void fireEvent.pointerDown(document.body, { button: 0, pointerType: "mouse" }),
};
const WAYS = SENDS.flatMap(([act, button]) => Object.keys(LEAVE).map((way) => [act, way, button] as const));

/** The next command gets no answer until the test gives one: this is what a lost connection looks like from here. */
function noAnswerYet() {
  let settle = { done: () => {}, fail: (_error: unknown) => {} };
  server.command.mockReturnValueOnce(new Promise((done, fail) => (settle = { done: () => done("done"), fail })));
  return settle;
}
const UNCONFIRMED = "The last step is still being saved. It is not confirmed yet.";
const actionsOf = (row: HTMLElement) => SENDS.map(([act]) => within(row).getByRole("button", { name: new RegExp(`^${act}`) }));
const areOff = (row: HTMLElement) => actionsOf(row).map((button) => button.getAttribute("aria-disabled") === "true");

test.each(WAYS)("a window can be left while it saves, and its cheque is not sent again without an answer: %s, by %s", async (act, way, button) => {
  noAnswerYet();
  only(FACED);
  await open();
  const row = openRow("Omar Khalil");
  const window = await readyWindow(act);
  // The click beside a window is heard only from the moment after it opened.
  await new Promise((done) => setTimeout(done, 0));
  press(window, button);
  expect(words(row)).not.toContain(UNCONFIRMED);
  LEAVE[way](window);
  await windowGone();

  expect(words(row)).toContain(UNCONFIRMED);
  expect(areOff(row)).toEqual([true, true, true, true]);
  for (const action of actionsOf(row)) fireEvent.click(action);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /^I deposited the cheque of/ })).toBeNull();
  expect(server.sent).toHaveLength(1);
  expect(toast.success).not.toHaveBeenCalled();
  expect(toast.error).not.toHaveBeenCalled();
});

const ANSWERS: Readonly<Record<string, unknown>> = {
  "it was saved": null,
  "it was refused": new ConvexError("The server refused it."),
  "the cheque had changed": refusal(),
};
const LATE_ANSWERS = SENDS.flatMap(([act, button]) => Object.keys(ANSWERS).map((answer) => [act, answer, button] as const));

test.each(LATE_ANSWERS)("an answer that comes after the window was left is said, and leaves the next window alone: %s, %s", async (act, answer, button) => {
  const late = noAnswerYet();
  lists({ HELD: page([FACED, cheque("second", "Sara Hamdan", { chequeNumber: "000202" })]), RETURNED: page([]), DEPOSITED: page([]) });
  await open();
  const row = openRow("Omar Khalil");
  const window = await readyWindow(act);
  press(window, button);
  press(window, "Cancel");
  await windowGone();
  expect(screen.getByRole("button", { name: /^I deposited the cheque of .?Sara Hamdan/ })).toBeTruthy();

  // The next cheque does not wait for the first one.
  const next = await readyWindow(act, "Sara Hamdan");
  const error = ANSWERS[answer];
  if (error) late.fail(error);
  else late.done();
  await waitFor(() => expect(words(row)).not.toContain(UNCONFIRMED));
  expect(toast.success).toHaveBeenCalledTimes(error ? 0 : 1);
  expect(toast.error).toHaveBeenCalledTimes(error ? 1 : 0);
  if (answer === "it was refused") expect(toast.error).toHaveBeenCalledWith("The server refused it.");
  expect(next.isConnected).toBe(true);
  await send(next, button);
  await windowGone();
  expect(server.sent.map(({ args }) => args.chequeId)).toEqual(["faced", "second"]);
  expect(areOff(row)).toEqual([false, false, false, false]);
});

test("a cheque that leaves its list while its step has no answer is kept from a second one when it is back", async () => {
  const late = noAnswerYet();
  const none = () => lists({ HELD: page([]), RETURNED: page([]), DEPOSITED: page([]) });
  only(FACED);
  const { changed } = await open();
  const window = await readyWindow("They replaced it");
  press(window, "Replace");
  press(window, "Cancel");
  await windowGone();
  changed(none);
  expect(document.querySelector("[data-cheque]")).toBeNull();
  changed(() => only(FACED));
  expect(words(openRow("Omar Khalil"))).toContain(UNCONFIRMED);
  expect(areOff(openRow("Omar Khalil"))).toEqual([true, true, true, true]);

  // The answer comes while the cheque is on no list, and still lets go of it.
  changed(none);
  late.done();
  await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
  changed(() => only(FACED));
  expect(words(openRow("Omar Khalil"))).not.toContain(UNCONFIRMED);
  expect(areOff(openRow("Omar Khalil"))).toEqual([false, false, false, false]);
  expect(server.sent).toHaveLength(1);
});

test("a clearing that was left while it saved, and whose answer was then lost, is sent again as the same command", async () => {
  const late = noAnswerYet();
  only(FACED);
  await open();
  const window = await readyWindow("It cleared");
  press(window, "Clear");
  press(window, "Cancel");
  await windowGone();
  late.fail(lost());
  await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
  await send(await openWindow(openRow("Omar Khalil"), /^It cleared/), "Clear");
  const [once, again] = sent("clearCheque");
  expect(again).toEqual(once);
});

test("a search stays in reach when the cheque it found leaves its list", async () => {
  const second = cheque("second", "Sara Hamdan", { chequeNumber: "000202" });
  const now = (...held: Parameters<typeof page>[0]) => lists({ HELD: page(held), RETURNED: page([]), DEPOSITED: page([]) });
  const shown = () => [...document.querySelectorAll("[data-cheque]")].map((row) => row.getAttribute("data-cheque"));
  now(FACED, second);
  const { changed } = await open();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "omar" } });
  expect(shown()).toEqual(["faced"]);

  const window = await readyWindow("It cleared");
  await send(window, "Clear");
  await windowGone();
  changed(() => now(second));
  expect(shown()).toEqual([]);
  expect(screen.getByText("No cheque shown here has that name or number.")).toBeTruthy();
  press(document.body, "Clear search");
  expect(shown()).toEqual(["second"]);

  // Also when none is left to search, and another one arrives after that.
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "sara" } });
  changed(() => now());
  expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("sara");
  changed(() => now(FACED));
  expect(shown()).toEqual([]);
  press(document.body, "Clear search");
  expect(shown()).toEqual(["faced"]);
});

test("closing a window gives the keyboard back to the button that opened it, or to the title once that is gone", async () => {
  const { changed } = await open();
  const button = within(openRow("Aida Nassar")).getByRole("button", { name: /^They replaced it/ });
  button.focus();
  fireEvent.click(button);
  press(await screen.findByRole("dialog"), "Cancel");
  await windowGone();
  expect(document.activeElement).toBe(button);

  fireEvent.click(button);
  const window = await screen.findByRole("dialog");
  changed(() => lists({ RETURNED: page([]) }));
  expect(button.isConnected).toBe(false);
  press(window, "Cancel");
  await windowGone();
  expect(document.activeElement?.id).toBe("page-title");
  expect(BACK.status).toBe("RETURNED");
});
