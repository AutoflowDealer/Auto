/** Correcting one cost: exactly what is sent, what stops it, and what survives a lost answer (SCRUM-1207). */
import { act, cleanup, waitFor, within } from "@testing-library/react";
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
import { askedFor, calmDay, CORRECT, cost, COSTS, does, MOST_TAX, NOW, people, REFUND_BANKS, sentTo, server, subscription } from "./__fixtures__/prepaidServer";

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
const reused = new ConvexError("Idempotency key reused with different request content. Use a new key for a different operation.");
const window = (name = "Showroom insurance") => openWindow(openRow(name), /^Money came back or the term changed/);
async function opened(...parts: string[]) {
  const view = await openPart("prepaid");
  const dialog = await window();
  for (const part of parts) press(dialog, part);
  return { ...view, dialog };
}
const BACK = "Money came back";
const USELESS = "It is no longer useful";
const TERM = "The term changed";
const send = (dialog: HTMLElement) => press(dialog, "Record the correction");
const alerts = (dialog: HTMLElement) => within(dialog).getAllByRole("alert").map(words);
const keys = () => sentTo(CORRECT).map(({ idempotencyKey }) => idempotencyKey);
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
    press(dialog, BACK);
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
    press(dialog, BACK);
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
    expect(await said(dialog)).toBe("An unexpected error occurred. Please try again later.");
    return view;
  }

  test("a lost answer keeps its key and what was typed", async () => {
    const { dialog, changed } = await losesOne();
    // It was recorded after all, so the cost has nothing left: sent again, the server answers from the same key.
    changed(() => { server.answers[COSTS] = [cost({ status: "FULLY_AMORTIZED", recognizedMinor: 700_000, totalMinor: 700_000 }), subscription()]; });
    send(dialog);
    await windowGone();
    const [first, second] = sentTo(CORRECT);
    expect(second).toEqual(first);
  });

  test("closing the window and opening another cost's keeps it too", async () => {
    const { dialog } = await losesOne();
    press(dialog, "Go back");
    press(await window("System subscription"), "Go back");
    const again = await window();
    expect(within(again).getByLabelText<HTMLInputElement>(/How much came back/).value).toBe("500");
    send(again);
    await windowGone();
    expect(new Set(keys()).size).toBe(1);
  });

  test("a key that was used says that the earlier correction was recorded", async () => {
    const { dialog } = await losesOne();
    type(dialog, /How much came back/, "400");
    server.command.mockRejectedValueOnce(reused);
    send(dialog);
    await waitFor(() => expect(alerts(dialog)[0]).toMatch(/^The first correction you sent was recorded\./));
    // What the person sends after reading that is a new correction, with a key of its own.
    send(dialog);
    await windowGone();
    const [first, second, third] = keys();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });
});
