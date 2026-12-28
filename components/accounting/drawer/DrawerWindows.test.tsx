/** Every action of the cash box count: what it sends, what it refuses, and what survives a lost answer (SCRUM-1207). */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("convex/react", async () => (await import("../cash/__fixtures__/cashServer")).convexReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/drawer",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import {
  APPROVER, askedFor, BOXES, countedBox, DEPOSIT_BANKS, LOOKS_ONLY, MAIN, NOW, sentTo, server, session, usualDay,
} from "../cash/__fixtures__/cashServer";
import { openPart, openWindow, page, press, said, type, windowGone, words } from "../cash/__fixtures__/openCash";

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
const lost = new Error("[CONVEX M(cashDrawer:recordMovement)] [Request ID: 1] Server Error");
const windowFor = (name: string) => openWindow(page(), name);
const MOVED = "This box changed while the window was open.";
const boxes = (...all: unknown[]) => { server.answers[BOXES] = all; };
const RECORD = "cashDrawer:recordMovement";
const CLOSE = "cashDrawer:close";
const APPROVE = "cashDrawer:approveVariance";

describe("opening the box", () => {
  test("sends the counted cash in minor units, and an empty box is zero that someone typed", async () => {
    await openPart("drawer");
    let dialog = await windowFor("Open the box");
    press(dialog, "Open it");
    expect(await said(dialog)).toContain("Write the amount");
    type(dialog, "The cash in it now", "8,266.5241");
    press(dialog, "Open it");
    expect(await said(dialog)).toContain("Write the amount");
    expect(server.sent).toEqual([]);
    type(dialog, "The cash in it now", "0");
    expect(words(dialog)).toContain("The box opens with 0 JOD.");
    press(dialog, "Open it");
    await windowGone();
    dialog = await windowFor("Open the box");
    type(dialog, "The cash in it now", "8266.524");
    press(dialog, "Open it");
    await windowGone();
    expect(server.sent).toEqual([
      { name: "cashDrawer:open", args: { orgId: "org-a", openingFloatMinor: 0, expectedCurrency: "JOD" } },
      { name: "cashDrawer:open", args: { orgId: "org-a", openingFloatMinor: 8_266_524, expectedCurrency: "JOD" } },
    ]);
  });

  test.each([
    ["en", "Open the box", "The cash in it now", "Open it",
      "This amount was written in JOD, but the cash drawer would open in USD. Nothing was saved."],
    ["ar", "افتح الصندوق", "الكاش اللي فيه هلأ", "افتحه",
      "كُتب هذا المبلغ بعملة JOD، لكن الصندوق سيُفتح بعملة USD. لم يُحفظ أي شيء."],
  ])("an amount the server refuses, because the currency changed on the way, stays in the window with the reason (%s)", async (
    locale, start, amount, open, reason,
  ) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    server.command.mockRejectedValueOnce(new ConvexError({
      code: "CASH_DRAWER_CURRENCY_NOT_AS_ENTERED", message: "raw", enteredCurrency: "JOD", currentCurrency: "USD",
    }));
    await openPart("drawer");
    const dialog = await windowFor(start);
    type(dialog, amount, "12.34");
    press(dialog, open);
    await waitFor(() => expect(words(dialog)).toContain(reason));
    expect(within(dialog).getByLabelText<HTMLInputElement>(amount).value).toBe("12.34");
    expect(sentTo("cashDrawer:open")).toHaveLength(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  test("a box someone else opened meanwhile is sent nothing", async () => {
    const view = await openPart("drawer");
    const dialog = await windowFor("Open the box");
    type(dialog, "The cash in it now", "5");
    view.changed(() => boxes(session()));
    press(dialog, "Open it");
    expect(await said(dialog)).toContain(MOVED);
    expect(server.sent).toEqual([]);
  });
});

describe("counting", () => {
  test("starts after a question that says it cannot be undone", async () => {
    boxes(session());
    await openPart("drawer");
    const dialog = await windowFor("Start counting");
    expect(words(dialog)).toContain("This cannot be undone.");
    expect(server.sent).toEqual([]);
    press(dialog, "Start counting");
    await windowGone();
    expect(server.sent).toEqual([{ name: "cashDrawer:beginCount", args: { orgId: "org-a", sessionId: "box-1" } }]);
  });

  test("says what was written before it is sent, and never what the box should hold", async () => {
    boxes(session({ status: "COUNTING" }));
    await openPart("drawer");
    const dialog = await windowFor("I counted it, record it");
    type(dialog, "What you counted", "809");
    expect(words(dialog)).toContain("You counted 809 JOD.");
    expect(words(dialog)).not.toMatch(/expected|short|over by/i);
    press(dialog, "Record the count");
    await windowGone();
    expect(sentTo(CLOSE)).toEqual([{ orgId: "org-a", sessionId: "box-1", closingCountMinor: 809_000 }]);
  });

  test("a drawer counted by someone else meanwhile is sent nothing", async () => {
    boxes(session({ status: "COUNTING" }));
    const view = await openPart("drawer");
    const dialog = await windowFor("I counted it, record it");
    type(dialog, "What you counted", "809");
    view.changed(() => boxes(countedBox()));
    press(dialog, "Record the count");
    expect(await said(dialog)).toContain(MOVED);
    expect(server.sent).toEqual([]);
  });

  test("what was counted stays in the window through a lost answer and closing it", async () => {
    server.command.mockRejectedValueOnce(lost);
    boxes(session({ status: "COUNTING" }));
    await openPart("drawer");
    const dialog = await windowFor("I counted it, record it");
    type(dialog, "What you counted", "809");
    press(dialog, "Record the count");
    await said(dialog);
    press(dialog, "Go back");
    const again = await windowFor("I counted it, record it");
    expect(within(again).getByLabelText<HTMLInputElement>("What you counted").value).toBe("809");
  });
});

describe("adding or taking cash", () => {
  beforeEach(() => boxes(session()));
  async function fill(what: string, amount: string) {
    const dialog = await windowFor("Add or take cash");
    within(dialog).getByRole("radio", { name: what }).click();
    type(dialog, "Amount", amount);
    return dialog;
  }

  test.each([
    ["Cash from a sale", "SALE", "is added to"],
    ["Cash handed in", "HANDOVER", "is added to"],
    ["Cash paid out", "PAYOUT", "is taken off"],
  ])("%s says which way it goes, and is sent as %s", async (what, sent, way) => {
    await openPart("drawer");
    const dialog = await fill(what, "29.5");
    type(dialog, /What for/, " Coffee ");
    expect(words(dialog)).toContain(`29.500 JOD ${way} what the box should hold.`);
    press(dialog, "Record it");
    await windowGone();
    expect(sentTo(RECORD)).toEqual([
      { orgId: "org-a", sessionId: "box-1", type: sent, amountMinor: 29_500, notes: "Coffee", idempotencyKey: expect.any(String) },
    ]);
  });

  test("nothing is chosen for anyone, and zero is not a movement", async () => {
    await openPart("drawer");
    const dialog = await windowFor("Add or take cash");
    type(dialog, "Amount", "0");
    press(dialog, "Record it");
    await waitFor(() => expect(within(dialog).getAllByRole("alert").map(words)).toEqual(["Choose what happened.", "Write an amount above zero."]));
    expect(server.sent).toEqual([]);
  });

  test("a movement sent again keeps its key", async () => {
    server.command.mockRejectedValueOnce(lost);
    await openPart("drawer");
    const dialog = await fill("Cash handed in", "300");
    press(dialog, "Record it");
    await said(dialog);
    press(dialog, "Go back");
    const again = await windowFor("Add or take cash");
    press(again, "Record it");
    await windowGone();
    const next = await fill("Cash handed in", "300");
    press(next, "Record it");
    await windowGone();
    const [first, second, third] = sentTo(RECORD).map(({ idempotencyKey }) => idempotencyKey);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  test("a box whose count started meanwhile is sent nothing", async () => {
    const view = await openPart("drawer");
    const dialog = await fill("Cash paid out", "5");
    view.changed(() => boxes(session({ status: "COUNTING" })));
    press(dialog, "Record it");
    expect(await said(dialog)).toContain(MOVED);
    expect(server.sent).toEqual([]);
  });
});

describe("approving", () => {
  beforeEach(() => {
    server.permissions = APPROVER;
    boxes(countedBox());
  });
  const open = () => windowFor("Approve the difference");

  test("says where the counted cash goes, and sends the chosen bank", async () => {
    await openPart("drawer");
    const dialog = await open();
    expect(words(dialog)).toMatch(/Approve the shortage of 10 JOD\?.*819 JOD.*809 JOD.*moves the counted 809 JOD from the box to the bank/);
    press(dialog, "Approve");
    expect(await said(dialog)).toBe("Choose the bank.");
    type(dialog, "Which bank will the cash go into?", MAIN);
    press(dialog, "Approve");
    await windowGone();
    expect(sentTo(APPROVE)).toEqual([{ orgId: "org-a", sessionId: "box-1", bankAccountId: MAIN }]);
    expect(askedFor(DEPOSIT_BANKS)[0]).toEqual({ orgId: "org-a", sessionId: "box-1" });
  });

  test("an empty box asks for no bank and sends none", async () => {
    boxes(countedBox({ closingCountMinor: 0, varianceMinor: -819_000 }));
    await openPart("drawer");
    const dialog = await open();
    expect(words(dialog)).toContain("nothing goes to the bank");
    press(dialog, "Approve");
    await windowGone();
    expect(sentTo(APPROVE)).toEqual([{ orgId: "org-a", sessionId: "box-1" }]);
    expect(askedFor(DEPOSIT_BANKS)).toEqual([]);
  });

  test("a bank that is offered no more cannot be sent", async () => {
    const view = await openPart("drawer");
    const dialog = await open();
    type(dialog, "Which bank will the cash go into?", MAIN);
    view.changed(() => { server.answers[DEPOSIT_BANKS] = { banks: [{ _id: "other", name: "Other", currency: "JOD" }], truncated: false }; });
    press(dialog, "Approve");
    expect(await said(dialog)).toBe("Choose the bank.");
    expect(server.sent).toEqual([]);
  });

  test("no bank, too many, still reading and a failure are four different answers, and none sends", async () => {
    server.answers[DEPOSIT_BANKS] = undefined;
    const view = await openPart("drawer");
    const dialog = await open();
    const says = () => words(dialog);
    expect(says()).toContain("Reading the banks");
    view.changed(() => { server.answers[DEPOSIT_BANKS] = { banks: [], truncated: false }; });
    const none = says();
    view.changed(() => { server.answers[DEPOSIT_BANKS] = { banks: [], truncated: true }; });
    const many = says();
    view.changed(() => { server.answers[DEPOSIT_BANKS] = new Error("down"); });
    expect(says()).toContain("We could not read the banks.");
    expect(within(dialog).getByRole("button", { name: "Try again" })).toBeTruthy();
    expect(none).not.toBe(many);
    expect(none).not.toContain("Reading the banks");
    press(dialog, "Approve");
    expect(server.sent).toEqual([]);
  });

  test("the server's own refusal is said, and the window stays", async () => {
    const reason = "The person who counted this drawer cannot also approve its variance.";
    server.command.mockRejectedValueOnce(new ConvexError({ code: "FORBIDDEN", message: reason }));
    await openPart("drawer");
    const dialog = await open();
    type(dialog, "Which bank will the cash go into?", MAIN);
    press(dialog, "Approve");
    expect(await said(dialog)).toContain(reason);
    expect(screen.getByRole("dialog")).toBe(dialog);
  });

  test("a permission taken back closes the window", async () => {
    const view = await openPart("drawer");
    await open();
    view.changed(() => { server.permissions = LOOKS_ONLY; });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
