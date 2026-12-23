/**
 * SCRUM-1206 step 4.3: the last refusals before the close's first business write (the closing plan, the forward to the
 * finance company, the recognition date, the refund period), as ordered entries. Every message below is the text the
 * command threw before the move. Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { registerRateLimiter } from "../test-utils/convexTest";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import { payForwardAsOwner, readyDeal, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { finalizeReads, perTable } from "../test-utils/finalizeReads";
import { thrownBy } from "../test-utils/thrownBy";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { closeDealRefusals, closePlanRefusals, type CloseRefusal } from "./domains/deal/closeRefusals";
import { throwFirstRefusal } from "./domains/deal/refusals";
import schema from "./schema";
import * as forwards from "./utils/financeCompanyForward";

vi.mock("./rateLimit", () => ({
  rateLimiter: {
    limit: vi.fn().mockResolvedValue({ ok: true }),
    check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
  },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
const PERMS = ["view:sales", "create:sales", "view:finance_applications", "view:vehicles"];
const CLOSER = ["view:sales", "view:finance_applications", "confirm:finance_disbursement"];
const ALL_TABLES = Object.keys(schema.tables);
const DAY = 86_400_000;
const FUTURE = Date.now() + DAY / 24;

const NO_COSTS = {
  code: "COSTS_NONE",
  message:
    "No costs are itemized on this deal, so its accounting cannot be finalized. Record them, or a zero-cost line saying the dealership bore none, before finalizing.",
};
const NO_COSTS_WITHHELD = { code: "WITHHELD_COSTS_CLOSABLE", message: "Detail withheld: finance access is required to see it." };
const TWO_CARS =
  "This financed deal is attached to a quote covering more than one vehicle, so how much of the reservation deposit belongs to this car is a stored allocation rather than the whole deposit. Finalizing cannot determine the settlement safely. Split the deal, or allocate the deposit per vehicle first.";
const UNPAID = {
  code: "FORWARD_FINALIZE_UNPAID",
  message:
    "The deposit and contribution owed to the finance company have not been paid yet. A manager or accountant records the payment to the finance company before finalizing.",
};
const NOT_PAST = `This deal's recorded handover time (${FUTURE}) is not a real past instant, so the sale cannot be dated for recognition. Have the handover reviewed before finalizing.`;
const PERIOD_CLOSED =
  "The deposit's refund or forfeiture is dated today, and today has no open accounting period, so it cannot be recorded. Open or reopen the current period before finalizing.";

interface Deal {
  t: Awaited<ReturnType<typeof seedCashApplicationDeal>>["t"];
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  owner: Awaited<ReturnType<typeof seedCashApplicationDeal>>["owner"]["as"];
}

/** A financed deal that closes unless the forward is left unpaid. */
async function deal(tag: string, forward: "PAID" | "UNPAID" = "PAID") {
  const s = await seedFinancedDealership(tag.replaceAll(" ", "_"), {
    modules: MODULES, ownerPerms: PERMS, label: "S1206p", vinPrefix: "VIN1206P",
    actors: { closer: CLOSER, accountant: [...CLOSER, "view:finance"] },
  });
  registerRateLimiter(s.t);
  const { applicationId, quoteId } = await readyDeal(s);
  if (forward === "PAID") await payForwardAsOwner(s, applicationId);
  return {
    t: s.t as unknown as Deal["t"], orgId: s.orgId, applicationId, quoteId, vehicleId: s.vehicleId,
    owner: s.owner.as as unknown as Deal["owner"],
    closer: s.actors.closer.as as unknown as Deal["owner"],
    accountant: s.actors.accountant.as as unknown as Deal["owner"],
  };
}
type Financed = Awaited<ReturnType<typeof deal>>;

/**
 * A cash deal that refunds or forfeits its held quote deposit: opening deposits pay the invoice, the handover is in an
 * earlier open period, and today's period is as given.
 */
async function cashReleaseDeal(tag: string, today: "OPEN" | "CLOSED") {
  const s = await seedCashApplicationDeal(tag, MODULES);
  const handoverAt = Date.now() - 30 * DAY;
  const ids = { orgId: s.orgId, applicationId: s.applicationId };
  await s.t.run(async (ctx) => {
    for (const amount of [15_000, 5_000]) {
      await ctx.db.insert("deposits", {
        orgId: s.orgId, customerId: s.customerId, amount, amountMinor: amount * 1000, currency: "JOD", status: "HELD",
        holdActive: false, usesVehicleHoldRows: false, origin: "OPENING", openingDepositKind: "RESERVATION",
        createdBy: s.owner.userId, createdAt: Date.now(),
      });
    }
    await ctx.db.patch(s.depositId!, { createdBy: s.salesperson.userId });
    await ctx.db.patch(s.applicationId, {
      expectedPaymentDate: Date.now() + DAY, expectedPaymentMethod: "CASH", vehicleHandoverAt: Date.now(),
    });
  });
  const expectedVersion = await s.salesperson.as.mutation(api.cashDealCloseout.declareNoCosts, ids);
  await s.approver.as.mutation(api.cashDealCloseout.confirmNoCosts, { ...ids, expectedVersion });
  await s.t.run(async (ctx) => {
    await ctx.db.patch(s.applicationId, { vehicleHandoverAt: handoverAt });
    const later = (await ctx.db.query("accountingPeriods").first())!;
    await ctx.db.patch(later._id, { startDate: handoverAt + DAY, periodNumber: 2, status: today });
    await ctx.db.insert("accountingPeriods", {
      orgId: s.orgId, startDate: handoverAt - 10 * DAY, endDate: handoverAt + DAY - 1, fiscalYear: later.fiscalYear,
      periodNumber: 1, status: "OPEN", createdAt: Date.now(),
    });
  });
  return { t: s.t, ...ids, owner: s.owner.as, handoverAt };
}

const patch = (d: Pick<Deal, "t" | "applicationId">, fields: Record<string, unknown>) =>
  d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));
const noCosts = (d: Financed) =>
  d.t.run(async (ctx) => {
    for (const fee of await ctx.db.query("financeDealFees").collect()) await ctx.db.delete(fee._id);
  });
const twoCars = (d: Financed) =>
  d.t.run((ctx) =>
    ctx.db.patch(d.quoteId, { vehicleItems: [1, 2].map(() => ({ vehicleId: d.vehicleId, unitPrice: 6_250 })) }),
  );
const futureHandover = (d: Pick<Deal, "t" | "applicationId">) => patch(d, { vehicleHandoverAt: FUTURE });

type Refund = { treatment: "REFUND_TO_CUSTOMER"; refundMethod: "CASH" } | { treatment: "FORFEITED" };
const REFUND: Refund = { treatment: "REFUND_TO_CUSTOMER", refundMethod: "CASH" };

const finalize = (d: Deal, as = d.owner, depositResolution?: Refund) =>
  as.mutation(api.applications.finalizeDeal, {
    orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: crypto.randomUUID(), depositResolution,
  });

async function expectRefused(d: Deal, data: unknown, as = d.owner, depositResolution?: Refund) {
  const before = await dbSnapshot(d.t, ALL_TABLES);
  expect(await thrownBy(finalize(d, as, depositResolution))).toEqual(data);
  expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
}

/** Every plan entry and what the list hands back, judged as the command judges it. */
async function listed(
  d: Pick<Deal, "t" | "applicationId">,
  opts: { mayReadMoney?: boolean; depositTreatment?: string; now?: number } = {},
) {
  return await d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    const mayReadMoney = opts.mayReadMoney ?? true;
    const facts = await throwFirstRefusal(closeDealRefusals(ctx, { app, mayReadMoney }));
    const refusals = closePlanRefusals(ctx, {
      app, facts, depositTreatment: opts.depositTreatment, mayReadMoney, now: opts.now ?? Date.now(),
    });
    const entries: { code: CloseRefusal["code"]; data: unknown }[] = [];
    let step = await refusals.next();
    for (; !step.done; step = await refusals.next()) entries.push({ code: step.value.code, data: step.value.error.data });
    return { entries, facts: step.value };
  });
}

type Fault = {
  name: string; code: CloseRefusal["code"]; data: unknown; forward?: "UNPAID";
  apply: (d: Financed) => Promise<unknown>;
};
const FAULTS: Fault[] = [
  { name: "no costs", code: "COSTS_NONE", data: NO_COSTS, apply: noCosts },
  { name: "a quote for two cars", code: "CLOSING_PLAN_REFUSED", data: TWO_CARS, apply: twoCars },
  { name: "an unpaid forward", code: "FORWARD_NOT_SETTLED", data: UNPAID, forward: "UNPAID", apply: async () => {} },
  { name: "a handover in the future", code: "RECOGNITION_DATE_REFUSED", data: NOT_PAST, apply: futureHandover },
];

describe("one fault", () => {
  test.each(FAULTS)("the command refuses and writes nothing: $name", async ({ name, data, forward, apply }) => {
    const d = await deal(name, forward);
    await apply(d);
    await expectRefused(d, data);
  });

  test.each(FAULTS)("the list holds that error alone: $name", async ({ name, code, data, forward, apply }) => {
    const d = await deal(name, forward);
    await apply(d);
    expect((await listed(d)).entries).toEqual([{ code, data }]);
  });

  const RELEASES = [REFUND, { treatment: "FORFEITED" } as const];

  test.each(RELEASES)("the command refuses a $treatment with today's period closed", async (resolution) => {
    const d = await cashReleaseDeal(`period_${resolution.treatment}`, "CLOSED");
    await expectRefused(d, PERIOD_CLOSED, d.owner, resolution);
  });

  test.each(RELEASES)("the list holds that refusal for a $treatment only", async (resolution) => {
    const d = await cashReleaseDeal(`periodlist_${resolution.treatment}`, "CLOSED");
    const { entries, facts } = await listed(d, { depositTreatment: resolution.treatment });
    expect(entries).toEqual([{ code: "DEPOSIT_PERIOD_CLOSED", data: PERIOD_CLOSED }]);
    expect(facts).toBeNull();
    expect((await listed(d)).entries.map((e) => e.code)).not.toContain("DEPOSIT_PERIOD_CLOSED");
  });
});

describe("redaction", () => {
  test("only a finance reader is told which readiness check failed", async () => {
    const d = await deal("redact");
    await noCosts(d);
    await expectRefused(d, NO_COSTS_WITHHELD, d.closer);
    await expectRefused(d, NO_COSTS, d.accountant);
  });

  test("the entry itself is redacted", async () => {
    const d = await deal("redactentry");
    await noCosts(d);
    expect((await listed(d, { mayReadMoney: false })).entries).toEqual([
      { code: "WITHHELD_COSTS_CLOSABLE", data: NO_COSTS_WITHHELD },
    ]);
  });
});

/** An unpaid forward, a future handover and a quote for two cars at once. */
async function threeFaults(tag: string) {
  const d = await deal(tag, "UNPAID");
  await futureHandover(d);
  await twoCars(d);
  return d;
}
const oneCar = (d: Financed) => d.t.run((ctx) => ctx.db.patch(d.quoteId, { vehicleItems: undefined }));

describe("order", () => {
  test("the command speaks of the plan, then the forward, then the date", async () => {
    const d = await threeFaults("commandorder");
    await expectRefused(d, TWO_CARS);
    await oneCar(d);
    await expectRefused(d, UNPAID);
    await payForwardAsOwner({ t: d.t, orgId: d.orgId, owner: { as: d.owner } } as never, d.applicationId);
    await expectRefused(d, NOT_PAST);
  });

  test("the list stops at a plan it cannot derive and otherwise lists both", async () => {
    const d = await threeFaults("listorder");
    expect((await listed(d)).entries.map((e) => e.code)).toEqual(["CLOSING_PLAN_REFUSED"]);
    await oneCar(d);
    expect((await listed(d)).entries).toEqual([
      { code: "FORWARD_NOT_SETTLED", data: UNPAID }, { code: "RECOGNITION_DATE_REFUSED", data: NOT_PAST },
    ]);
  });

  test("the date is judged against the moment passed in", async () => {
    const d = await deal("now");
    const handover = (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!.vehicleHandoverAt!;
    expect((await listed(d, { now: handover - 1 })).entries.map((e) => e.code)).toEqual(["RECOGNITION_DATE_REFUSED"]);
  });
});

describe("what a clean list hands back", () => {
  test("a financed deal: the plan, not cash, dated at the handover", async () => {
    const d = await deal("facts");
    const app = (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!;
    const { entries, facts } = await listed(d);
    expect(entries).toEqual([]);
    expect(facts).toMatchObject({ cashSale: false, saleDate: app.vehicleHandoverAt, financedSalePlan: { version: 3 } });
  });

  test("a cash deal: no plan, cash, dated at the handover", async () => {
    const d = await cashReleaseDeal("cashfacts", "OPEN");
    const { entries, facts } = await listed(d, { depositTreatment: "REFUND_TO_CUSTOMER" });
    expect(entries).toEqual([]);
    expect(facts).toEqual({ financedSalePlan: undefined, cashSale: true, saleDate: d.handoverAt });
  });

  test("the cash deal then closes", async () => {
    const d = await cashReleaseDeal("cashcloses", "OPEN");
    await finalize(d, d.owner, REFUND);
    expect((await d.t.run((ctx) => ctx.db.get(d.applicationId)))!.status).toBe("CLOSED");
  });
});

describe("a plain error is not a refusal", () => {
  const forwardFails = () =>
    vi.spyOn(forwards, "deriveForwardState").mockRejectedValue(new Error("index unavailable"));

  test("the command fails on the forward's state and writes nothing", async () => {
    const d = await deal("plaincommand");
    const before = await dbSnapshot(d.t, ALL_TABLES);
    const guard = forwardFails();
    try {
      await expect(finalize(d)).rejects.toThrow("index unavailable");
    } finally {
      guard.mockRestore();
    }
    expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
  });

  test("the list fails on it too", async () => {
    const d = await deal("plainlist");
    const guard = forwardFails();
    try {
      await expect(listed(d)).rejects.toThrow("index unavailable");
    } finally {
      guard.mockRestore();
    }
  });
});

describe("the command reads what it read before the move", () => {
  test.each(FAULTS)("refused: $name", async ({ name, forward, apply }) => {
    const d = await deal(`reads_${name}`, forward);
    await apply(d);
    const { refused, reads } = await finalizeReads(d.owner, d);
    expect(refused).toBe(true);
    expect(perTable(reads)).toEqual(REFUSED_READS[name]);
  });

  test("accepted, cash with a refund", async () => {
    const d = await cashReleaseDeal("readscash", "OPEN");
    const { refused, reads } = await finalizeReads(d.owner, d, REFUND);
    expect(refused).toBe(false);
    expect(perTable(reads)).toEqual(CASH_ACCEPTED_READS);
  });
});

/** Measured on the base commit, before the checks moved. */
const TO_COSTS = {
  "get financeApplications": 1, "query depositRequests": 1, "query orgSettings": 1, "get vehicles": 1, "get quotes": 1,
  "query companyDocumentRules": 1, "query financeDealFees": 3, "query financeDealCustody": 1,
  "query customerFinanceCompanyPayments": 1, "query chartOfAccounts": 1, "query accountingPeriods": 1,
};
const TO_PLAN = { ...TO_COSTS, "get quotes": 2 };
const TO_FORWARD = { ...TO_PLAN, "query deposits": 1, "query depositApplications": 1, "query financeCompanyForwards": 1 };
const REFUSED_READS: Record<string, Record<string, number>> = {
  "no costs": TO_COSTS,
  "a quote for two cars": TO_PLAN,
  "an unpaid forward": TO_FORWARD,
  "a handover in the future": { ...TO_FORWARD, "query accountingEvents": 1, "query pendingAccountingEvents": 1 },
};
const CASH_ACCEPTED_READS: Record<string, number> = {
  "get financeApplications": 4, "query depositRequests": 2, "query orgSettings": 5, "get vehicles": 7, "get quotes": 5,
  "query companyDocumentRules": 1, "query financeDealFees": 3, "query financeDealCustody": 1, "query deposits": 9,
  "query depositVehicleHolds": 7, "query cashSaleBalanceApprovals": 7, "get customers": 5,
  "query customerFinanceCompanyPayments": 1, "query chartOfAccounts": 30, "query accountingPeriods": 11,
  "query commandIdempotency": 1, "query openingBalanceDrafts": 1, "query journalEntries": 1, "query memberships": 3,
  "query vehicleCommitmentClaims": 1, "query depositCancellationPendings": 2, "query commitmentRoots": 2,
  "query dealNumberCounters": 1, "query financeApplications": 2, "query sales": 1, "query commercialDeals": 1,
  "get sales": 1, "query expenses": 1, "get roles": 5, "get deposits": 3, "query financeCompanyForwardSlices": 1,
  "query financeCompanyForwards": 1, "query depositApplications": 5, "get organizations": 10,
  "query canonicalPayments": 3, "query pendingAccountingEvents": 4, "query accountingEvents": 12,
  "query accountBalanceSnapshots": 10, "query leads": 1, "query receivableDocuments": 1, "get canonicalPayments": 4,
  "get receivableDocuments": 5, "query paymentAllocations": 5, "query users": 1, "get users": 1,
  "query notificationPreferences": 1, "query mobilePushTokens": 1,
};
