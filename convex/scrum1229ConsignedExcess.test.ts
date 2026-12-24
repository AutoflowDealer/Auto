/**
 * SCRUM-1229: a consigned deal whose approval pays the dealership more than the approved value now posts.
 * Design record: docs/adr/2026-12-23-scrum1229-consigned-approval-excess-posts.md.
 *
 * Every expected figure is a literal worked by hand (JOD, minor units x1000):
 *   A = 12,500,000 approved value, F = 11,000,000 approved financing, P = 1,740,000 first payment,
 *   E = F + P - A = 240,000, S = 9,000,000 supplier entitlement, commission K - S = 3,500,000,
 *   net revenue K - S + E = 3,740,000, paid forward to the finance company H - E = 1,500,000.
 * Evidence boundary: convex-test only - repository behaviour, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { finalizeAsOwner, refusalDataOf } from "../test-utils/financedDealFixture";
import {
  A, COST, E, P, appOf, balances, confirmDisbursement, excessDeal as sharedExcessDeal, expectLiteralRows,
  forwardArgs, labelledRows, readAll, readyToFinalize, row, writes, type ApprovedDeal, type DealOptions, type Seeded,
} from "../test-utils/approvalExcessFixture";
import { registerHandover } from "../test-utils/convexTest";
import { setOwnerAutomaticCommission } from "../test-utils/autoMemberCommission";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

vi.mock("./rateLimit", () => ({
  rateLimiter: {
    limit: vi.fn().mockResolvedValue({ ok: true }),
    check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
  },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");

const excessDeal = (tag: string, o: Omit<DealOptions, "modules"> = {}) =>
  sharedExcessDeal(tag, { modules: MODULES, sourced: true, route: "THROUGH_DEALERSHIP", ...o });

async function forward(s: Seeded, applicationId: Id<"financeApplications">, amountMinor: number) {
  await s.owner.as.mutation(api.financeCompanyForward.recordFinanceCompanyForward, await forwardArgs(s, applicationId, amountMinor));
}

/** The three doors that move or promise money, asked of one deal. */
async function doors(s: Seeded, applicationId: Id<"financeApplications">, forwardMinor: number) {
  const args = await forwardArgs(s, applicationId, forwardMinor, "door");
  return {
    forward: (await refusalDataOf(s.owner.as.mutation(api.financeCompanyForward.recordFinanceCompanyForward, args)))?.code,
    finalize: (await refusalDataOf(s.owner.as.mutation(api.applications.finalizeDeal, {
      idempotencyKey: `s1229-fin-${applicationId}`, orgId: s.orgId, applicationId,
    })))?.code,
    readiness: (await s.owner.as.query(api.applications.getClosingReadiness, { orgId: s.orgId, applicationId }))?.unavailableReasonCode,
  };
}

const revenueBalances = async (s: Seeded) => {
  const net = await balances(s);
  return { commissionAndExcess: net["4170"] ?? 0, vehicleSales: net["4100"] ?? 0 };
};

describe("SCRUM-1229 through the dealership", () => {
  test("the entry carries the excess on its own labelled 4170 line, balances, and nets the finance payable to zero", async () => {
    const { s, applicationId } = await excessDeal("through");
    await forward(s, applicationId, 1_500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    await expectLiteralRows(s, [
      row("1100", P, 0), row("2100", 0, P),
      row("1210", A, 0),
      row("2100", P, 0),
      row("2220", 0, 1_500_000),
      row("2400", 0, 9_000_000),
      row("4170", 0, 3_500_000),
      row("4170", 0, E),
      row("2220", 1_500_000, 0), row("1110", 0, 1_500_000),
    ]);
    const excessLines = (await labelledRows(s)).filter((line) => line.label === "Approval excess");
    expect(excessLines.map((line) => [line.account, line.debit, line.credit])).toEqual([["4170", 0, E]]);
    const app = await appOf(s, applicationId);
    const sale = await s.t.run((ctx) => ctx.db.get(app!.finalizedSaleId!));
    expect(sale?.financedNetRevenue).toEqual({
      minor: 3_740_000, currency: "JOD", considerationMinor: A, approvalExcessMinor: E,
    });
  });

  test("E equal to the held deposit: nothing is paid forward and the deal closes", async () => {
    const { s, applicationId } = await excessDeal("e-equals-h", { heldMinor: E, directMinor: 1_500_000 });
    await finalizeAsOwner(s, applicationId, { payForward: false });
    expect((await appOf(s, applicationId))?.status).toBe("CLOSED");
    const net = await balances(s);
    expect(net["2220"]).toBeUndefined();
    expect(net["4170"]).toBe(-3_740_000);
  });
});

describe("SCRUM-1229 direct to the supplier", () => {
  test("P held in full: handover, claim on the supplier A - S, the same revenue, also after the supplier's advice", async () => {
    const { s, applicationId } = await excessDeal("direct", { route: "DIRECT_TO_SUPPLIER" });
    expect((await appOf(s, applicationId))?.vehicleHandoverAt).toEqual(expect.any(Number));
    await forward(s, applicationId, 1_500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    await expectLiteralRows(s, [
      row("1100", P, 0), row("2100", 0, P),
      row("1240", 3_500_000, 0),
      row("2100", P, 0),
      row("2220", 0, 1_500_000),
      row("4170", 0, 3_500_000),
      row("4170", 0, E),
      row("2220", 1_500_000, 0), row("1110", 0, 1_500_000),
    ]);
    await s.owner.as.mutation(api.applications.confirmSupplierDisbursement, {
      orgId: s.orgId, applicationId, disbursedAmountMinor: A, reference: "ADVICE-1229", idempotencyKey: "s1229-advice",
    });
    expect(await revenueBalances(s)).toEqual({ commissionAndExcess: -3_740_000, vehicleSales: 0 });
  });

  const refusals: Array<[string, Omit<DealOptions, "modules">, ((deal: ApprovedDeal) => Promise<void>) | undefined]> = [
    ["H below P", { heldMinor: 1_000_000 }, undefined],
    ["H above P", { heldMinor: 2_000_000 }, undefined],
    ["a held row with no posted receipt", {}, async ({ s, depositId }) => {
      await s.t.run((ctx) => ctx.db.patch(depositId, { canonicalPaymentId: undefined }));
    }],
  ];

  test.each(refusals)("%s: the handover is refused and nothing is written", async (name, options, breakProof) => {
    const tag = `direct-ho-${name.replaceAll(" ", "-")}`;
    const { s, applicationId } = await excessDeal(tag, {
      ...options, route: "DIRECT_TO_SUPPLIER", handover: "none", beforeHandover: breakProof,
    });
    const before = await writes(s);
    const refusal = await refusalDataOf(registerHandover(s.owner.as, api, s.orgId, applicationId));
    // Holding more than P, or a row nobody banked, is already refused by the first-payment balance gate, which
    // speaks first; holding less than P is the excess guard's to refuse.
    expect(refusal?.code).toBe(name === "H below P" ? "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE" : "DEPOSIT_HANDOVER_BALANCE");
    expect((await appOf(s, applicationId))?.vehicleHandoverAt).toBeUndefined();
    expect(await writes(s)).toEqual(before);
  });

  // The balance gate would refuse these at handover, so the proof is broken once the car has already left.
  test.each(refusals)("%s: a deal already handed over is neither paid forward nor closed", async (name, options, breakProof) => {
    const tag = `direct-late-${name.replaceAll(" ", "-")}`;
    const deal = await excessDeal(tag, {
      ...(name === "H above P" ? { shrinkHeldToMinor: options.heldMinor } : options),
      route: "DIRECT_TO_SUPPLIER",
      handover: "legacy",
    });
    await breakProof?.(deal);
    const { s, applicationId } = deal;
    const before = await writes(s);
    expect(await doors(s, applicationId, 1_500_000)).toEqual({
      forward: "EXCESS_FIRST_PAYMENT_UNPROVEN",
      finalize: "EXCESS_FIRST_PAYMENT_UNPROVEN",
      readiness: "EXCESS_FIRST_PAYMENT_UNPROVEN",
    });
    expect(await writes(s)).toEqual(before);
  });
});

describe("SCRUM-1229 a direct deal with money also proven as paid to the finance company", () => {
  test("H = P plus a confirmed payment to the company moves no money until the payment is taken back", async () => {
    // 1,240,000 held and 500,000 paid to the company, then the route changes and 500,000 more is held:
    // H = P = 1,740,000 but 2,240,000 is proven, so paying H - E would give the company 2,000,000, not A - F.
    const { s, applicationId, quoteId } = await excessDeal("direct-paid-company", {
      heldMinor: 1_240_000, directMinor: 500_000, handover: "none",
    });
    const target = { orgId: s.orgId, applicationId };
    await s.owner.as.mutation(api.applications.setSupplierSettlementRoute, { ...target, route: "DIRECT_TO_SUPPLIER" });
    await s.owner.as.mutation(api.deposits.create, {
      orgId: s.orgId, quoteId, amount: 500, method: "CASH", idempotencyKey: "s1229-second-deposit",
    });

    const beforeHandover = await writes(s);
    // The handover serves one code for every excess refusal: the reason is a finance fact.
    expect((await refusalDataOf(registerHandover(s.owner.as, api, s.orgId, applicationId)))?.code)
      .toBe("HANDOVER_APPROVAL_FIGURES_UNPOSTABLE");
    expect((await appOf(s, applicationId))?.vehicleHandoverAt).toBeUndefined();
    expect(await writes(s)).toEqual(beforeHandover);
    // A second receipt cannot be added once the route is direct.
    await expect(s.approver.as.mutation(api.customerFinanceCompanyPayments.confirmFirstPayment, {
      ...target, amountMinor: 100_000, paidAt: Date.now(), reference: "Late receipt", kind: "RECEIPT",
      idempotencyKey: "s1229-late",
    })).rejects.toThrow(/first-payment balance/);

    // Reach the later doors as a deal handed over before the guard would.
    await s.t.run((ctx) => ctx.db.patch(applicationId, { approvalExcessMinor: 0 }));
    await registerHandover(s.owner.as, api, s.orgId, applicationId);
    await s.t.run((ctx) => ctx.db.patch(applicationId, { approvalExcessMinor: E }));
    await readyToFinalize(s, applicationId, "direct-paid-company");
    const before = await writes(s);
    expect(await doors(s, applicationId, 2_000_000)).toEqual({
      forward: "EXCESS_FIRST_PAYMENT_UNPROVEN",
      finalize: "EXCESS_FIRST_PAYMENT_UNPROVEN",
      readiness: "EXCESS_FIRST_PAYMENT_UNPROVEN",
    });
    expect(await writes(s)).toEqual(before);

    const { records } = await s.approver.as.query(api.customerFinanceCompanyPayments.firstPayment, target);
    await s.approver.as.mutation(api.customerFinanceCompanyPayments.voidFirstPayment, {
      ...target, paymentId: records[0]._id, reason: "Not paid to the finance company.",
    });
    await forward(s, applicationId, 1_500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    expect(await balances(s)).toEqual({
      "1100": P, "1110": -1_500_000, "1240": 3_500_000, "4170": -3_740_000,
    });
  });

  test("a withdrawn or superseded payment to the company is not proof, a current gap payment is", async () => {
    const { s, applicationId } = await excessDeal("direct-rows", { route: "DIRECT_TO_SUPPLIER", handover: "none" });
    const readiness = async () => (await s.owner.as.query(
      api.applications.getClosingReadiness, { orgId: s.orgId, applicationId },
    ))?.unavailableReasonCode;
    const insert = (over: Partial<Doc<"customerFinanceCompanyPayments">>) => s.t.run((ctx) =>
      ctx.db.insert("customerFinanceCompanyPayments", {
        orgId: s.orgId, applicationId, status: "CONFIRMED", amountMinor: 100_000, currency: "JOD",
        paidAt: Date.now(), reference: "Row", confirmedBy: s.approver.userId, confirmedAt: Date.now(), ...over,
      }));
    const clean = await readiness();
    expect(clean).not.toBe("EXCESS_FIRST_PAYMENT_UNPROVEN");

    // Superseded: another quote's first payment, and a gap payment of a withdrawn agreement.
    await insert({ firstPayment: { kind: "RECEIPT", attribution: "superseded" } });
    await insert({ agreementResolvedAt: 1 });
    expect(await readiness()).toBe(clean);

    await s.t.run((ctx) => ctx.db.patch(applicationId, { gapResolvedAt: 2 }));
    const gapRow = await insert({ agreementResolvedAt: 2 });
    expect(await readiness()).toBe("EXCESS_FIRST_PAYMENT_UNPROVEN");
    await s.t.run((ctx) => ctx.db.patch(gapRow, { status: "VOIDED" }));
    expect(await readiness()).not.toBe("EXCESS_FIRST_PAYMENT_UNPROVEN");

    // A list longer than it can be read proves nothing.
    for (let i = 0; i < 50; i++) await insert({ status: "VOIDED" });
    expect(await readiness()).toBe("EXCESS_FIRST_PAYMENT_UNPROVEN");
  });
});

describe("SCRUM-1229 an over-proven first payment moves no money (owned and consigned)", () => {
  async function expectOverProvenRefused(tag: "owned" | "consigned") {
    const sourced = tag === "consigned";
    const { s, applicationId } = await excessDeal(`over-${tag}`, {
      sourced, route: sourced ? "THROUGH_DEALERSHIP" : undefined,
      approvedMinor: 10_000_000, financingMinor: 9_200_000, firstPaymentMinor: 1_500_000,
      heldMinor: 1_000_000, directMinor: 500_000,
      actors: { verifier: ["confirm:finance_disbursement", "view:finance"] },
    });
    const verifier = (s.actors as Record<string, typeof s.owner>).verifier;
    const delivered = await appOf(s, applicationId);
    const target = { orgId: s.orgId, applicationId };
    const { records } = await s.approver.as.query(api.customerFinanceCompanyPayments.firstPayment, target);
    const correctionId = await s.approver.as.mutation(api.firstPaymentEvidenceCorrections.requestFirstPaymentEvidenceCorrection, {
      ...target, paymentId: records[0]._id, expectedHandoverAt: delivered!.vehicleHandoverAt!,
      amountMinor: 900_000, paidAt: delivered!.vehicleHandoverAt! - 60_000, reference: "Direct lender receipt",
      kind: "RECEIPT", reason: "The company's receipt shows a larger amount.", idempotencyKey: `s1229-corr-${tag}`,
    });
    await verifier.as.mutation(api.firstPaymentEvidenceCorrections.approveFirstPaymentEvidenceCorrection, {
      orgId: s.orgId, correctionId, idempotencyKey: `s1229-corr-ok-${tag}`,
    });
    const before = await writes(s);
    expect(await doors(s, applicationId, 300_000)).toEqual({
      forward: "EXCESS_FIRST_PAYMENT_UNPROVEN",
      finalize: "EXCESS_FIRST_PAYMENT_UNPROVEN",
      readiness: "EXCESS_FIRST_PAYMENT_UNPROVEN",
    });
    expect(await writes(s)).toEqual(before);
  }

  test("owned car: a receipt corrected after handover from 500,000 to 900,000 with 1,000,000 held moves no money", async () => {
    await expectOverProvenRefused("owned");
  });

  test("consigned car: a receipt corrected after handover from 500,000 to 900,000 with 1,000,000 held moves no money", async () => {
    await expectOverProvenRefused("consigned");
  });
});

describe("SCRUM-1229 the excess earns no commission", () => {
  test("10% automatic commission is taken on K - S = 3,500,000, not on 3,740,000", async () => {
    const { s, applicationId } = await excessDeal("commission", {
      beforeHandover: async ({ s: seeded }) => setOwnerAutomaticCommission(seeded, 10),
    });
    await forward(s, applicationId, 1_500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    const app = await appOf(s, applicationId);
    expect((await s.t.run((ctx) => ctx.db.get(app!.finalizedSaleId!)))?.commissionAmount).toBe(350);
  });

  /** A closed deal whose commission was never worked out, ready to be recalculated at 10%. */
  async function awaitingRecalculation(tag: string) {
    const { s, applicationId } = await excessDeal(tag, {
      beforeHandover: async ({ s: seeded }) => setOwnerAutomaticCommission(seeded, 0),
    });
    await forward(s, applicationId, 1_500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    const saleId = (await appOf(s, applicationId))!.finalizedSaleId!;
    await s.t.run((ctx) => ctx.db.patch(saleId, { commissionAmount: undefined }));
    await setOwnerAutomaticCommission(s, 10);
    return { s, saleId };
  }

  test("recalculation subtracts the frozen excess", async () => {
    const { s, saleId } = await awaitingRecalculation("recalc");
    const result = await s.owner.as.mutation(api.sales.recalculateCommission, { orgId: s.orgId, saleId });
    expect(result.commissionAmount).toBe(350);
  });

  test.each([0, -240_000, 0.5])("recalculation refuses a corrupt frozen excess of %s and writes nothing", async (corrupt) => {
    const { s, saleId } = await awaitingRecalculation(`recalc-bad-${corrupt}`);
    await s.t.run(async (ctx) => {
      const sale = await ctx.db.get(saleId);
      await ctx.db.patch(saleId, { financedNetRevenue: { ...sale!.financedNetRevenue!, approvalExcessMinor: corrupt } });
    });
    await expect(s.owner.as.mutation(api.sales.recalculateCommission, { orgId: s.orgId, saleId }))
      .rejects.toThrow(/no usable record of what the dealership earned/);
    expect((await s.t.run((ctx) => ctx.db.get(saleId)))?.commissionAmount).toBeUndefined();
  });
});

describe("SCRUM-1229 a customer gap with a supplier concession, and every reader of the figure", () => {
  // Quoted 12,500,000, approved A = 11,500,000, gap 1,000,000: customer R = 300,000, supplier 700,000.
  // S = 9,000,000 - 700,000 = 8,300,000; K = A + R = 11,800,000; F = 11,000,000; P = 740,000, so E = 240,000.
  // Net revenue = K - S + E = 3,740,000 (no contra-revenue).
  async function concessionDeal(tag: string) {
    const { s, applicationId } = await excessDeal(tag, {
      approvedMinor: 11_500_000, quotationMinor: 12_500_000, firstPaymentMinor: 740_000,
      beforeHandover: async ({ s: seeded, applicationId: id }) => {
        const served = await seeded.approver.as.query(api.applications.get, { orgId: seeded.orgId, applicationId: id });
        await seeded.approver.as.mutation(api.financingEconomics.resolveAppraisalGap, {
          orgId: seeded.orgId, applicationId: id, economicsStamp: served!.economicsStamp as string,
          customerGapShareMinor: 300_000, dealerGapShareMinor: 0, supplierGapShareMinor: 700_000,
          customerGapCashToDealerMinor: 300_000, customerGapInstallmentToDealerMinor: 0, customerGapToFinanceCompanyMinor: 0,
          observedSupplierEntitlementMinor: COST, observedSupplierName: "Amman Importer Co",
          observedSupplierId: seeded.supplierId,
        });
      },
    });
    await forward(s, applicationId, 500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    return { s, applicationId };
  }

  test("journal, frozen sale, report, dashboard and deal page all say 3,740,000", async () => {
    const { s, applicationId } = await concessionDeal("gap");
    const r = await readAll(s, applicationId);
    expect(r.sale?.financedNetRevenue).toMatchObject({ minor: 3_740_000, approvalExcessMinor: E });
    expect(r.income).toMatchObject({ totalRevenue: 3_740_000 });
    expect(await revenueBalances(s)).toEqual({ commissionAndExcess: -3_740_000, vehicleSales: 0 });
    expect(r.report?.sales[0]?.recognizedRevenue).toBe(3_740);
    expect(r.dashboard.salesVolumeThisMonth).toBe(3_740);
    // Management profit also carries deal expenses; this deal has none.
    expect(r.overview?.financialSummary?.profit).toMatchObject({ available: true, amountMinor: 3_740_000 });
  });
});

describe("SCRUM-1229 taking the deal back", () => {
  test("unwinding the closed deal returns every account to where the deposit receipt left it", async () => {
    let afterReceipt: Record<string, number> = {};
    const { s, applicationId, depositId } = await excessDeal("unwind", {
      beforeHandover: async ({ s: seeded }) => { afterReceipt = await balances(seeded); },
    });
    expect(afterReceipt).toEqual({ "1100": P, "2100": -P });
    await forward(s, applicationId, 1_500_000);
    await finalizeAsOwner(s, applicationId, { payForward: false });
    await confirmDisbursement(s, applicationId, A);
    const unwindId = await s.owner.as.mutation(api.dealUnwind.startDealUnwind, {
      orgId: s.orgId, applicationId, reason: "Customer returned the car.", idempotencyKey: "s1229-unwind-start",
    });
    await s.owner.as.mutation(api.dealUnwind.recordDealUnwindForwardReturn, {
      orgId: s.orgId, unwindId, returnedAt: Date.now(), reference: "FC-RET-1229", idempotencyKey: "s1229-unwind-return",
    });
    await s.owner.as.mutation(api.dealUnwind.finishDealUnwind, {
      orgId: s.orgId, unwindId, method: "BANK_TRANSFER", refundedAt: Date.now(), bankReference: "TRF-1229",
      creditNoteReference: "CN-1229", vehicleReturnedAt: Date.now(), vehicleReturnNote: "Returned to the lot.",
      customerPaymentDisposition: "RETAIN_CREDIT", idempotencyKey: "s1229-unwind-finish",
    });
    expect(await balances(s)).toEqual(afterReceipt);
    expect((await s.t.run((ctx) => ctx.db.get(depositId)))?.status).toBe("HELD");
  });

  test("cancelling before the close posts no revenue and leaves the deposit held", async () => {
    const { s, applicationId, depositId } = await excessDeal("cancel", { handover: "none" });
    await s.owner.as.mutation(api.applications.cancelApplication, {
      orgId: s.orgId, applicationId, idempotencyKey: "s1229-cancel",
    });
    expect(await balances(s)).toEqual({ "1100": P, "2100": -P });
    expect((await s.t.run((ctx) => ctx.db.get(depositId)))?.status).toBe("HELD");
  });
});
