/**
 * SCRUM-1207: a payment, a cheque and a new date are always about the debt they were opened from. Through the page's
 * real address, with the real windows. The rules are in docs/adr/2026-12-25-scrum1207-dues-page.md.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { runWithIdempotency } from "@/convex/utils/idempotency";
import { refuseSaleDebt } from "@/convex/utils/saleDebtContainment";
import { accountingDuesAr, accountingDuesEn } from "@/lib/i18n/domains/accountingDues";
import { commonAr, commonEn } from "@/lib/i18n/domains/common";
import { DEBTS, debtsOf, december, LOOKS_ONLY, NOW, OMAR, RECORDED, recorded, server, usualDay } from "./__fixtures__/duesServer";
import { debtIn, openPart, openRow, openWindow, press, windowGone, words } from "./__fixtures__/openDues";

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

const PAY = /^Record a payment/;
const fill = (window: HTMLElement, hint: RegExp, value: string) =>
  fireEvent.change(within(window).getByPlaceholderText(hint), { target: { value } });
const amountIn = (window: HTMLElement) => within(window).getByPlaceholderText<HTMLInputElement>(/^Amount/);
const sent = (name: string) => server.sent.filter((one) => one.name === `collections:${name}`).map(({ args }) => args);
/** Sends the window, and waits for the command to have been answered. */
async function send(window: HTMLElement, button: string) {
  const before = server.sent.length;
  press(window, button);
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  await waitFor(() => expect(screen.queryByRole("button", { name: /^Saving|^Submitting/ })).toBeNull());
}

/** The server's own refusals, thrown by its own code. */
function saleDebtRefusal(): unknown {
  try {
    return refuseSaleDebt("SALE_DEBT_RECEIPT_REFUSED");
  } catch (error) {
    return error;
  }
}
async function otherDetailsRefusal(): Promise<unknown> {
  const first = { status: "COMPLETED", fingerprint: "the payment sent first", result: "payment" };
  const db = { query: () => ({ withIndex: () => ({ unique: async () => first }) }) };
  const command = { orgId: "org-a", operation: "collections.recordPayment", economic: true, idempotencyKey: "kept", fingerprint: "another amount" };
  return runWithIdempotency({ db } as never, command as never, async () => "paid").then(
    () => { throw new Error("The server accepted it"); },
    (error: unknown) => error,
  );
}

const IN = { en: { ...commonEn, ...accountingDuesEn }, ar: { ...commonAr, ...accountingDuesAr } };
/** Opens a window for Omar's first debt in one language, writes 120 in its fields, and sends it. */
async function tryIn(locale: "en" | "ar", act: "payment" | "cheque", amount = "120") {
  const said = IN[locale];
  const window = await openWindow(debtIn(openRow("Omar Khalil"), "Instalment"), new RegExp(`^${said[`DuesDo_${act}`]}`));
  for (const field of window.querySelectorAll('input:not([type="date"])')) fireEvent.change(field, { target: { value: amount } });
  const before = server.sent.length;
  press(window, act === "payment" ? said.Record : said.Register);
  await waitFor(() => expect(server.sent).toHaveLength(before + 1));
  // On the page, not in the window: one that has closed keeps its last words.
  await waitFor(() => expect(screen.queryByRole("button", { name: said.Saving })).toBeNull());
  return window;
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

test("the payment is sent with the debt it was opened from, and what was typed is gone for the next", async () => {
  await openPart();
  const row = openRow("Omar Khalil");
  const first = await openWindow(debtIn(row, "Instalment"), PAY);
  expect(words(first)).toContain("Omar Khalil · Instalment");
  fill(first, /^Amount/, "120");
  fill(first, /^Reference/, "R-1");
  await send(first, "Record");
  await windowGone();
  expect(sent("recordPayment")).toMatchObject([{ orgId: "org-a", receivableId: "debt-late", amount: 120, reference: "R-1", paymentDate: december(24) }]);

  const second = await openWindow(debtIn(row, "Second debt"), PAY);
  expect(amountIn(second).value).toBe("");
  fill(second, /^Amount/, "850");
  fireEvent.change(second.querySelector('input[type="date"]')!, { target: { value: "2026-12-20" } });
  await send(second, "Record");
  expect(sent("recordPayment")[1]).toMatchObject({ receivableId: "debt-today", amount: 850, reference: undefined, paymentDate: december(20) });
});

test("a page left open past midnight records a payment and a cheque on the new day", async () => {
  await openPart();
  vi.setSystemTime(NOW + 24 * 60 * 60_000);
  await tryIn("en", "payment");
  await windowGone();
  await tryIn("en", "cheque");
  expect(sent("recordPayment")[0].paymentDate).toBe(december(25));
  expect(sent("registerCheque")[0].chequeDate).toBe(december(25));
});

test("a payment whose answer was lost is sent again as the same command, and the next debt gets another", async () => {
  server.command.mockRejectedValue(new TypeError("Failed to fetch"));
  await openPart();
  const row = openRow("Omar Khalil");
  const first = await openWindow(debtIn(row, "Instalment"), PAY);
  fill(first, /^Amount/, "120");
  await send(first, "Record");
  await send(first, "Record");
  press(first, "Cancel");
  await windowGone();
  const second = await openWindow(debtIn(row, "Second debt"), PAY);
  fill(second, /^Amount/, "120");
  await send(second, "Record");
  const [lost, again, other] = sent("recordPayment").map(({ idempotencyKey }) => idempotencyKey);
  expect(again).toBe(lost);
  expect(other).not.toBe(lost);
});

test("a cheque and a new date are sent for the debt they were opened from", async () => {
  await openPart();
  const row = openRow("Omar Khalil");
  const cheque = await openWindow(debtIn(row, "Instalment"), /^We got a cheque/);
  fill(cheque, /^Bank/, "First Example Bank");
  fill(cheque, /^Cheque/, "004512");
  fill(cheque, /^Amount/, "250");
  await send(cheque, "Register");
  await windowGone();
  expect(sent("registerCheque")).toMatchObject([{ receivableId: "debt-late", customerId: "customer-omar", bank: "First Example Bank", amount: 250 }]);

  const next = await openWindow(debtIn(row, "Second debt"), /^We got a cheque/);
  fill(next, /^Bank/, "Another");
  press(next, "Cancel");
  await windowGone();
  const back = await openWindow(debtIn(row, "Instalment"), /^We got a cheque/);
  expect(within(back).getByPlaceholderText<HTMLInputElement>(/^Bank/).value).toBe("");
  press(back, "Cancel");
  await windowGone();

  const date = await openWindow(debtIn(row, "Second debt"), /^Ask for a new date/);
  fill(date, /^Reason/, "Travelling");
  await send(date, "Submit");
  expect(sent("requestApproval")).toMatchObject([{ receivableId: "debt-today", requestType: "RESCHEDULE", reason: "Travelling" }]);
});

test("a cheque from the recorded debts keeps the car of its row, and names no sale", async () => {
  await openPart();
  const cheque = await openWindow(debtIn(openRow("All recorded debts"), "Omar Khalil"), /^We got a cheque/);
  fill(cheque, /^Bank/, "First Example Bank");
  fill(cheque, /^Cheque/, "004512");
  fill(cheque, /^Amount/, "250");
  await send(cheque, "Register");
  expect(sent("registerCheque")).toMatchObject([{ receivableId: "row-open", customerId: "customer-omar", vehicleId: "car-1", saleId: undefined }]);
});

test("a recorded debt of a sale is paid from its deal: no payment and no cheque, only a new date", async () => {
  server.answers[RECORDED] = { results: [recorded({ saleId: "sale-1" })], status: "Exhausted" };
  await openPart();
  const line = debtIn(openRow("All recorded debts"), "Omar Khalil");
  expect(within(line).getAllByRole("button").map((button) => words(button))).toEqual(["Ask for a new date"]);
  expect(words(line)).toContain("Paid from its deal");
  expect(within(line).getByRole("link", { name: "Open the customer's page" }).getAttribute("href")).toBe("/org-a/customers/customer-omar");
  const date = await openWindow(line, /^Ask for a new date/);
  fill(date, /^Reason/, "Travelling");
  await send(date, "Submit");
  expect(sent("requestApproval")).toMatchObject([{ receivableId: "row-open", requestType: "RESCHEDULE" }]);
});

test("a debt of a sale leads to no customer for who may not see one, and says nothing about paying once it is settled", async () => {
  server.permissions = LOOKS_ONLY.filter((permission) => permission !== "view:customers");
  server.answers[RECORDED] = {
    results: [recorded({ saleId: "sale-1" }), recorded({ _id: "row-paid", customerName: "Rania Haddad", saleId: "sale-2", status: "PAID", outstandingAmount: 0 })],
    status: "Exhausted",
  };
  await openPart();
  const line = await waitFor(() => debtIn(document.querySelector("main")!, "Omar Khalil"));
  expect(words(line)).toContain("Paid from its deal");
  expect(within(line).queryByRole("link")).toBeNull();
  expect(within(line).queryByRole("button")).toBeNull();
  expect(words(debtIn(document.querySelector("main")!, "Rania Haddad"))).not.toContain("Paid from its deal");
});

const OF_A_SALE = {
  en: "This debt belongs to a sale, so it is paid from its deal. Nothing was recorded.",
  ar: "هالدين تابع لبيعة، فبيندفع من صفقتها. ما تسجّل شي.",
};
test.each([["en", "payment"], ["en", "cheque"], ["ar", "payment"], ["ar", "cheque"]] as const)(
  "the server's refusal of a debt of a sale says where it is paid, and the window stays open (%s, %s)",
  async (locale, act) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    server.command.mockRejectedValue(saleDebtRefusal());
    await openPart();
    const window = await tryIn(locale, act);
    expect(toast.error.mock.calls).toEqual([[OF_A_SALE[locale]]]);
    expect(window.isConnected).toBe(true);
    expect(within(window).queryByRole("alert")).toBeNull();
  },
);

const SENT_BEFORE = {
  en: "A payment for this debt was sent before with other details, and it may already be recorded. Check the payments of this debt before you record another.",
  ar: "انبعتت قبل هيك دفعة على هالدين بتفاصيل ثانية، وممكن تكون تسجّلت. راجع دفعات هالدين قبل ما تسجّل دفعة ثانية.",
};
test.each(["en", "ar"] as const)("another amount after a lost answer goes under the same key, and its refusal says what to check (%s)", async (locale) => {
  vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
  server.command.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await openPart();
  const lost = await tryIn(locale, "payment");
  expect(within(lost).queryByRole("alert")).toBeNull();
  press(lost, IN[locale].Cancel);
  await windowGone();

  toast.error.mockClear();
  server.command.mockRejectedValueOnce(await otherDetailsRefusal());
  const again = await tryIn(locale, "payment", "130");
  expect(words(within(again).getByRole("alert"))).toBe(SENT_BEFORE[locale]);
  expect(toast.error).not.toHaveBeenCalled();
  const [first, second] = sent("recordPayment");
  expect([first.amount, second.amount]).toEqual([120, 130]);
  expect(second.idempotencyKey).toBe(first.idempotencyKey);
});

test("the payment window cannot be closed while the payment is being sent", async () => {
  let finish = () => {};
  server.command.mockReturnValueOnce(new Promise((done) => (finish = () => done("done"))));
  await openPart();
  const window = await openWindow(debtIn(openRow("Omar Khalil"), "Instalment"), PAY);
  fill(window, /^Amount/, "120");
  press(window, "Record");
  press(window, "Cancel");
  press(window, "Close");
  fireEvent.keyDown(window, { key: "Escape" });
  expect(window.isConnected).toBe(true);
  expect(amountIn(window).value).toBe("120");
  finish();
  await windowGone();
  expect(toast.success).toHaveBeenCalledTimes(1);
});

test("a save that ends late does not close the window opened since", async () => {
  let finish = () => {};
  server.command.mockReturnValueOnce(new Promise((done) => (finish = () => done("done"))));
  await openPart();
  const row = openRow("Omar Khalil");
  const first = await openWindow(debtIn(row, "Instalment"), /^We got a cheque/);
  fill(first, /^Bank/, "First Example Bank");
  fill(first, /^Cheque/, "004512");
  fill(first, /^Amount/, "250");
  press(first, "Register");
  press(first, "Cancel");
  await windowGone();
  const second = await openWindow(debtIn(row, "Second debt"), PAY);
  fill(second, /^Amount/, "7");
  finish();
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(amountIn(second).isConnected).toBe(true);
  expect(amountIn(second).value).toBe("7");
});

test("closing a window gives the keyboard back to the button that opened it, or to the title once that is gone", async () => {
  const { changed } = await openPart();
  const row = openRow("Omar Khalil");
  const button = within(debtIn(row, "Instalment")).getByRole("button", { name: PAY });
  button.focus();
  fireEvent.click(button);
  press(await screen.findByRole("dialog"), "Cancel");
  await windowGone();
  expect(document.activeElement).toBe(button);

  fireEvent.click(button);
  const window = await screen.findByRole("dialog");
  changed(() => (server.answers[DEBTS] = () => debtsOf(OMAR.slice(1))));
  expect(button.isConnected).toBe(false);
  press(window, "Cancel");
  await windowGone();
  expect(document.activeElement?.id).toBe("page-title");
});

test("a new debt can be recorded from the top of the page", async () => {
  await openPart();
  expect(words(await openWindow(document.querySelector("header")!, "Record a new debt"))).toContain("New Receivable");
});

test.each(["PAID", "CANCELLED", "REFUNDED"])("a settled debt (%s) offers no payment, cheque or new date", async (status) => {
  server.answers[RECORDED] = { results: [recorded({ status, outstandingAmount: status === "PAID" ? 0 : 250 })], status: "Exhausted" };
  await openPart();
  expect(within(debtIn(openRow("All recorded debts"), "Omar Khalil")).queryAllByRole("button")).toEqual([]);
});
