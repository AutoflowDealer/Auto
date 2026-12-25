/**
 * SCRUM-1207: a payment, a cheque and a new date are always about the debt they were opened from. Through the page's
 * real address, with the real windows. The rules are in docs/adr/2026-12-25-scrum1207-dues-page.md.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { DEBTS, debtsOf, NOW, OMAR, RECORDED, recorded, server, usualDay } from "./__fixtures__/duesServer";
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
  expect(sent("recordPayment")).toMatchObject([{ orgId: "org-a", receivableId: "debt-late", amount: 120, reference: "R-1" }]);

  const second = await openWindow(debtIn(row, "Second debt"), PAY);
  expect(amountIn(second).value).toBe("");
  fill(second, /^Amount/, "850");
  await send(second, "Record");
  expect(sent("recordPayment")[1]).toMatchObject({ receivableId: "debt-today", amount: 850, reference: undefined });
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

test("a cheque from the recorded debts keeps the car and the sale of its row", async () => {
  await openPart();
  const cheque = await openWindow(debtIn(openRow("All recorded debts"), "Omar Khalil"), /^We got a cheque/);
  fill(cheque, /^Bank/, "First Example Bank");
  fill(cheque, /^Cheque/, "004512");
  fill(cheque, /^Amount/, "250");
  await send(cheque, "Register");
  expect(sent("registerCheque")).toMatchObject([{ receivableId: "row-open", customerId: "customer-omar", vehicleId: "car-1", saleId: "sale-1" }]);
});

test("a refusal is shown in the server's words, and the window stays open", async () => {
  const refusal = "This installment belongs to a sale. Record the payment from the deal page.";
  server.command.mockRejectedValue(new ConvexError(refusal));
  await openPart();
  const window = await openWindow(debtIn(openRow("Omar Khalil"), "Instalment"), PAY);
  fill(window, /^Amount/, "120");
  await send(window, "Record");
  expect(toast.error).toHaveBeenCalledWith(refusal);
  expect(amountIn(window).value).toBe("120");
});

test("a save that ends late does not close the window opened since", async () => {
  let finish = () => {};
  server.command.mockReturnValueOnce(new Promise((done) => (finish = () => done("done"))));
  await openPart();
  const row = openRow("Omar Khalil");
  const first = await openWindow(debtIn(row, "Instalment"), PAY);
  fill(first, /^Amount/, "120");
  press(first, "Record");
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
