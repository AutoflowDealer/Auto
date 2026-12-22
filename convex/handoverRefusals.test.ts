/**
 * SCRUM-1206 delivery step 1: the handover's refusals as ordered entries the command and a later query both read.
 * The command takes the first entry, so every message below is the text `registerVehicleHandover` threw before the move.
 * Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { registerHandover } from "../test-utils/convexTest";
import { G, H, newApplication, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { legacyFinancingMinor } from "../test-utils/legacyFinancing";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { handoverFitnessRefusals, handoverMoneyRefusals, type HandoverRefusal } from "./domains/deal/handoverRefusals";
import * as depositGuards from "./utils/depositRequestGuards";

const MODULES = import.meta.glob("./**/*.ts");
const PERMS = [
  "create:sales", "view:sales", "edit:sales", "view:vehicles", "create:vehicles", "edit:vehicles",
  "view:customers", "create:customers", "approve:requests", "view:finance_applications",
  "create:finance_application", "review:finance_application", "approve:finance_application",
  "manage:supplier_settlement", "confirm:finance_disbursement", "verify:finance_documents",
  "register:vehicle_handover", "manage:finance", "view:finance", "manage:settings", "view:cost_price",
];
const DAY = 86_400_000;
/** The approval-excess fixture of SCRUM-613: F + P exceeds A by 240,000. */
const A = 12_500_000;
const F = 11_000_000;
const P = 1_740_000;

const seed = (tag: string, sourced = false) =>
  seedFinancedDealership(tag, { modules: MODULES, ownerPerms: PERMS, label: "S1206", vinPrefix: "VIN1206", actors: {}, sourced });
type Seeded = Awaited<ReturnType<typeof seed>>;
interface Deal {
  t: Seeded["t"];
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  as: Seeded["owner"]["as"];
}

/** A financed deal approved with its figures recorded and not yet handed over, through the real mutations. */
async function approvedDeal(tag: string, o: { firstPaymentMinor?: number; directToSupplier?: boolean } = {}) {
  const s = await seed(tag, o.directToSupplier);
  const { quoteId, applicationId } = await newApplication(s, { firstPaymentMinor: o.firstPaymentMinor });
  const ids = { orgId: s.orgId, applicationId };
  await s.owner.as.mutation(api.applications.updateStatus, { ...ids, status: "UNDER_REVIEW" });
  await s.approver.as.mutation(api.applications.updateStatus, { ...ids, status: "APPROVED" });
  if (o.directToSupplier) {
    await s.owner.as.mutation(api.applications.setSupplierSettlementRoute, { ...ids, route: "DIRECT_TO_SUPPLIER" });
  }
  await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
    ...ids, submittedQuotationMinor: G, source: "MANUAL_ENTRY",
  });
  await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
    ...ids, approvedAmountMinor: G, approvedFinancingAmountMinor: legacyFinancingMinor(G, 100), basis: "MANUAL",
    notes: "Approved at the quotation.",
  });
  return { ...ids, t: s.t, as: s.owner.as, s, quoteId };
}

/** An approval above the approved value on a consigned car, which the close cannot post (SCRUM-1202). */
async function unpostableExcessDeal(tag: string) {
  const s = await seed(tag, true);
  const quoteId = await s.owner.as.mutation(api.quotes.saveQuote, {
    orgId: s.orgId, customerId: s.customerId, vehicleId: s.vehicleId, mode: "CONFIGURED_FINANCE_COMPANY",
    companyId: s.companyId, customerEligibilityStatusIds: [s.customerStatusId],
    vehiclePrice: A / 1000, downPayment: P / 1000, totalFinancedAmount: (A - P) / 1000, termMonths: 48,
  });
  const depositId = await s.owner.as.mutation(api.deposits.create, {
    orgId: s.orgId, quoteId, amount: P / 1000, method: "CASH", idempotencyKey: `s1206-deposit-${tag}`,
  });
  const applicationId = await s.owner.as.mutation(api.applications.createFromQuote, { orgId: s.orgId, quoteId });
  const ids = { orgId: s.orgId, applicationId };
  await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
    ...ids, submittedQuotationMinor: A, source: "MANUAL_ENTRY",
  });
  await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
    ...ids, approvedAmountMinor: A, approvedFinancingAmountMinor: F, basis: "MANUAL", notes: "Above the approved value.",
  });
  await s.owner.as.mutation(api.applications.updateStatus, { ...ids, status: "UNDER_REVIEW" });
  await s.approver.as.mutation(api.applications.updateStatus, { ...ids, status: "APPROVED" });
  return { ...ids, t: s.t, as: s.owner.as, quoteId, depositId };
}

async function cashDeal(tag: string, o: { depositJod?: number } = {}) {
  const s = await seedCashApplicationDeal(tag, MODULES, o);
  return { t: s.t, orgId: s.orgId, applicationId: s.applicationId, as: s.salesperson.as, quoteId: s.quoteId, s };
}

const patch = (d: Deal, fields: Record<string, unknown>) =>
  d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));

const addPendingDepositRequest = (d: Deal & { quoteId: Id<"quotes"> }) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    await ctx.db.insert("depositRequests", {
      orgId: d.orgId, quoteId: d.quoteId, customerId: app.customerId, vehicleId: app.vehicleId, amount: 1,
      amountMinor: 1_000, currency: "JOD", status: "PENDING", requestedBy: app.salespersonId,
      requestedAt: Date.now(), idempotencyKey: "s1206-request",
    });
  });

/** Every entry of one group, read past the first as the later query will. */
async function entries(d: Deal, group: "fitness" | "money") {
  return await d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    const refusals: AsyncGenerator<HandoverRefusal> =
      group === "fitness"
        ? handoverFitnessRefusals(app)
        : handoverMoneyRefusals(ctx, { orgId: d.orgId, app, now: Date.now() });
    const read = [];
    for await (const { code, error } of refusals) read.push({ code, data: error.data });
    return read;
  });
}
const codes = async (d: Deal, group: "fitness" | "money") => (await entries(d, group)).map((e) => e.code);

/** The error data the command refuses with, or `"ACCEPTED"`. */
async function thrownBy(call: Promise<unknown>): Promise<unknown> {
  try {
    await call;
  } catch (error) {
    return (error as { data?: unknown }).data;
  }
  return "ACCEPTED";
}
const handOver = (d: Deal) => registerHandover(d.as, api, d.orgId, d.applicationId);
const handOverWithStamp = (d: Deal, economicsStamp?: string) =>
  d.as.mutation(api.applications.registerVehicleHandover, {
    orgId: d.orgId, applicationId: d.applicationId, economicsStamp,
  });

/** The command throws the group's first entry, and it is the expected one. */
async function expectFirst(d: Deal, group: "fitness" | "money", code: string, data: unknown) {
  const [first] = await entries(d, group);
  expect(first).toEqual({ code, data });
  expect(await thrownBy(handOver(d))).toEqual(first.data);
  return first;
}

const PENDING_REQUEST = {
  code: "DEPOSIT_REQUEST_WAITING",
  message: "A deposit request is still waiting on this deal. Ask a manager or accountant to confirm receipt, reject the request, or have the requester withdraw it.",
};
const CASH_UNAPPROVED = {
  code: "CASH_HANDOVER_BALANCE_UNAPPROVED",
  message: "This cash deal still has an unpaid balance. Record the payment as a deposit, or get the balance approved, before handing over the vehicle. Nothing has been changed.",
};
const OVER_CAPACITY = {
  code: "DEPOSIT_HANDOVER_BALANCE",
  message: "Verify the first-payment balance before handing over the vehicle.",
};
const row = (d: Deal) => d.t.run((ctx) => ctx.db.get(d.applicationId));
const UNPOSTABLE = {
  code: "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE",
  message: "The approved figures on this deal need the accountant's review before the car can be handed over. Nothing has been changed.",
};
const PROOF_MISSING = {
  code: "FIRST_PAYMENT_PROOF_MISSING",
  message: "Verify the customer's agreed first payment before handing over the vehicle.",
};

describe("handover fitness refusals", () => {
  test("a clear deal yields nothing in either group and is handed over", async () => {
    const d = await approvedDeal("clear");
    expect(await entries(d, "fitness")).toEqual([]);
    expect(await entries(d, "money")).toEqual([]);
    expect(await thrownBy(handOver(d))).toBe("ACCEPTED");
  });

  test("not APPROVED ends the group, whatever else is wrong", async () => {
    const d = await approvedDeal("status");
    await patch(d, { status: "UNDER_REVIEW", economicsCurrency: "XXX", vehicleHandoverAt: Date.now() });
    await expectFirst(d, "fitness", "NOT_APPROVED", "Application must be APPROVED before registering handover.");
    expect(await codes(d, "fitness")).toEqual(["NOT_APPROVED"]);
  });

  test("already handed over ends the group", async () => {
    const d = await approvedDeal("twice");
    await handOver(d);
    await patch(d, { economicsCurrency: "XXX" });
    await expectFirst(d, "fitness", "ALREADY_HANDED_OVER", "Vehicle handover has already been registered.");
    expect(await codes(d, "fitness")).toEqual(["ALREADY_HANDED_OVER"]);
  });

  test("missing dealer figures", async () => {
    const d = await approvedDeal("figures");
    await patch(d, { approvedDealerPurchaseAmountMinor: undefined });
    await expectFirst(
      d, "fitness", "DEALER_ECONOMICS_NOT_READY",
      "The finance company's approved purchase amount is not recorded on this deal. Record it before handing over the vehicle.",
    );
  });

  test("an unsupported denomination is one fault, not also an unconfirmable amount", async () => {
    const d = await approvedDeal("denomination");
    await patch(d, { economicsCurrency: "XXX" });
    await expectFirst(d, "fitness", "UNSUPPORTED_CURRENCY", expect.stringContaining('recorded in "XXX"'));
    expect(await codes(d, "fitness")).toEqual(["UNSUPPORTED_CURRENCY"]);
  });

  test("an approved amount with no currency", async () => {
    const d = await approvedDeal("nocurrency");
    await patch(d, { economicsCurrency: undefined });
    await expectFirst(
      d, "fitness", "APPROVED_AMOUNT_CURRENCY_UNKNOWN",
      "AutoFlow cannot confirm which currency this deal's approved amount is recorded in, so the vehicle cannot be handed over yet. Record the deal's economics again to restate them in a supported currency.",
    );
  });

  test("two independent faults are yielded in order and the command throws the first, even with no stamp", async () => {
    const d = await approvedDeal("twofit");
    await patch(d, { financeCompanyFundedPortionMinor: undefined, economicsCurrency: "XXX" });
    const all = await entries(d, "fitness");
    expect(all.map((e) => e.code)).toEqual(["DEALER_ECONOMICS_NOT_READY", "UNSUPPORTED_CURRENCY"]);
    expect(await thrownBy(handOverWithStamp(d))).toEqual(all[0].data);
  });
});

describe("handover money refusals", () => {
  test("a waiting deposit request", async () => {
    const d = await approvedDeal("request");
    await addPendingDepositRequest(d);
    await expectFirst(d, "money", "DEPOSIT_REQUEST_WAITING", PENDING_REQUEST);
  });

  test("first payment capacity refuses, and the excess behind it is not judged", async () => {
    const d = await approvedDeal("capacity", { firstPaymentMinor: H, directToSupplier: true });
    // A held receipt with no posted journal cannot be counted against the first payment.
    await d.t.run(async (ctx) => {
      const app = (await ctx.db.get(d.applicationId))!;
      await ctx.db.insert("deposits", {
        orgId: d.orgId, vehicleId: app.vehicleId, customerId: app.customerId, quoteId: app.quoteId,
        amount: H / 1000, amountMinor: H, currency: "JOD", method: "CASH", status: "HELD", holdActive: true,
        createdBy: app.salespersonId, createdAt: Date.now(),
      });
    });
    await patch(d, { approvalExcessMinor: 240_000 });
    await expectFirst(d, "money", "FIRST_PAYMENT_CAPACITY", {
      code: "DEPOSIT_HANDOVER_BALANCE",
      message: "Verify the first-payment balance before handing over the vehicle.",
    });
    expect(await codes(d, "money")).toEqual(["FIRST_PAYMENT_CAPACITY"]);
  });

  test("a cost line in another currency is thrown as evidence that cannot be read, not yielded as capacity", async () => {
    const d = await approvedDeal("usdcost", { firstPaymentMinor: H, directToSupplier: true });
    await d.t.run(async (ctx) => {
      const app = (await ctx.db.get(d.applicationId))!;
      await ctx.db.insert("financeDealFees", {
        orgId: d.orgId, applicationId: d.applicationId, feeType: "LICENSING", currency: "USD", paidBy: "DEALER",
        paidTo: "GOVERNMENT", accountingTreatment: "OWNERSHIP_TRANSFER_EXPENSE", includedInQuotation: false,
        deductedFromSettlement: false, refundable: false, source: "MANUAL", createdBy: app.salespersonId,
        createdAt: Date.now(), updatedAt: Date.now(),
      });
    });
    const unreadable = "This deal already has costs or custody recorded in USD, but recording a deposit would use JOD. A deal's money is kept in one currency; restore the organization's currency to USD or correct the records before continuing.";
    await expect(entries(d, "money")).rejects.toMatchObject({ data: unreadable });
    const before = await row(d);
    expect(await thrownBy(handOver(d))).toEqual(unreadable);
    expect(await row(d)).toEqual(before);
  });

  test("too many deposits to count is a capacity refusal, yielded like any other", async () => {
    const d = await approvedDeal("history", { firstPaymentMinor: H, directToSupplier: true });
    await d.t.run(async (ctx) => {
      const app = (await ctx.db.get(d.applicationId))!;
      for (let i = 0; i < 51; i++) {
        await ctx.db.insert("deposits", {
          orgId: d.orgId, vehicleId: app.vehicleId, customerId: app.customerId, quoteId: app.quoteId, amount: 1,
          amountMinor: 1_000, currency: "JOD", method: "CASH", status: "REFUNDED", holdActive: false,
          createdBy: app.salespersonId, createdAt: Date.now(),
        });
      }
    });
    const before = await row(d);
    await expectFirst(d, "money", "FIRST_PAYMENT_CAPACITY", OVER_CAPACITY);
    expect(await codes(d, "money")).toEqual(["FIRST_PAYMENT_CAPACITY"]);
    expect(await row(d)).toEqual(before);
  });

  test("a plain Error inside a check is not a refusal: it propagates and nothing is written", async () => {
    const d = await approvedDeal("plainerror");
    const before = await row(d);
    const broken = vi.spyOn(depositGuards, "assertNoPendingDepositRequest")
      .mockRejectedValue(new Error("index unavailable"));
    try {
      await expect(handOver(d)).rejects.toThrow("index unavailable");
      await expect(entries(d, "money")).rejects.toThrow("index unavailable");
    } finally {
      broken.mockRestore();
    }
    expect(await row(d)).toEqual(before);
  });

  test("a missing first-payment proof", async () => {
    const d = await approvedDeal("missing", { firstPaymentMinor: H });
    await expectFirst(d, "money", "FIRST_PAYMENT_PROOF_MISSING", PROOF_MISSING);
  });

  test("unreadable first-payment evidence", async () => {
    const d = await approvedDeal("unavailable", { firstPaymentMinor: H });
    await patch(d, { identityFinanceTermsRequiredSince: Date.now() + DAY });
    await expectFirst(d, "money", "FIRST_PAYMENT_PROOF_UNAVAILABLE", {
      code: "FIRST_PAYMENT_PROOF_UNAVAILABLE",
      message: "The first-payment evidence cannot be verified. Ask the finance team to review the receipts.",
    });
  });

  test("an unapproved cash balance", async () => {
    const d = await cashDeal("s1206cash");
    await expectFirst(d, "money", "CASH_HANDOVER_BALANCE_UNAPPROVED", CASH_UNAPPROVED);
    expect(await codes(d, "fitness")).toEqual([]);
  });

  test("an approval excess the close cannot post", async () => {
    const d = await unpostableExcessDeal("excess");
    await expectFirst(d, "money", "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE", UNPOSTABLE);
  });

  test("a refused first payment on a deal with an excess: the excess is not yielded", async () => {
    const d = await unpostableExcessDeal("excess-unproven");
    await d.t.run((ctx) => ctx.db.patch(d.depositId, { holdActive: false }));
    await expectFirst(d, "money", "FIRST_PAYMENT_PROOF_MISSING", PROOF_MISSING);
    expect(await codes(d, "money")).toEqual(["FIRST_PAYMENT_PROOF_MISSING"]);
  });

  test("a waiting request and an unapproved balance are both yielded and the command throws the first", async () => {
    const d = await cashDeal("s1206twomoney");
    await addPendingDepositRequest(d);
    const all = await entries(d, "money");
    expect(all.map((e) => e.code)).toEqual(["DEPOSIT_REQUEST_WAITING", "CASH_HANDOVER_BALANCE_UNAPPROVED"]);
    expect(await thrownBy(handOver(d))).toEqual(all[0].data);
  });

  test("the stamp is still checked between the groups", async () => {
    const d = await cashDeal("s1206stamp");
    expect(await thrownBy(handOverWithStamp(d))).toEqual(expect.stringContaining("Confirm the handover from the deal screen"));
    expect(await thrownBy(handOverWithStamp(d, "v2|999"))).toEqual(expect.stringContaining("figures changed"));
  });
});
