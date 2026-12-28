/**
 * SCRUM-1207: what the dues page does while the server's answers change under it: a person's row that moves while a
 * window is open, a payment whose answer was lost, and an answer that is being replaced.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  DEBTS, debtsOf, december, NOW, OMAR, person, server, TOTALS, totals, usualDay,
} from "./__fixtures__/duesServer";
import { debtIn, headline, names, now, openPart, openRow, openWindow, press, rowOf, windowGone, words } from "./__fixtures__/openDues";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("convex/react", async () => (await import("./__fixtures__/duesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/dues",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

const SETTLED = "This debt was settled while the window was open, so nothing was sent.";
const GONE = "This debt changed while the window was open, so nothing was sent. Close it and look at the debt again.";
const fill = (window: HTMLElement, hint: RegExp, value: string) =>
  fireEvent.change(within(window).getByPlaceholderText(hint), { target: { value } });
const errors = () => toast.error.mock.calls.map(([said]) => said.replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " "));
const argsOf = (name: string) => server.sent.filter((one) => one.name === `collections:${name}`).map(({ args }) => args);
/** Presses, and waits for the command to have been answered. */
async function send(window: HTMLElement, button: string) {
  const before = server.sent.length;
  press(window, button);
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Saving|^Submitting/ })).toBeNull());
}

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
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

describe("a person's row leaves its place while a window is open for one of their debts", () => {
  const [late, next] = OMAR;
  const others = [person("Rania Haddad", 600, 600), person("Aida Nassar", 9_800)];
  /** Paid by somebody else: nothing of Omar's is late now, so his row stands in the other group. */
  const toTheOtherGroup = () => (server.answers[TOTALS] = totals({ late: 600, top: [...others, person("Omar Khalil", 850)] }));
  /** The page names only some of those who owe, and he is not among them any more. */
  const offThePage = () => (server.answers[TOTALS] = totals({ top: others, customers: 63 }));
  const ACTS = [
    ["payment", /^Record a payment/, "Record"],
    ["cheque", /^We got a cheque/, "Register"],
    ["date", /^Ask for a new date/, "Submit"],
  ] as const;
  const fillAll = (window: HTMLElement) => {
    for (const field of window.querySelectorAll('input:not([type="date"]), textarea')) fireEvent.change(field, { target: { value: "120" } });
  };

  beforeEach(() => {
    server.answers[DEBTS] = () => debtsOf([late, next]);
  });

  test.each(ACTS.flatMap(([act, name, button]) => [
    [act, "to the other group", toTheOtherGroup, name, button] as const,
    [act, "off the page", offThePage, name, button] as const,
  ]))("the window of a paid debt sends nothing (%s, %s)", async (_act, _where, move, name, button) => {
    const { changed } = await openPart();
    const window = await openWindow(debtIn(openRow("Omar Khalil"), "Instalment"), name);
    fillAll(window);
    changed(() => {
      move();
      server.answers[DEBTS] = () => debtsOf([next]);
    });
    press(window, button);
    expect(server.sent).toEqual([]);
    expect(errors()).toEqual([SETTLED]);
  });

  test("a debt paid in part meanwhile is said with what is left, then sent", async () => {
    const { changed } = await openPart();
    const window = await openWindow(debtIn(openRow("Omar Khalil"), "Instalment"), /^Record a payment/);
    fillAll(window);
    changed(() => {
      offThePage();
      server.answers[DEBTS] = () => debtsOf([{ ...late, outstandingAmount: 130.5 }, next]);
    });
    press(window, "Record");
    expect(server.sent).toEqual([]);
    expect(errors()).toEqual(["What is left on this debt is now 130.500 JOD. Nothing was sent yet. If it is still right, press again."]);
    await send(window, "Record");
    expect(argsOf("recordPayment")).toMatchObject([{ receivableId: "debt-late", amount: 120 }]);
  });

  test("a debt that did not change is sent", async () => {
    const { changed } = await openPart();
    const window = await openWindow(debtIn(openRow("Omar Khalil"), "Second debt"), /^Record a payment/);
    fillAll(window);
    changed(() => {
      toTheOtherGroup();
      server.answers[DEBTS] = () => debtsOf([next]);
    });
    await send(window, "Record");
    expect(errors()).toEqual([]);
    expect(argsOf("recordPayment")).toMatchObject([{ receivableId: "debt-today" }]);
  });

  test("the debts of a customer who was removed meanwhile are not called settled", async () => {
    const { changed } = await openPart();
    const window = await openWindow(debtIn(openRow("Omar Khalil"), "Instalment"), /^Record a payment/);
    fillAll(window);
    changed(() => (server.answers[DEBTS] = () => new ConvexError("Customer not found in this organization.")));
    press(window, "Record");
    expect(server.sent).toEqual([]);
    expect(errors()).toEqual([GONE]);
  });
});

describe("a payment whose answer was lost", () => {
  const AGAIN = "Send the same payment again";
  const UNHEARD = "We did not hear back about this payment, so it may already be recorded. Send the same one again: it is never recorded twice.";
  const EARLIER = "An earlier payment for this debt was sent, and it may already be recorded. Check the payments of this debt before you record another.";
  const lose = () => server.command.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  const open = (title = "Instalment") => openWindow(debtIn(openRow("Omar Khalil"), title), /^Record a payment/);
  async function lost() {
    lose();
    const window = await open();
    fill(window, /^Amount/, "250");
    fill(window, /^Reference/, "R-7");
    fill(window, /^Notes/, "Paid at the desk");
    await send(window, "Record");
    return window;
  }

  test("is sent again as it was, whatever is left on the debt now", async () => {
    const { changed } = await openPart();
    const window = await lost();
    // It had been recorded: nothing is left on the debt.
    changed(() => (server.answers[DEBTS] = () => debtsOf(OMAR.slice(1, 2))));
    await send(window, AGAIN);
    const [first, second] = argsOf("recordPayment");
    expect(first).toMatchObject({ receivableId: "debt-late", amount: 250, reference: "R-7", notes: "Paid at the desk", paymentDate: december(24) });
    expect(second).toEqual(first);
    expect(toast.error).not.toHaveBeenCalled();
    await windowGone();
    expect(toast.success).toHaveBeenCalledTimes(1);
  });

  test("stands apart from a new payment: nothing in it can be changed, and no other can be sent for the debt", async () => {
    await openPart();
    const window = await lost();
    expect(words(within(window).getByRole("alert"))).toBe(UNHEARD);
    expect(within(window).queryByRole("button", { name: "Record" })).toBeNull();
    const fields = [...window.querySelectorAll<HTMLInputElement>("input, textarea, [role=combobox]")];
    expect(fields).toHaveLength(5);
    expect(fields.every((field) => field.disabled)).toBe(true);
  });

  /** Sends 120 and leaves it without an answer. `lost` is the moment the connection drops. */
  async function onItsWay() {
    let drop = () => {};
    server.command.mockImplementationOnce(() => new Promise((_, reject) => {
      drop = () => reject(new TypeError("Failed to fetch"));
    }));
    await openPart();
    const window = await open();
    fill(window, /^Amount/, "120");
    press(window, "Record");
    await waitFor(() => expect(server.sent).toHaveLength(1));
    return { window, lost: () => (drop(), within(window).findByRole("alert")) };
  }

  test("cannot be changed while it is on its way", async () => {
    const { window, lost } = await onItsWay();
    const fields = [...window.querySelectorAll<HTMLInputElement>("input, textarea, [role=combobox]")];
    expect(fields).toHaveLength(5);
    expect(fields.map((field) => field.disabled)).toEqual([true, true, true, true, true]);
    await lost();
  });

  test("is sent again as the first request, whatever reached its fields while that was on its way", async () => {
    const { window, lost } = await onItsWay();
    fill(window, /^Amount/, "130");
    fill(window, /^Reference/, "R-8");
    await lost();
    expect(within(window).getByPlaceholderText<HTMLInputElement>(/^Amount/).value).toBe("120");
    await send(window, AGAIN);
    const [first, second] = argsOf("recordPayment");
    expect(first).toMatchObject({ amount: 120 });
    expect(second).toEqual(first);
  });

  test("still waits for its answer when the server is busy with the first one", async () => {
    await openPart();
    const window = await lost();
    server.command.mockRejectedValueOnce(new ConvexError("This command is already being processed. Please retry shortly."));
    await send(window, AGAIN);
    expect(errors()).toEqual(["The first try is still being recorded. Wait a moment, then try again."]);
    expect(words(within(window).getByRole("alert"))).toBe(UNHEARD);
    await send(window, AGAIN);
    const [first, second, third] = argsOf("recordPayment");
    expect([second, third]).toEqual([first, first]);
    await windowGone();
  });

  test("is still the same payment after its window was closed, another debt was paid, and a day passed", async () => {
    await openPart();
    press(await lost(), "Cancel");
    await windowGone();
    const other = await open("Second debt");
    expect(within(other).queryByRole("alert")).toBeNull();
    fill(other, /^Amount/, "7");
    await send(other, "Record");
    await windowGone();

    vi.setSystemTime(NOW + 24 * 60 * 60_000);
    const back = await open();
    expect(words(within(back).getByRole("alert"))).toBe(UNHEARD);
    expect(within(back).getByPlaceholderText<HTMLInputElement>(/^Amount/).value).toBe("250");
    expect(back.querySelector<HTMLInputElement>('input[type="date"]')!.value).toBe("2026-12-24");
    await send(back, AGAIN);
    const [first, between, again] = argsOf("recordPayment");
    expect(again).toEqual(first);
    expect(between.idempotencyKey).not.toBe(first.idempotencyKey);
    await windowGone();

    // It was recorded, so the next one is a new payment.
    const next = await open();
    fill(next, /^Amount/, "3");
    await send(next, "Record");
    expect(argsOf("recordPayment")[3].idempotencyKey).not.toBe(first.idempotencyKey);
  });

  test.each([
    // The server decides this one before it looks for the earlier payment.
    ["A collection cannot precede this receivable's posted opening date. Nothing has changed.", EARLIER],
    // And these two only after it found none.
    ["Payment amount cannot exceed the outstanding receivable amount.", null],
    ["This receivable can no longer accept payments.", null],
  ])("and then was refused can be written again, under the same identity (%s)", async (refusal, alert) => {
    await openPart();
    const window = await lost();
    server.command.mockRejectedValueOnce(new ConvexError(refusal));
    await send(window, AGAIN);
    expect(errors()).toHaveLength(1);
    const said = within(window).queryByRole("alert");
    expect(said && words(said)).toBe(alert);
    fill(window, /^Amount/, "40");
    await send(window, "Record");
    const [first, , third] = argsOf("recordPayment");
    expect(third).toMatchObject({ amount: 40, idempotencyKey: first.idempotencyKey });
  });

  test("a payment the server refused was not lost, and may be corrected", async () => {
    server.command.mockRejectedValueOnce(new ConvexError("Payment amount cannot exceed the outstanding receivable amount."));
    await openPart();
    const window = await open();
    fill(window, /^Amount/, "900");
    await send(window, "Record");
    expect(within(window).queryByRole("alert")).toBeNull();
    fill(window, /^Amount/, "250");
    await send(window, "Record");
    expect(argsOf("recordPayment")[1]).toMatchObject({ amount: 250 });
  });
});

describe("while a newer answer is on its way", () => {
  /** Every read answers, or none does yet. */
  let answered = true;
  const whileAsking = (key: string, value: () => unknown) => (server.answers[key] = () => (answered ? value() : undefined));
  beforeEach(() => {
    answered = true;
    // Someone who may not read the dealership's time zone asks again every quarter of an hour.
    server.permissions = server.permissions.filter((permission) => permission !== "view:settings");
  });

  test("the kept one is not said to be that nobody is late", async () => {
    const claims = /Nobody is late|Not late/;
    whileAsking(TOTALS, () => totals({ late: 0, top: [person("Aida Nassar", 9_800), person("Hani Saleh", 6_100)] }));
    const { changed } = await openPart();
    expect(words(document.querySelector("main"))).toMatch(claims);
    changed(() => (answered = false));
    expect(headline()).toBe("Customers owe us 15,900 JOD.");
    expect(words(now())).toContain("Reading it again now");
    expect(names()).toEqual(["Aida Nassar", "Hani Saleh"]);
    expect(words(document.querySelector("main"))).not.toMatch(claims);
    changed(() => (answered = true));
    expect(words(now())).toContain("Nobody is late");
    expect(words(now())).not.toContain("Reading it again now");
  });

  test.each([
    ["read in full", true, "1 customer is late"],
    ["read in part", false, "1 or more customers are late"],
  ])("a late amount that is kept says that it is being read again (%s)", async (_read, complete, chip) => {
    whileAsking(TOTALS, () => totals({ late: 1_250, complete, top: [person("Omar Khalil", 3_100, 1_250), person("Aida Nassar", 9_800)] }));
    const { changed } = await openPart();
    expect(words(now())).toContain(chip);
    expect(words(now())).not.toContain("Reading it again now");
    changed(() => (answered = false));
    // The figure stays, with the same words over it as when nothing is late.
    expect(headline()).toContain("1,250 JOD");
    expect(words(now())).toContain("Reading it again now");
    expect(words(now())).not.toContain(chip);
    changed(() => (answered = true));
    expect(words(now())).toContain(chip);
    expect(words(now())).not.toContain("Reading it again now");
  });

  test("nor that nobody owes anything", async () => {
    whileAsking(TOTALS, () => totals({ amount: 0, late: 0, count: 0, customers: 0, top: [] }));
    const { changed } = await openPart();
    changed(() => (answered = false));
    expect(words(document.querySelector("main"))).toContain("Adding up what customers owe us");
    expect(words(document.querySelector("main"))).not.toContain("No customer owes us anything.");
    changed(() => (answered = true));
    expect(headline()).toBe("No customer owes us anything.");
  });

  test("nor that a person has nothing open", async () => {
    whileAsking(DEBTS, () => debtsOf([]));
    const { changed } = await openPart();
    const row = openRow("Omar Khalil");
    expect(words(row)).toContain("Nothing is open");
    changed(() => (answered = false));
    expect(words(row)).toContain("Reading the debts");
    expect(words(row)).not.toContain("Nothing is open");
    expect(rowOf("Omar Khalil")).toBe(row);
  });
});

test("a search that is under way can be cleared when only one other person is left", async () => {
  server.answers[TOTALS] = totals({ customers: 2, top: [person("Omar Khalil", 3_100, 1_250), person("Aida Nassar", 9_800)] });
  const { changed } = await openPart();
  const field = screen.getByRole("searchbox");
  fireEvent.change(field, { target: { value: "omar" } });
  changed(() => (server.answers[TOTALS] = totals({ customers: 1, late: 0, top: [person("Aida Nassar", 9_800)] })));
  expect(names()).toEqual([]);
  expect(screen.getByRole("searchbox")).toBe(field);
  press(document.querySelector("main")!, "Clear search");
  expect(names()).toEqual(["Aida Nassar"]);
  // It keeps the keyboard, so it stays where it is.
  expect(document.activeElement).toBe(field);
});
