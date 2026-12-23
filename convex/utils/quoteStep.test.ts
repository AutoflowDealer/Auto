import { describe, expect, test } from "vitest";
import type { Id } from "../_generated/dataModel";
import { quoteState } from "./quoteStep";

const APP = "app1" as Id<"financeApplications">;
const SALE = "sale1" as Id<"sales">;

type Quote = Parameters<typeof quoteState>[0];
type Links = Parameters<typeof quoteState>[1];

const financed: Quote = { status: "DRAFT", mode: "CONFIGURED_FINANCE_COMPANY" };
const cash: Quote = { status: "DRAFT", mode: "CASH" };
const none: Links = { applications: [], sales: [] };
const app = (fields: Partial<Links["applications"][number]> = {}) => ({ _id: APP, status: "PENDING_DOCS" as const, ...fields });
const deadCash = app({ status: "CANCELLED", quoteModeAtSubmission: "CASH" });

describe("the step of an open quote", () => {
  test("a draft is ours to send, with no time: a quote can go back to draft and that is not stored", () => {
    expect(quoteState(financed, none)).toEqual({ state: "OPEN", step: "SEND", waitingOn: "US" });
  });

  test("a sent quote waits for the customer, and when it was sent is not stored", () => {
    expect(quoteState({ ...cash, status: "SHARED" }, none)).toEqual({ state: "OPEN", step: "CUSTOMER_ANSWER", waitingOn: "CUSTOMER" });
  });

  test("an accepted quote is ours: start the application when financed, make the deal when cash", () => {
    expect(quoteState({ ...financed, status: "ACCEPTED" }, none)).toMatchObject({ step: "START_APPLICATION", waitingOn: "US" });
    expect(quoteState({ ...cash, status: "ACCEPTED" }, none)).toMatchObject({ step: "MAKE_DEAL", waitingOn: "US" });
    // An old quote with no mode and no company is a cash one; with a company it is financed.
    expect(quoteState({ status: "ACCEPTED" }, none)).toMatchObject({ step: "MAKE_DEAL" });
    const companyId = "c1" as Id<"financeCompanies">;
    expect(quoteState({ status: "ACCEPTED", companyId }, none)).toMatchObject({ step: "START_APPLICATION" });
  });

  test("a deposit waiting to be confirmed puts it with the accountant, since it was asked", () => {
    expect(quoteState(cash, { ...none, depositRequestedAt: 9 })).toEqual({
      state: "OPEN", step: "CONFIRM_DEPOSIT", waitingOn: "ACCOUNTANT", since: 9,
    });
  });

  test("a retired deal mode can only be closed", () => {
    expect(quoteState({ ...cash, status: "SHARED", mode: "LEASE" }, none)).toMatchObject({ step: "CLOSE", waitingOn: "US" });
  });

  test("a cash quote whose cash application was cancelled is open again, and so is one whose sale was cancelled", () => {
    expect(quoteState(cash, { applications: [deadCash], sales: [] })).toMatchObject({ state: "OPEN", step: "SEND" });
    expect(quoteState(cash, { applications: [], sales: [{ _id: SALE, status: "CANCELLED" }] })).toMatchObject({ state: "OPEN" });
    expect(quoteState(cash, { applications: [], sales: [{ _id: SALE, status: "COMPLETED", isDeleted: true }] })).toMatchObject({ state: "OPEN" });
  });
});

describe("a car that is gone, and a cancelled application", () => {
  const gone = { ...none, carsLive: false };

  test.each(["DRAFT", "SHARED", "ACCEPTED"] as const)("a %s quote for a car that is gone can only be closed", (status) => {
    for (const quote of [financed, cash]) {
      expect(quoteState({ ...quote, status }, gone)).toEqual({ state: "OPEN", step: "CLOSE", waitingOn: "US" });
    }
  });

  test("a waiting deposit request comes before a car that is gone and a retired mode", () => {
    for (const quote of [cash, { ...cash, mode: "LEASE" as const }]) {
      expect(quoteState(quote, { ...gone, depositRequestedAt: 9 })).toMatchObject({ step: "CONFIRM_DEPOSIT" });
    }
  });

  test("an accepted cash quote that no cash deal can be opened for is sold directly", () => {
    const refused = { ...none, cashDealRefused: true };
    expect(quoteState({ ...cash, status: "ACCEPTED" }, refused)).toMatchObject({ step: "DIRECT_SALE" });
    expect(quoteState({ ...financed, status: "ACCEPTED" }, refused)).toMatchObject({ step: "START_APPLICATION" });
  });

  test("an accepted cash quote with a cancelled cash application can only be sold directly", () => {
    expect(quoteState({ ...cash, status: "ACCEPTED" }, { applications: [deadCash], sales: [] })).toEqual({
      state: "OPEN", step: "DIRECT_SALE", waitingOn: "US",
    });
  });

  test("a cancelled or refused application is dead even when it keeps the sale it had made", () => {
    for (const status of ["CANCELLED", "REJECTED"] as const) {
      for (const quote of [financed, cash]) {
        const links: Links = {
          applications: [{ ...deadCash, status, finalizedSaleId: SALE }],
          sales: [{ _id: SALE, status: "CANCELLED" }],
        };
        expect(quoteState(quote, links)).toEqual({ state: "ENDED", outcome: "APPLICATION_ENDED", applicationId: APP });
      }
    }
  });
});

describe("how a quote ended", () => {
  test("it became a deal: a live application or a sale", () => {
    expect(quoteState(financed, { applications: [app()], sales: [] })).toEqual({ state: "ENDED", outcome: "DEAL", applicationId: APP });
    expect(quoteState(financed, { applications: [app({ status: "CLOSED" })], sales: [] })).toMatchObject({ outcome: "DEAL" });
    for (const status of ["PENDING", "COMPLETED"] as const) {
      expect(quoteState(cash, { applications: [], sales: [{ _id: SALE, status }] })).toEqual({ state: "ENDED", outcome: "DEAL", saleId: SALE });
    }
    // A deal stands even if someone later marked the quote expired.
    expect(quoteState({ ...cash, status: "EXPIRED" }, { applications: [app()], sales: [] })).toMatchObject({ outcome: "DEAL" });
  });

  test("closed by hand, replaced, or its application was refused or cancelled", () => {
    expect(quoteState({ ...cash, status: "EXPIRED" }, none)).toEqual({ state: "ENDED", outcome: "CLOSED" });
    expect(quoteState({ ...financed, supersededAt: 8 }, none)).toEqual({ state: "ENDED", outcome: "REPLACED" });
    for (const status of ["REJECTED", "CANCELLED"] as const) {
      expect(quoteState(financed, { applications: [app({ status })], sales: [] })).toEqual({
        state: "ENDED", outcome: "APPLICATION_ENDED", applicationId: APP,
      });
    }
    // A cash application that was delivered before it was cancelled is not reusable.
    expect(quoteState(cash, { applications: [{ ...deadCash, vehicleHandoverAt: 1 }], sales: [] })).toMatchObject({
      outcome: "APPLICATION_ENDED",
    });
  });
});
