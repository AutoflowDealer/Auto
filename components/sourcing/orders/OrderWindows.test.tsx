/**
 * SCRUM-1207: what the special orders page sends. An arrival, a payment to a supplier and money a supplier gives
 * back each send what they always sent, once, and nothing when the line has moved or the reader may not.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";

import { dictionaries } from "@/lib/i18n/dictionaries";
import {
  ACCOUNTS, COSTS, COST_BANKS, NOW, PAY_BANKS, account, accounts, buttons, cost, costs, dialog, mayNot, open, openLine, openPart, order,
  orders, pick, press, read, server, settle, words, write,
} from "./ordersTestFixture";
import { KNOWN_REFUSALS, refusalText } from "./orderRefusals";

const ARRIVED = "vehicles:markSourcedVehicleArrived";
const PAID = "sourcingPayables:markPaid";
const RECEIVED = "supplierCostRecoveries:recordReceipt";
const refuse = (error: unknown) => { server.answer = () => Promise.reject(error); };
const said = () => read(screen.getByRole("dialog"));
const isClosed = () => screen.queryByRole("dialog") === null;
const go = async (name: string) => {
  press(dialog(), name);
  await settle();
};

describe("the car arrived", () => {
  test("the arrival sends the organisation and the car, and nothing else", async () => {
    orders(order());
    open();
    press(await openLine("Kia Sorento"), "Record the arrival");
    expect(said()).toContain("Car2021 Kia SorentoSupplierTariq MotorsCustomerBasel Haddad");
    expect(said()).toContain(words.OrdArriveNoteHeld);
    expect(server.sent).toEqual([]);
    await go("Record the arrival");
    expect(server.sent).toEqual([[ARRIVED, { orgId: "org-a", vehicleId: "v1" }]]);
    expect(isClosed()).toBe(true);
    expect(server.told).toEqual([words.OrdArriveDone]);
  });

  test.each([
    ["arrived", () => orders(order({ hasArrived: true })), "OrdNo_arrived"],
    ["left the list", () => orders(), "OrdNo_gone"],
    ["can no longer be changed by this reader", () => mayNot("edit:vehicles"), "OrdNo_access"],
  ] as const)("a car that %s while its window was open is sent nothing", async (_why, moves, why) => {
    orders(order());
    const view = open();
    press(screen, "Arrived? Record it");
    moves();
    view.look();
    expect(said()).toContain(words[why]);
    expect(dialog().queryByRole("button", { name: "Record the arrival" })).toBeNull();
    expect(server.sent).toEqual([]);
  });

  test("a refusal stays in the window", async () => {
    orders(order());
    open();
    press(screen, "Arrived? Record it");
    refuse(new Error("Server Error"));
    await go("Record the arrival");
    expect(dialog().getByRole("alert")).toBeTruthy();
    expect(server.told).toEqual([]);
  });
});

describe("paying a supplier", () => {
  const openPay = () => press(screen, "Pay Zaid Cars");

  test("a payment sends exactly what it sent before", async () => {
    accounts(account({ vatReclassAllowed: true }));
    open();
    openPay();
    expect(said()).toContain("9,250.500 JOD");
    write(words.VatAmount, "12.5");
    write(words.PaymentNotes, "  receipt 77 ");
    pick(words.PaymentMethodLabel, words.PaymentMethod_BANK_TRANSFER);
    expect(server.asked).toContainEqual([PAY_BANKS, { orgId: "org-a", payableId: "p1" }]);
    expect(dialog().getByRole<HTMLButtonElement>("button", { name: words.ConfirmPayment }).disabled).toBe(true);
    pick("Bank account paid from", "Operating · JOD");
    await go(words.ConfirmPayment);
    expect(server.sent).toEqual([
      [PAID, {
        orgId: "org-a", payableId: "p1", expectedSettlementAmountMinor: 9250500, paymentNotes: "receipt 77", paymentMethod: "BANK_TRANSFER",
        bankAccountId: "b1", taxAmount: 12.5, idempotencyKey: expect.stringMatching(/^mark-paid:[0-9a-f-]{36}$/),
      }],
    ]);
    expect(isClosed()).toBe(true);
    expect(server.told).toEqual([words.OrdPayDone]);
  });

  test("cash leaves the bank and the notes out, and the tax is left to the server or sent as zero", async () => {
    accounts(account({ vatReclassAllowed: true }));
    const view = open();
    openPay();
    await go(words.ConfirmPayment);
    accounts(account({ vatReclassAllowed: false }));
    view.look();
    openPay();
    await go(words.ConfirmPayment);
    expect(server.sent.map(([, args]) => [args.taxAmount, args.bankAccountId, args.paymentNotes, args.paymentMethod])).toEqual([
      [undefined, undefined, undefined, "CASH"],
      [0, undefined, undefined, "CASH"],
    ]);
  });

  test("a payment tried again after an error keeps its key", async () => {
    accounts(account(), account({ _id: "p2", sourcedFromName: "Omar Autos", vehicleDesc: "2016 Kia Cerato", createdAt: NOW }));
    open();
    refuse(new Error("Server Error"));
    openPay();
    await go(words.ConfirmPayment);
    expect(dialog().getByRole("alert")).toBeTruthy();
    await go(words.ConfirmPayment);
    // Closed, another line paid, and opened again: still the same payment, and the other one is not.
    await go(words.Cancel);
    press(await openLine("Kia Cerato"), "Pay the supplier");
    await go(words.ConfirmPayment);
    await go(words.Cancel);
    server.answer = () => Promise.resolve(null);
    openPay();
    await go(words.ConfirmPayment);
    openPay();
    await go(words.ConfirmPayment);
    const [first, again, other, reopened, next] = server.sent.map(([, args]) => args.idempotencyKey);
    expect([again, reopened]).toEqual([first, first]);
    expect(other).not.toBe(first);
    // Taken by the server: what comes next on that line is a new payment.
    expect(next).not.toBe(first);
  });

  test.each([
    ["paid", () => accounts(account({ status: "PAID", paidAt: NOW })), "OrdNo_paid"],
    ["cancelled", () => accounts(account({ status: "CANCELLED" })), "OrdNo_cancelled"],
    ["disputed", () => accounts(account({ status: "DISPUTED" })), "OrdNo_disputed"],
    ["partly paid", () => accounts(account({ status: "PARTIALLY_PAID" })), "OrdNo_status"],
    ["taken off the list", () => accounts(), "OrdNo_gone"],
    ["closed to this reader", () => mayNot("manage:finance"), "OrdNo_access"],
    ["no longer readable", () => { server.rows[ACCOUNTS] = new Error("Server Error"); }, "OrdNo_unread"],
  ] as const)("an account paid while its window was open is sent nothing: %s", (_what, moves, why) => {
    orders(order());
    accounts(account());
    const view = open();
    openPay();
    moves();
    view.look();
    expect(said()).toContain(words[why]);
    expect(dialog().queryByRole("button", { name: words.ConfirmPayment })).toBeNull();
    expect(server.sent).toEqual([]);
  });

  test("what was written stays while the account's list is read again", () => {
    orders(order());
    accounts(account());
    const view = open();
    openPay();
    write(words.PaymentNotes, "receipt 77");
    server.rows[ACCOUNTS] = undefined;
    view.look();
    accounts(account());
    view.look();
    expect(dialog().getByDisplayValue("receipt 77")).toBeTruthy();
  });

  test("an amount that moved is shown, and sent on the next press", async () => {
    accounts(account());
    const view = open();
    openPay();
    accounts(account({ settlementAmountMinor: 8000000 }));
    view.look();
    await go(words.ConfirmPayment);
    expect(server.sent).toEqual([]);
    expect(read(dialog().getByRole("alert"))).toBe("The amount changed to 8,000 JOD. Check it, then press again.");
    await go(words.ConfirmPayment);
    expect(server.sent.map(([, args]) => args.expectedSettlementAmountMinor)).toEqual([8000000]);
  });

  test("a window opened without a readable amount pays once the amount is there", async () => {
    accounts(account({ settlementAmountMinor: null }));
    const view = open();
    await openLine("Toyota Camry").then((line) => press(line, words.OrdPay));
    const confirm = () => dialog().getByRole<HTMLButtonElement>("button", { name: words.ConfirmPayment });
    expect(confirm().disabled).toBe(true);
    accounts(account());
    view.look();
    expect(said()).toContain("9,250.500 JOD");
    expect(confirm().disabled).toBe(false);
    await go(words.ConfirmPayment);
    expect(server.sent.map(([, args]) => args.expectedSettlementAmountMinor)).toEqual([9250500]);
  });

  test.each([["JOD", "0.001"], ["USD", "0.01"]])("the tax in %s goes by %s, as its currency does", async (currency, step) => {
    accounts(account({ currency, vatReclassAllowed: true }));
    open();
    openPay();
    expect(dialog().getByLabelText((text) => text.startsWith(words.VatAmount)).getAttribute("step")).toBe(step);
  });

  test("bank accounts that could not be read are not an empty list, and cash still works", async () => {
    accounts(account());
    server.rows[PAY_BANKS] = new Error("Server Error");
    open();
    openPay();
    pick(words.PaymentMethodLabel, words.PaymentMethod_BANK_TRANSFER);
    expect(said()).toContain(words.OrdBankFailed);
    pick(words.PaymentMethodLabel, words.PaymentMethod_CASH);
    await go(words.ConfirmPayment);
    expect(server.sent).toHaveLength(1);
  });
});

describe("money a supplier gives back", () => {
  const openCollect = async () => {
    orders(order());
    costs([cost()]);
    const view = open();
    await openPart("Costs suppliers owe us");
    press(screen, "Record money back");
    return view;
  };
  const way = (method: "CASH" | "BANK_TRANSFER") => dialog().getByRole("radio", { name: words[`PaymentMethod_${method}`] }).click();

  test("a receipt starts with no method, is read over, then sent", async () => {
    await openCollect();
    expect(dialog().getAllByRole<HTMLInputElement>("radio").some(({ checked }) => checked)).toBe(false);
    await go(words.OrdBackReview);
    expect(said()).toContain(words.OrdBackHowPick);
    way("BANK_TRANSFER");
    await settle();
    expect(server.asked).toContainEqual([COST_BANKS, { orgId: "org-a", recoveryId: "c1" }]);
    write(words.OrdBackAmount, "100.250");
    write(words.OrdBackBank, "b1");
    write(words.OrdBackWhen, "2026-01-15");
    write(words.OrdBackRef, " R-9 ");
    await go(words.OrdBackReview);
    expect(server.sent).toEqual([]);
    expect(said()).toContain("How much came back?100.250 JODHow did it come?Bank TransferInto which bank account?OperatingWhen?15 Jan");
    await go(words.OrdBackOk);
    expect(server.sent).toEqual([
      [RECEIVED, {
        orgId: "org-a", recoveryId: "c1", amountMinor: 100250, method: "BANK_TRANSFER", bankAccountId: "b1",
        // The middle of that day in Amman, three hours ahead of universal time.
        receivedDate: Date.parse("2026-01-15T09:00:00Z"), reference: "R-9",
        idempotencyKey: expect.stringMatching(/^supplier-cost-receipt:[0-9a-f-]{36}$/),
      }],
    ]);
    expect(isClosed()).toBe(true);
    expect(server.told).toEqual([words.OrdBackDone]);
  });

  test("a double click on the first button does not confirm what nobody has read", async () => {
    await openCollect();
    way("CASH");
    fireEvent.click(dialog().getByRole("button", { name: words.OrdBackReview }), { detail: 1 });
    await settle();
    fireEvent.click(dialog().getByRole("button", { name: words.OrdBackOk }), { detail: 2 });
    await settle();
    expect(server.sent).toEqual([]);
    fireEvent.click(dialog().getByRole("button", { name: words.OrdBackOk }), { detail: 1 });
    await settle();
    expect(server.sent).toHaveLength(1);
  });

  test("the method chosen last time is not chosen when the window opens again", async () => {
    await openCollect();
    way("CASH");
    await go(words.WorkBack);
    press(screen, "Record money back");
    expect(dialog().getAllByRole<HTMLInputElement>("radio").some(({ checked }) => checked)).toBe(false);
  });

  /** Writes 100 in cash where the window asks for it, and presses its main button, whatever that says. */
  const confirm100 = async () => {
    if (dialog().queryByRole("textbox", { name: words.OrdBackAmount })) {
      way("CASH");
      write(words.OrdBackAmount, "100");
    }
    const main = dialog().getAllByRole<HTMLButtonElement>("button").find(({ type }) => type === "submit");
    if (!main) throw new Error("The window has no main button");
    fireEvent.click(main);
    await settle();
  };
  /** A receipt of 100 that was sent and never answered. */
  const lose100 = async () => {
    const view = await openCollect();
    refuse(new Error("Connection lost"));
    await confirm100();
    await confirm100();
    expect(server.sent).toHaveLength(1);
    return view;
  };

  test("100 that was counted while its answer was lost is not counted twice", async () => {
    const view = await lose100();
    costs([cost({ remainingMinor: 280000 })]);
    view.look();
    server.answer = () => Promise.resolve(null);
    // The person confirms the same 100 again, for as long as the window asks for it.
    for (let press = 0; press < 4 && !isClosed(); press += 1) await confirm100();
    expect(isClosed()).toBe(true);
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]).toEqual(server.sent[0]);
  });

  test("a receipt without an answer stays the same one until there is an answer, also when the window was closed", async () => {
    const view = await lose100();
    expect(said()).toContain(words.OrdBackUnheard);
    expect(said()).toContain("How much came back?100 JOD");
    expect(dialog().queryByRole("button", { name: words.OrdBackEdit })).toBeNull();
    await go(words.WorkBack);
    costs([cost({ remainingMinor: 280000 })]);
    view.look();
    press(screen, words.OrdBackAgain);
    expect(said()).toContain(words.OrdBackUnheard);
    server.answer = () => Promise.resolve(null);
    await go(words.OrdBackAgain);
    expect(server.sent[1]).toEqual(server.sent[0]);
    expect(server.told).toEqual([words.OrdBackDone]);
    // Answered. The next 100 is another receipt.
    press(screen, "Record money back");
    expect(said()).not.toContain(words.OrdBackUnheard);
    await confirm100();
    await confirm100();
    expect(server.sent).toHaveLength(3);
    expect(server.sent[2][1].amountMinor).toBe(100000);
    expect(server.sent[2][1].idempotencyKey).not.toBe(server.sent[0][1].idempotencyKey);
  });

  test("a receipt without an answer can be asked for again when nothing is left, and not without the right to", async () => {
    const view = await lose100();
    costs([cost({ remainingMinor: 0, status: "RECOVERED" })]);
    view.look();
    await go(words.OrdBackAgain);
    expect(server.sent[1]).toEqual(server.sent[0]);
    mayNot("manage:finance");
    view.look();
    expect(said()).toContain(words.OrdNo_access);
    expect(dialog().queryByRole("button", { name: words.OrdBackAgain })).toBeNull();
  });

  test("a receipt without an answer can be sent again from its row when nothing is left on the cost", async () => {
    const view = await lose100();
    await go(words.WorkBack);
    costs([cost({ remainingMinor: 0, status: "RECOVERED" })]);
    view.look();
    press(screen, words.OrdBackAgain);
    server.answer = () => Promise.resolve(null);
    await go(words.OrdBackAgain);
    expect(server.sent).toHaveLength(2);
    expect(server.sent[1]).toEqual(server.sent[0]);
    // Answered, and nothing is left: the row has no button any more.
    expect(isClosed()).toBe(true);
    expect(buttons()).not.toContain(words.OrdBackAgain);
    expect(buttons()).not.toContain(words.OrdCollect);
  });

  test.each([
    ["more than is owed", "That is more than the supplier still owes on this cost.", "OrdNo_tooMuch"],
    ["an inactive bank account", "The selected bank account is inactive.", "OrdNo_bankGone"],
    ["a bank account in another currency", "The selected bank account is denominated in USD, but this supplier cost recovery is in JOD.", "OrdNo_bankCurrency"],
    ["a missing chart of accounts", "Set up the chart of accounts before recording a supplier cost recovery.", "OrdNo_accountsSetup"],
    ["a closed month", "Accounting period 2026-03 is CLOSED. Posting into closed or locked periods is not allowed.", "OrdNo_month"],
  ] as const)("a receipt without an answer can be corrected once the server refused it for %s", async (_why, refusal, why) => {
    await lose100();
    refuse(new ConvexError(refusal));
    await go(words.OrdBackAgain);
    expect(server.sent[1]).toEqual(server.sent[0]);
    expect(words[why]).toBeTruthy();
    expect(said()).toContain(words[why]);
    expect(said()).not.toContain(words.OrdBackUnheard);
    await go(words.OrdBackEdit);
    write(words.OrdBackAmount, "50");
    await go(words.OrdBackReview);
    await go(words.OrdBackOk);
    expect(server.sent[2][1].amountMinor).toBe(50000);
    expect(server.sent[2][1].idempotencyKey).not.toBe(server.sent[0][1].idempotencyKey);
  });

  // Each of these is said before the server looks for the same receipt, or while an earlier try still runs.
  test.each([
    "The opening obligation cannot be verified. Ask finance to review it before settlement.",
    "Supplier cost recovery not found.",
    "This command is already being processed. Please retry shortly.",
  ])("a refusal that does not prove it was not recorded keeps the receipt: %s", async (refusal) => {
    await lose100();
    refuse(new ConvexError(refusal));
    await go(words.OrdBackAgain);
    expect(said()).toContain(words.OrdBackUnheard);
    expect(dialog().queryByRole("button", { name: words.OrdBackEdit })).toBeNull();
    await go(words.OrdBackAgain);
    expect(server.sent[2]).toEqual(server.sent[0]);
  });

  describe("for a reader far from the dealership", () => {
    const zone = process.env.TZ;
    beforeAll(() => { process.env.TZ = "Pacific/Honolulu"; });
    afterAll(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });

    test("the day that is shown is the dealership's day that is sent", async () => {
      expect(new Date(2026, 0, 15).getTimezoneOffset()).toBe(600);
      await openCollect();
      way("CASH");
      write(words.OrdBackWhen, "2026-01-15");
      await go(words.OrdBackReview);
      expect(said()).toContain("When?15 Jan");
      await go(words.OrdBackOk);
      const dayInAmman = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Amman" }).format(Number(server.sent[0][1].receivedDate));
      expect(dayInAmman).toBe("2026-01-15");
    });
  });

  test.each([
    ["nothing", ""],
    ["zero", "0"],
    ["more than is left", "380.001"],
    ["a fourth decimal", "1.2345"],
  ])("a receipt of %s is refused beside the amount", async (_what, typed) => {
    await openCollect();
    way("CASH");
    write(words.OrdBackAmount, typed);
    await go(words.OrdBackReview);
    expect(dialog().getByRole("textbox", { name: words.OrdBackAmount }).getAttribute("aria-invalid")).toBe("true");
    expect(dialog().queryByRole("button", { name: words.OrdBackOk })).toBeNull();
    expect(server.sent).toEqual([]);
  });

  test("what is left moved after it was read over: it is said, and nothing is sent", async () => {
    const view = await openCollect();
    way("CASH");
    await go(words.OrdBackReview);
    costs([cost({ remainingMinor: 200000 })]);
    view.look();
    await go(words.OrdBackOk);
    expect(server.sent).toEqual([]);
    expect(said()).toContain("What is left changed to 200 JOD.");
  });

  test.each([
    ["came back", () => costs([cost({ remainingMinor: 0, status: "RECOVERED" })]), "OrdNo_back"],
    ["is still being recorded", () => costs([cost({ sourcePostingState: "PENDING" })]), "OrdCostPosting_PENDING"],
    ["failed to be recorded", () => costs([cost({ sourcePostingState: "FAILED" })]), "OrdCostPosting_FAILED"],
    ["has no entry", () => costs([cost({ sourcePostingState: "NONE" })]), "OrdCostPosting_NONE"],
    ["had its entry cancelled", () => costs([cost({ sourcePostingState: "REVERSED" })]), "OrdCostPosting_REVERSED"],
    ["is closed to this reader", () => mayNot("manage:finance"), "OrdNo_access"],
    ["could not be read", () => { server.rows[COSTS] = new Error("Server Error"); }, "OrdNo_unread"],
  ] as const)("a cost that %s while its window was open is sent nothing", async (_why, moves, why) => {
    const view = await openCollect();
    moves();
    view.look();
    expect(words[why]).toBeTruthy();
    expect(said()).toContain(words[why]);
    expect(dialog().queryByRole("button", { name: words.OrdBackReview })).toBeNull();
    expect(server.sent).toEqual([]);
  });
});

describe("what the server refuses", () => {
  test("a refusal is said in the page's words, and one with a code by its code", async () => {
    accounts(account());
    open();
    press(screen, "Pay Zaid Cars");
    refuse(new ConvexError("This payable is under dispute. Resolve the dispute before paying against it."));
    await go(words.ConfirmPayment);
    expect(read(dialog().getByRole("alert"))).toBe(words.OrdNo_disputed);
    refuse(new ConvexError({ code: "CONSIGNED_PAYABLE_VAT_REFUSED", message: "x" }));
    await go(words.ConfirmPayment);
    expect(read(dialog().getByRole("alert"))).toBe(words.ServerError_CONSIGNED_PAYABLE_VAT_REFUSED);
  });

  test("each sentence the page knows is still the server's own", () => {
    const files = [
      "sourcingPayables", "supplierCostRecoveries", "accounting/supplierCostRecoveryPosting", "accounting/chartAccountsProvision",
      "accounting/chartAccountsRead", "accounting/postingEngine", "utils/bankAccountGuards", "utils/postingPeriod",
      "utils/openingSupplierPosting", "utils/money", "utils/orgLifecycle",
    ];
    const source = files.map((file) => readFileSync(`convex/${file}.ts`, "utf8")).join("\n").replaceAll(/\$\{[^}]*\}/g, "{}");
    const gone = Object.keys(KNOWN_REFUSALS).filter((sentence) => !source.includes(sentence));
    expect(gone).toEqual([]);
  });

  test.each(["en", "ar"] as const)("each sentence the page knows is said in the reader's words: %s", (locale) => {
    const texts: Record<string, string> = dictionaries[locale];
    for (const [sentence, key] of Object.entries(KNOWN_REFUSALS)) {
      expect(texts[key], key).toBeTruthy();
      expect(/\p{Script=Arabic}/u.test(texts[key]), key).toBe(locale === "ar");
      const refusal = new ConvexError(sentence.replaceAll("{}", "2026-03 (JOD)"));
      expect(refusalText(refusal, (asked) => texts[asked]), sentence).toBe(texts[key]);
    }
  });
});
