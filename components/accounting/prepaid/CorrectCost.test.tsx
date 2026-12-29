/** Correcting one cost: exactly what is sent, what stops it, and what survives a lost answer (SCRUM-1207). */
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("convex/react", async () => (await import("./__fixtures__/prepaidServer")).prepaidReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/prepaid",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { openPart, openRow, openWindow, press, said, type, windowGone, words } from "../cash/__fixtures__/openCash";
import {
  ACCOUNTANT, askedFor, calmDay, COMPARED, CORRECT, cost, COSTS, does, LOOKS_ONLY, MOST_TAX, NOW, people, REFUND_BANKS, REQUESTS, sentTo, server,
  subscription,
} from "./__fixtures__/prepaidServer";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  toast.success.mockReset();
  calmDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const lost = new Error("[CONVEX M(prepaidExpenses:correctSchedule)] [Request ID: 1] Server Error");
const NO_ANSWER = "We sent this correction, but no clear answer came back. It may already be recorded.";
const AGAIN = "Send the same again";
const SEE = /^See the correction that had no answer/;
const window = (name = "Showroom insurance") => openWindow(openRow(name), /^Money came back or the term changed/);
async function opened(...parts: string[]) {
  const view = await openPart("prepaid");
  const dialog = await window();
  for (const part of parts) choose(dialog, part);
  return { ...view, dialog };
}
/** Ticks what happened, or takes the tick off again. */
const choose = (dialog: HTMLElement, part: string) => fireEvent.click(within(dialog).getByText(part));
const BACK = "Money came back";
const USELESS = "It is no longer useful";
const TERM = "The term changed";
const send = (dialog: HTMLElement) => press(dialog, "Record the correction");
const alerts = (dialog: HTMLElement) => within(dialog).getAllByRole("alert").map(words);
/** A correction with nothing in it but its key: each test adds what it sends. */
const EMPTY = {
  orgId: "org-a", scheduleId: "cost-1", refundMinor: 0, refundTaxMinor: undefined, refundPaymentMethod: undefined, refundBankAccountId: undefined,
  reference: undefined, writeOffMinor: 0, newTermMonths: undefined, accountingDate: undefined, idempotencyKey: expect.any(String),
};

describe("what is sent", () => {
  test("a refund by card sends what the old window sent", async () => {
    const { dialog } = await opened(BACK);
    type(dialog, /How much came back/, "126.400");
    type(dialog, /How much tax/, "20.224");
    within(dialog).getByRole("radio", { name: "Card" }).click();
    type(dialog, /Which bank account/, "bank-main");
    type(dialog, /^Reference/, " Slip 7 ");
    type(dialog, /^When/, "2026-12-10");
    type(dialog, /^Why/, " Two months returned ");
    send(dialog);
    await windowGone();
    expect(sentTo(CORRECT)).toEqual([{
      ...EMPTY, refundMinor: 126_400, refundTaxMinor: 20_224, refundPaymentMethod: "CARD", refundBankAccountId: "bank-main", reference: "Slip 7",
      accountingDate: Date.UTC(2026, 11, 10), reason: "Two months returned",
    }]);
    expect(toast.success).toHaveBeenCalledWith("The correction was recorded.");
  });

  test("cash names no bank, a tax left empty is none, and today is not sent as a date", async () => {
    const { dialog } = await opened(BACK);
    type(dialog, /How much came back/, "٥٠");
    within(dialog).getByRole("radio", { name: "Cash" }).click();
    type(dialog, /^Why/, "Returned");
    expect(within(dialog).queryByLabelText(/Which bank account/)).toBeNull();
    send(dialog);
    await windowGone();
    expect(sentTo(CORRECT)).toEqual([{ ...EMPTY, refundMinor: 50_000, refundTaxMinor: 0, refundPaymentMethod: "CASH", reason: "Returned" }]);
    expect(askedFor(REFUND_BANKS)).toEqual([]);
  });

  test("the three can be combined", async () => {
    const { dialog } = await opened(BACK, USELESS, TERM);
    type(dialog, /How much came back/, "100");
    within(dialog).getByRole("radio", { name: "Cheque" }).click();
    type(dialog, /How much to write off/, "50.5");
    type(dialog, /How many months/, "9");
    type(dialog, /^Why/, "Shorter");
    press(dialog, "Send it for approval");
    await windowGone();
    expect(sentTo(CORRECT)).toEqual([{
      ...EMPTY, refundMinor: 100_000, refundTaxMinor: 0, refundPaymentMethod: "CHEQUE", writeOffMinor: 50_500, newTermMonths: 9, reason: "Shorter",
    }]);
  });

  test("one press sends one correction, also when the button is pressed again before the answer, and going back sends none", async () => {
    const { dialog } = await opened(TERM);
    type(dialog, /How many months/, "9");
    type(dialog, /^Why/, "Shorter");
    expect([...dialog.querySelectorAll<HTMLButtonElement>("button")].filter((one) => one.type === "submit").map(words)).toEqual(["Record the correction"]);
    press(dialog, "Go back");
    await windowGone();
    expect(server.sent).toEqual([]);
    const again = await window();
    // Both presses fall before the page is drawn again, so the second still finds the button as it was.
    const main = within(again).getByRole("button", { name: "Record the correction" });
    act(() => {
      main.click();
      main.click();
    });
    await windowGone();
    expect(server.sent).toHaveLength(1);
    expect(sentTo(CORRECT)).toHaveLength(1);
  });

  test("a part that was taken off again is not sent", async () => {
    const { dialog } = await opened(BACK, TERM);
    type(dialog, /How much came back/, "100");
    choose(dialog, BACK);
    type(dialog, /How many months/, "18");
    type(dialog, /^Why/, "Longer");
    expect(within(dialog).queryByLabelText(/^When/)).toBeNull();
    send(dialog);
    await windowGone();
    expect(sentTo(CORRECT)).toEqual([{ ...EMPTY, newTermMonths: 18, reason: "Longer" }]);
  });

  test("a write-off waits for a decision unless the owner records it", async () => {
    does[CORRECT] = { status: "PENDING", correctionId: null, requestId: "request-2" };
    const { dialog } = await opened(USELESS);
    expect(words(dialog)).toContain("A write-off needs approval");
    type(dialog, /How much to write off/, "10");
    type(dialog, /^Why/, "Closed");
    press(dialog, "Send it for approval");
    await windowGone();
    expect(toast.success).toHaveBeenCalledWith("The correction was sent for approval.");
    cleanup();
    people.owner = true;
    const owner = await opened(USELESS);
    expect(words(owner.dialog)).not.toContain("needs approval");
    expect(within(owner.dialog).getByRole("button", { name: "Record the correction" })).toBeTruthy();
  });
});

describe("what stops it", () => {
  test("nothing is chosen for anyone", async () => {
    const { dialog } = await opened();
    send(dialog);
    await waitFor(() => expect(alerts(dialog)).toEqual(["Choose what happened.", "Write why."]));
    choose(dialog, BACK);
    expect(alerts(dialog)).toEqual(["Write an amount above zero.", "Choose where it went.", "Write why."]);
    expect(server.sent).toEqual([]);
  });

  test("more than is left, more tax than can come back, and too few months", async () => {
    const { dialog } = await opened(BACK, USELESS, TERM);
    type(dialog, /How much came back/, "300");
    type(dialog, /How much tax/, "80.001");
    within(dialog).getByRole("radio", { name: "Cash" }).click();
    type(dialog, /How much to write off/, "200.001");
    type(dialog, /How many months/, "7");
    type(dialog, /^Why/, "Wrong");
    press(dialog, "Send it for approval");
    await waitFor(() => expect(alerts(dialog)).toEqual([
      "At most 80 JOD of tax can come back.", "Only 500 JOD is left of it.", "7 are already counted, so write more than that.",
    ]));
    // Exactly everything that is left ends it with the last counted month.
    type(dialog, /How much to write off/, "200");
    type(dialog, /How much tax/, "80");
    expect(within(dialog).queryAllByRole("alert")).toEqual([]);
  });

  test("a list of banks that is cut short, empty or unread offers none", async () => {
    for (const [answer, words_] of [
      [{ banks: [{ _id: "bank-main", name: "Main account", currency: "JOD" }], truncated: true }, "There are too many bank accounts"],
      [{ banks: [], truncated: false }, "There is no bank account in this currency."],
      [new Error("down"), "We could not load the bank accounts."],
    ] as const) {
      calmDay();
      server.answers[REFUND_BANKS] = answer;
      const { dialog } = await opened(BACK);
      within(dialog).getByRole("radio", { name: "Bank Transfer" }).click();
      await waitFor(() => expect(words(dialog)).toContain(words_));
      expect(within(dialog).getAllByRole("option")).toHaveLength(1);
      cleanup();
    }
  });

  test("a cost that was stopped meanwhile is sent nothing", async () => {
    const { dialog, changed } = await opened(TERM);
    type(dialog, /How many months/, "18");
    type(dialog, /^Why/, "Longer");
    changed(() => { server.answers[COSTS] = [cost({ status: "CANCELLED" }), subscription()]; });
    send(dialog);
    await waitFor(() => expect(alerts(dialog)).toEqual(["This cost can no longer be corrected. We sent nothing."]));
    expect(server.sent).toEqual([]);
  });

  test.each([
    ["what is left", { recognizedMinor: 800_000 }, "Now 400 JOD is left, and 7 of 12 months are counted."],
    ["the counted months", { monthsRecognized: 8 }, "Now 500 JOD is left, and 8 of 12 months are counted."],
    ["the term", { termMonths: 14 }, "Now 500 JOD is left, and 7 of 14 months are counted."],
  ])("a change of %s while the window is open is shown before anything is sent", async (_, more, now) => {
    const { dialog, changed } = await opened(TERM);
    expect(words(dialog)).toContain("500 JOD left · 7 of 12 months counted");
    type(dialog, /How many months/, "18");
    type(dialog, /^Why/, "Longer");
    changed(() => { server.answers[COSTS] = [cost(more), subscription()]; });
    send(dialog);
    expect(await said(dialog)).toContain(now);
    expect(server.sent).toEqual([]);
    send(dialog);
    await windowGone();
    expect(sentTo(CORRECT)).toHaveLength(1);
  });

  test("while what is left cannot be read, nothing is sent", async () => {
    for (const answer of [undefined, new Error("down")]) {
      const { dialog, changed } = await opened(TERM);
      type(dialog, /How many months/, "18");
      type(dialog, /^Why/, "Longer");
      changed(() => { server.answers[COSTS] = answer; });
      send(dialog);
      expect(await said(dialog)).toBe("We could not check what is left of this cost. We sent nothing. Try again in a moment.");
      expect(server.sent).toEqual([]);
      cleanup();
      calmDay();
    }
  });

  test("the keyboard goes to the question that has no answer", async () => {
    const { dialog } = await opened();
    send(dialog);
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole("checkbox", { name: BACK })));
  });

  test("a limit that is not known is left to the server", async () => {
    server.answers[MOST_TAX] = new Error("down");
    const { dialog } = await opened(BACK);
    expect(words(dialog)).toContain("It is added to the amount above.");
    expect(words(dialog)).not.toContain("At most");
  });
});

describe("a lost answer", () => {
  async function losesOne() {
    server.command.mockRejectedValueOnce(lost);
    const view = await opened(BACK);
    const { dialog } = view;
    type(dialog, /How much came back/, "500");
    within(dialog).getByRole("radio", { name: "Cash" }).click();
    type(dialog, /^Why/, "Returned");
    send(dialog);
    expect(await said(dialog)).toBe(NO_ANSWER);
    return view;
  }

  test("it cannot be changed: a refund goes out again as it was, with no write-off added", async () => {
    const { dialog, changed } = await losesOne();
    expect(within(dialog).queryAllByRole("textbox")).toEqual([]);
    expect(within(dialog).queryByText(USELESS)).toBeNull();
    for (const part of ["500 JOD", "Cash", "Returned"]) expect(words(dialog)).toContain(part);
    // It was recorded after all, so the cost has nothing left: sent again, the server answers from the same key.
    changed(() => { server.answers[COSTS] = [cost({ status: "FULLY_AMORTIZED", recognizedMinor: 700_000, totalMinor: 700_000 }), subscription()]; });
    press(dialog, AGAIN);
    await windowGone();
    const [first, second] = sentTo(CORRECT);
    expect(second).toEqual(first);
    expect(first).toEqual({ ...EMPTY, refundMinor: 500_000, refundTaxMinor: 0, refundPaymentMethod: "CASH", reason: "Returned" });
  });

  test("a bank account closed meanwhile does not stop the same one from going out again", async () => {
    server.command.mockRejectedValueOnce(lost);
    const { dialog, changed } = await opened(BACK);
    type(dialog, /How much came back/, "100");
    within(dialog).getByRole("radio", { name: "Bank Transfer" }).click();
    type(dialog, /Which bank account/, "bank-main");
    type(dialog, /^Why/, "Returned");
    send(dialog);
    await waitFor(() => expect(sentTo(CORRECT)).toHaveLength(1));
    await waitFor(() => expect(alerts(dialog)).toHaveLength(1));
    changed(() => {
      server.answers[REFUND_BANKS] = { banks: [], truncated: false };
      server.answers[COSTS] = undefined;
    });
    expect(words(dialog)).toContain("Main account");
    press(dialog, AGAIN);
    await windowGone();
    const [first, second] = sentTo(CORRECT);
    expect(second).toEqual(first);
    expect(second).toMatchObject({ refundBankAccountId: "bank-main" });
  });

  test("it stays through going back and another cost's window, and the page is not calm meanwhile", async () => {
    const { dialog } = await losesOne();
    press(dialog, "Go back");
    await windowGone();
    const top = document.getElementById("prepaid-status")!.closest("section")!;
    expect(words(top)).toContain("The answer to your correction of Showroom insurance did not arrive.");
    expect(words(top)).not.toContain("Nothing was needed");
    press(await window("System subscription"), "Go back");
    press(await openWindow(openRow("Showroom insurance"), SEE), AGAIN);
    await windowGone();
    expect(sentTo(CORRECT)[1]).toEqual(sentTo(CORRECT)[0]);
    expect(words(top)).not.toContain("did not arrive");
  });

  test("only someone who can open the correction is told to look at it", async () => {
    const { dialog, changed } = await losesOne();
    press(dialog, "Go back");
    await windowGone();
    const top = document.getElementById("prepaid-status")!.closest("section")!;
    changed(() => { server.permissions = LOOKS_ONLY; });
    expect(words(top)).not.toContain("did not arrive");
    changed(() => { server.permissions = ACCOUNTANT; });
    expect(words(top)).toContain("The answer to your correction of Showroom insurance did not arrive.");
    press(await openWindow(openRow("Showroom insurance"), SEE), AGAIN);
    await windowGone();
    expect(sentTo(CORRECT)[1]).toEqual(sentTo(CORRECT)[0]);
  });

  test("a cost that finished meanwhile still opens it", async () => {
    const { dialog, changed } = await losesOne();
    press(dialog, "Go back");
    await windowGone();
    changed(() => { server.answers[COSTS] = [cost({ status: "FULLY_AMORTIZED", recognizedMinor: 700_000, totalMinor: 700_000 }), subscription()]; });
    openRow("Finished earlier");
    press(await openWindow(openRow("Showroom insurance"), SEE), AGAIN);
    await windowGone();
    expect(sentTo(CORRECT)[1]).toEqual(sentTo(CORRECT)[0]);
  });

  test("a try that is refused or lost again changes nothing of it", async () => {
    const { dialog } = await losesOne();
    for (const answer of [lost, new ConvexError("Accounting period 2026-12 is closed.")]) {
      server.command.mockRejectedValueOnce(answer);
      press(dialog, AGAIN);
      await waitFor(() => expect(alerts(dialog)).toHaveLength(2));
      await waitFor(() => expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: AGAIN }).disabled).toBe(false));
    }
    expect(alerts(dialog)[1]).toContain("2026-12");
    press(dialog, AGAIN);
    await windowGone();
    const [first, ...others] = sentTo(CORRECT);
    expect(others).toEqual([first, first, first]);
  });

  test("starting a new one comes after a line that says what to check, is empty, and has a key of its own", async () => {
    const { dialog } = await losesOne();
    const text = words(dialog);
    expect(text).toContain("first look at the corrections of this cost and at those waiting for a decision");
    expect(text.indexOf("first look at")).toBeLessThan(text.indexOf("Start a new one"));
    press(dialog, "Start a new one");
    expect(sentTo(CORRECT)).toHaveLength(1);
    choose(dialog, TERM);
    type(dialog, /How many months/, "18");
    type(dialog, /^Why/, "Longer");
    send(dialog);
    await windowGone();
    const [first, second] = sentTo(CORRECT);
    expect(second).toEqual({ ...EMPTY, newTermMonths: 18, reason: "Longer" });
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  test.each([
    ["became the owner", false, "Send it for approval"],
    ["is not the owner any more", true, "Record the correction"],
  ])("a write-off is not sent again by someone who %s since", async (_, owned, button) => {
    people.owner = owned;
    server.command.mockRejectedValueOnce(lost);
    const { dialog, changed } = await opened(USELESS);
    type(dialog, /How much to write off/, "10");
    type(dialog, /^Why/, "Closed");
    press(dialog, button);
    expect(await said(dialog)).toBe(NO_ANSWER);
    expect(within(dialog).getByRole("button", { name: AGAIN })).toBeTruthy();
    changed(() => { people.owner = !owned; });
    expect(within(dialog).queryByRole("button", { name: AGAIN })).toBeNull();
    expect(words(dialog)).toContain("Your role has changed since this was sent, so it cannot be sent again as it was.");
    expect(words(dialog)).toContain("first look at the corrections of this cost and at those waiting for a decision");
    expect(words(dialog)).not.toContain("does not record it twice");
    expect(sentTo(CORRECT)).toHaveLength(1);
    press(dialog, "Start a new one");
    expect(within(dialog).getByRole("checkbox", { name: USELESS })).toBeTruthy();
  });

  test("a refund alone goes out again whatever the role is", async () => {
    const { dialog, changed } = await losesOne();
    changed(() => { people.owner = true; });
    press(dialog, AGAIN);
    await windowGone();
    expect(sentTo(CORRECT)[1]).toEqual(sentTo(CORRECT)[0]);
  });
});

describe("the right to correct is withdrawn while an answer is awaited", () => {
  const WAITING = "We sent this correction, and its answer has not come yet.";
  const SEE_IT = /^(See the correction you sent|Money came back)/;
  const top = () => document.getElementById("prepaid-status")!.closest("section")!;
  /** Sends a new term, loses the right before the answer and gets it back. */
  async function givenBack() {
    let answer: { with: (value: unknown) => void; fail: (why: Error) => void } | undefined;
    server.command.mockImplementationOnce(() => new Promise((resolve, reject) => { answer = { with: resolve, fail: reject }; }));
    const view = await opened(TERM);
    type(view.dialog, /How many months/, "18");
    type(view.dialog, /^Why/, "Longer");
    send(view.dialog);
    // The usual send shows the form it was written in until the answer comes, and nothing is called lost.
    expect(within(view.dialog).getAllByRole("textbox").length).toBeGreaterThan(0);
    expect(words(view.dialog)).not.toContain(WAITING);
    expect(words(top())).not.toContain("did not arrive");
    view.changed(() => { server.permissions = LOOKS_ONLY; });
    await windowGone();
    expect(words(top())).not.toContain("its answer has not come yet");
    view.changed(() => { server.permissions = ACCOUNTANT; });
    // It does not come back by itself.
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    return { ...view, answers: (value: unknown) => act(async () => answer!.with(value)), fails: (why: Error) => act(async () => answer!.fail(why)) };
  }
  async function reopened() {
    const view = await givenBack();
    return { ...view, dialog: await openWindow(openRow("Showroom insurance"), SEE_IT) };
  }

  test("the page is not calm until the answer comes, and does not call it lost", async () => {
    const { answers } = await givenBack();
    expect(words(top())).not.toContain("Nothing was needed");
    expect(words(top())).toContain("Your correction of Showroom insurance was sent, and its answer has not come yet.");
    expect(words(top())).not.toContain("did not arrive");
    await answers({ status: "APPLIED", correctionId: "correction-2", requestId: null });
    expect(words(top())).toContain("Nothing was needed");
    expect(words(top())).not.toContain("has not come yet");
  });

  test("a cost that finished meanwhile still opens what is awaited", async () => {
    const { changed } = await givenBack();
    changed(() => { server.answers[COSTS] = [cost({ status: "FULLY_AMORTIZED", recognizedMinor: 700_000, totalMinor: 700_000 }), subscription()]; });
    openRow("Finished earlier");
    const dialog = await openWindow(openRow("Showroom insurance"), SEE_IT);
    expect(words(dialog)).toContain(WAITING);
    expect([...dialog.querySelectorAll("button")].map((one) => one.type)).not.toContain("submit");
  });

  test("after a late answer the window shows the cost as it is now", async () => {
    const { dialog, changed, answers } = await reopened();
    changed(() => { server.answers[COSTS] = [cost({ termMonths: 18 }), subscription()]; });
    await answers({ status: "APPLIED", correctionId: "correction-2", requestId: null });
    expect(words(dialog)).toContain("500 JOD left · 7 of 18 months counted");
  });

  test("a refusal in the window that sent it does not change the figures under what is written", async () => {
    let refuse: ((why: Error) => void) | undefined;
    server.command.mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject; }));
    const { dialog, changed } = await opened(TERM);
    type(dialog, /How many months/, "18");
    type(dialog, /^Why/, "Longer");
    send(dialog);
    changed(() => { server.answers[COSTS] = [cost({ monthsRecognized: 8 }), subscription()]; });
    await act(async () => refuse!(new ConvexError("Accounting period 2026-12 is closed.")));
    expect(words(dialog)).toContain("7 of 12 months counted");
    send(dialog);
    expect(await said(dialog)).toContain("8 of 12 months are counted");
    expect(sentTo(CORRECT)).toHaveLength(1);
  });

  test("the same cost shows what was sent, and nothing can be sent until the answer comes", async () => {
    const { dialog, fails } = await reopened();
    expect(words(dialog)).toContain(WAITING);
    expect(words(dialog)).toContain("Longer");
    expect(within(dialog).queryAllByRole("textbox")).toEqual([]);
    expect([...dialog.querySelectorAll("button")].map((one) => one.type)).not.toContain("submit");
    expect(within(dialog).queryByRole("button", { name: "Start a new one" })).toBeNull();
    await fails(lost);
    press(dialog, AGAIN);
    await windowGone();
    const [first, ...others] = sentTo(CORRECT);
    expect(others).toEqual([first]);
  });

  test("a late answer is said, and leaves the window that was opened since", async () => {
    const { dialog, answers } = await reopened();
    await answers({ status: "APPLIED", correctionId: "correction-2", requestId: null });
    expect(toast.success).toHaveBeenCalledWith("The correction was recorded.");
    expect(document.querySelector('[role="dialog"]')).toBe(dialog);
    expect(words(dialog)).not.toContain(WAITING);
    // What is written now is a correction of its own.
    choose(dialog, TERM);
    type(dialog, /How many months/, "20");
    type(dialog, /^Why/, "Longer again");
    send(dialog);
    await windowGone();
    const [first, second] = sentTo(CORRECT);
    expect(second).toMatchObject({ newTermMonths: 20, reason: "Longer again" });
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
  });

  test.each([
    ["being read", undefined, "Checking what was paid in advance"],
    ["not loaded", new Error("down"), "We could not load the costs paid in advance."],
  ])("a late answer while the costs are %s opens no form until they are read, and then keeps to that row", async (_, answer, said_) => {
    const { dialog, changed, answers } = await reopened();
    changed(() => { server.answers[COSTS] = answer; });
    await answers({ status: "APPLIED", correctionId: "correction-2", requestId: null });
    expect(words(dialog)).toContain(said_);
    expect(words(dialog)).not.toContain("months counted");
    expect(within(dialog).queryAllByRole("textbox")).toEqual([]);
    expect(within(dialog).queryAllByRole("checkbox")).toEqual([]);
    expect([...dialog.querySelectorAll("button")].map((one) => one.type)).not.toContain("submit");
    changed(() => { server.answers[COSTS] = [cost({ termMonths: 18, recognizedMinor: 800_000 }), subscription()]; });
    expect(words(dialog)).toContain("400 JOD left · 7 of 18 months counted");
    expect(words(dialog)).not.toContain(said_);
    choose(dialog, TERM);
    type(dialog, /How many months/, "20");
    type(dialog, /^Why/, "Longer again");
    // Taken once: what comes later is shown only with a line that says so.
    changed(() => { server.answers[COSTS] = [cost({ termMonths: 18, recognizedMinor: 900_000, monthsRecognized: 8 }), subscription()]; });
    expect(words(dialog)).toContain("400 JOD left · 7 of 18 months counted");
    send(dialog);
    expect(await said(dialog)).toContain("Now 300 JOD is left, and 8 of 18 months are counted.");
    expect(within(dialog).getByLabelText<HTMLInputElement>(/How many months/).value).toBe("20");
    expect(sentTo(CORRECT)).toHaveLength(1);
  });

  test.each([
    ["was counted to its end", [cost({ status: "FULLY_AMORTIZED", recognizedMinor: 1_200_000, monthsRecognized: 12 }), subscription()], "All counted"],
    ["was stopped", [cost({ status: "CANCELLED" }), subscription()], "Stopped"],
    ["is not in the list any more", [subscription()], "It is no longer there."],
    ["could not be checked", [cost({ sourceKind: "UNAVAILABLE", correctionAllowed: false }), subscription()], "it cannot be corrected here"],
  ])("after a late answer, a cost that %s says so and opens no form", async (_, costs, said_) => {
    const { dialog, changed, answers } = await reopened();
    changed(() => { server.answers[COSTS] = costs; });
    await answers({ status: "APPLIED", correctionId: "correction-2", requestId: null });
    expect(words(dialog)).toContain(said_);
    // The correction before it was sent and recorded.
    expect(words(dialog)).not.toContain("We sent nothing");
    expect(within(dialog).queryAllByRole("textbox")).toEqual([]);
    expect(within(dialog).queryAllByRole("checkbox")).toEqual([]);
    expect([...dialog.querySelectorAll("button")].map((one) => one.type)).not.toContain("submit");
    expect(sentTo(CORRECT)).toHaveLength(1);
  });

  test("a late refusal gives back what was written, with the reason", async () => {
    const { dialog, fails } = await reopened();
    await fails(new ConvexError("Accounting period 2026-12 is closed."));
    expect(alerts(dialog).join()).toContain("2026-12");
    expect(within(dialog).getByLabelText<HTMLInputElement>(/How many months/).value).toBe("18");
    send(dialog);
    await windowGone();
    const [first, second] = sentTo(CORRECT);
    expect(second).toEqual(first);
  });

  test("a second try that is still awaited cannot be joined by a third", async () => {
    const { dialog, changed } = await opened(TERM);
    type(dialog, /How many months/, "18");
    type(dialog, /^Why/, "Longer");
    server.command.mockRejectedValueOnce(lost).mockImplementationOnce(() => new Promise(() => undefined));
    send(dialog);
    expect(await said(dialog)).toBe(NO_ANSWER);
    press(dialog, AGAIN);
    changed(() => { server.permissions = LOOKS_ONLY; });
    await windowGone();
    changed(() => { server.permissions = ACCOUNTANT; });
    const again = await openWindow(openRow("Showroom insurance"), /^(See the correction|Money came back)/);
    expect(words(again)).toContain(WAITING);
    expect(within(again).queryByRole("button", { name: AGAIN })).toBeNull();
    expect(within(again).queryByRole("button", { name: "Start a new one" })).toBeNull();
    expect(sentTo(CORRECT)).toHaveLength(2);
  });
});

describe("a correction that is held, whatever the reads do", () => {
  const STATES = ["loading", "failed", "ready"] as const;
  const EVERY = STATES.flatMap((costs) => STATES.flatMap((requests) => STATES.map((books) => ({ costs, requests, books }))));
  const HELD = {
    "none": null,
    "under way": { line: "Your correction of Showroom insurance was sent, and its answer has not come yet.", button: /^See the correction you sent/ },
    "unanswered": { line: "The answer to your correction of Showroom insurance did not arrive.", button: SEE },
  } as const;

  /** Leaves the page with this correction held and no window open. */
  async function holding(held: keyof typeof HELD) {
    if (held === "none") return openPart("prepaid");
    if (held === "unanswered") server.command.mockRejectedValueOnce(lost);
    else server.command.mockImplementationOnce(() => new Promise(() => undefined));
    const view = await opened(TERM);
    type(view.dialog, /How many months/, "18");
    type(view.dialog, /^Why/, "Longer");
    send(view.dialog);
    if (held === "unanswered") {
      expect(await said(view.dialog)).toBe(NO_ANSWER);
      press(view.dialog, "Go back");
    } else {
      view.changed(() => { server.permissions = LOOKS_ONLY; });
    }
    await windowGone();
    return view;
  }

  test.each((["none", "under way", "unanswered"] as const).flatMap((held) => [[held, true], [held, false]] as const))(
    "held: %s, may manage: %s",
    async (held, manages) => {
      const view = await holding(held);
      const good: Record<string, unknown> = { [COSTS]: server.answers[COSTS], [REQUESTS]: server.answers[REQUESTS], [COMPARED]: server.answers[COMPARED] };
      const answer = (name: string, state: (typeof STATES)[number]) => {
        if (state === "loading") return undefined;
        return state === "failed" ? new Error("down") : good[name];
      };
      const wrong: string[] = [];
      for (const { costs, requests, books } of EVERY) {
        view.changed(() => {
          server.permissions = manages ? ACCOUNTANT : LOOKS_ONLY;
          server.answers[COSTS] = answer(COSTS, costs);
          server.answers[REQUESTS] = answer(REQUESTS, requests);
          server.answers[COMPARED] = answer(COMPARED, books);
        });
        const check = (what: string, is: boolean, should: boolean) => {
          if (is !== should) wrong.push(`costs ${costs}, requests ${requests}, books ${books}: ${what} ${is ? "shown" : "missing"}`);
        };
        const top = words(document.getElementById("prepaid-status")!.closest("section"));
        const whole = () => words(document.querySelector("[data-accounting-page]"));
        const read = costs === "ready";
        for (const kind of ["under way", "unanswered"] as const) {
          check(`the line of one ${kind}`, top.includes(HELD[kind].line), read && manages && held === kind);
        }
        check("the calm line", top.includes("Nothing was needed"), read && manages && held === "none" && requests === "ready" && books === "ready");
        check("the failed requests", top.includes("We could not check whether a correction is waiting"), manages && requests === "failed" && costs !== "loading");
        check("the costs being read", top.includes("Checking what was paid in advance"), costs === "loading" || (read && manages && requests === "loading"));
        check("the failed costs", top.includes("We could not load the costs paid in advance."), costs === "failed");
        check("what is left", top.includes("is still to be counted"), read && !(manages && requests === "loading"));
        check("no cost at all", /Nothing paid in advance|has been counted\.|Nothing is left/.test(whole()), false);
        const listed = [...document.querySelectorAll("[data-line-name]")].some((one) => words(one) === "Showroom insurance");
        check("the row", listed, read);
        if (!listed) continue;
        const buttons = within(openRow("Showroom insurance")).queryAllByRole("button").map(words);
        for (const kind of ["under way", "unanswered"] as const) {
          check(`the button of one ${kind}`, buttons.some((one) => HELD[kind].button.test(one)), manages && held === kind);
        }
        const compared = words(openRow("Does it agree with the books?"));
        check("the comparison being read", compared.includes("Comparing with the books"), books === "loading");
        check("the failed comparison", compared.includes("We could not compare this page with the books."), books === "failed");
        check("nothing to compare, or the same", /nothing to compare|Yes, /.test(compared), books === "ready");
      }
      expect(wrong).toEqual([]);
    },
  );
});
