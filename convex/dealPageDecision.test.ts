/**
 * SCRUM-1206 delivery step 2: `dealPage.decision` offers the handover if and only if `registerVehicleHandover` would
 * accept it from the same person, and tells nobody a fact they may not read today. ADR
 * `docs/adr/2026-12-22-scrum1206-server-decides-the-deal-step.md`.
 * Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { convexTestWithComponents } from "../test-utils/convexTest";
import {
  finalizeAsOwner, finalizeThenTakeForwardBack, G, H, insertReceiptBank, newApplication, readyDeal,
  seedFinancedDealership,
} from "../test-utils/financedDealFixture";
import { legacyFinancingMinor } from "../test-utils/legacyFinancing";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { economicsStamp } from "./domains/deal/handover";
import { handoverFitnessRefusals, handoverMoneyRefusals } from "./domains/deal/handoverRefusals";

// Cancelling from the sale side is rate limited, and the limiter is a component this harness does not register.
vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
const PERMS = [
  "create:sales", "view:sales", "edit:sales", "view:vehicles", "create:vehicles", "edit:vehicles",
  "view:customers", "create:customers", "approve:requests", "view:finance_applications",
  "create:finance_application", "review:finance_application", "approve:finance_application",
  "manage:supplier_settlement", "cancel:closed_deal", "confirm:finance_disbursement", "verify:finance_documents",
  "register:vehicle_handover", "register:expected_payment", "manage:finance", "view:finance", "view:commissions",
  "manage:commissions", "view:reports", "manage:settings", "view:cost_price",
];
/** The approval-excess fixture of SCRUM-613: F + P exceeds A by 240,000. */
const A = 12_500_000;
const F = 11_000_000;
const P = 1_740_000;

type T = ReturnType<typeof convexTestWithComponents>;
type Actor = ReturnType<T["withIdentity"]>;
/** `user` rows carry no org, so each deal names its own org and application and who may approve it. */
interface Deal {
  t: T;
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  owner: Actor;
}

let actorCounter = 0;
async function addActor(t: T, orgId: Id<"organizations">, permissions: string[]) {
  const name = `actor${++actorCounter}`;
  const userId = await t.run((ctx) => ctx.db.insert("users", { clerkId: name, email: `${name}@example.com`, name }));
  const roleId = await t.run((ctx) => ctx.db.insert("roles", { orgId, name: name.toUpperCase(), permissions }));
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  return { userId, as: t.withIdentity({ subject: name, clerkId: name }) };
}

const seed = (tag: string, sourced = false) =>
  seedFinancedDealership(tag, { modules: MODULES, ownerPerms: PERMS, label: "S1206Q", vinPrefix: "VIN1206Q", actors: {}, sourced });
const dealOf = (s: Awaited<ReturnType<typeof seed>>, applicationId: Id<"financeApplications">): Deal => ({
  t: s.t as unknown as T, orgId: s.orgId, applicationId, owner: s.owner.as as unknown as Actor,
});

async function approvedDeal(tag: string, o: { firstPaymentMinor?: number; directToSupplier?: boolean } = {}) {
  const s = await seed(tag, o.directToSupplier);
  const { applicationId } = await newApplication(s, { firstPaymentMinor: o.firstPaymentMinor });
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
  return dealOf(s, applicationId);
}

/** An approval above the approved value on a consigned car, which the close cannot post (SCRUM-1202). */
async function unpostableExcessDeal(tag: string) {
  const s = await seed(tag, true);
  const quoteId = await s.owner.as.mutation(api.quotes.saveQuote, {
    orgId: s.orgId, customerId: s.customerId, vehicleId: s.vehicleId, mode: "CONFIGURED_FINANCE_COMPANY",
    companyId: s.companyId, customerEligibilityStatusIds: [s.customerStatusId],
    vehiclePrice: A / 1000, downPayment: P / 1000, totalFinancedAmount: (A - P) / 1000, termMonths: 48,
  });
  await s.owner.as.mutation(api.deposits.create, {
    orgId: s.orgId, quoteId, amount: P / 1000, method: "CASH", idempotencyKey: `s1206q-deposit-${tag}`,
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
  return dealOf(s, applicationId);
}

async function cashDeal(tag: string, depositJod?: number): Promise<Deal> {
  const s = await seedCashApplicationDeal(tag, MODULES, { depositJod });
  return { t: s.t, orgId: s.orgId, applicationId: s.applicationId, owner: s.owner.as };
}

const patch = (d: Deal, fields: Record<string, unknown>) => d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));
const appOf = async (d: Deal) => (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!;

const addDepositRequest = (d: Deal) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    await ctx.db.insert("depositRequests", {
      orgId: d.orgId, quoteId: app.quoteId, customerId: app.customerId, vehicleId: app.vehicleId, amount: 1,
      amountMinor: 1_000, currency: "JOD", status: "PENDING", requestedBy: app.salespersonId,
      requestedAt: Date.now(), idempotencyKey: "s1206q-request",
    });
  });

async function handedOverDeal(tag: string) {
  const s = await seed(tag);
  const { applicationId } = await readyDeal(s);
  return { s, deal: dealOf(s, applicationId) };
}
async function closedDeal(tag: string) {
  const { s, deal } = await handedOverDeal(tag);
  await finalizeAsOwner(s, deal.applicationId);
  return { s, deal };
}
async function disbursedDeal(tag: string) {
  const { s, deal } = await closedDeal(tag);
  await s.owner.as.mutation(api.applications.confirmDisbursement, {
    orgId: s.orgId, applicationId: deal.applicationId, disbursedAmountMinor: G,
    idempotencyKey: `s1206q-disburse-${tag}`, bankAccountId: await insertReceiptBank(s),
  });
  return { s, deal };
}

const decide = (d: Deal, as: Actor = d.owner) =>
  as.query(api.dealPage.decision, { orgId: d.orgId, applicationId: d.applicationId, asOfDay: "2026-12-22" });

/** The error data the command refuses with for this person, or `"ACCEPTED"`. */
async function commandOutcome(d: Deal, as: Actor): Promise<unknown> {
  try {
    await as.mutation(api.applications.registerVehicleHandover, {
      orgId: d.orgId, applicationId: d.applicationId, economicsStamp: economicsStamp(await appOf(d)),
    });
  } catch (error) {
    return (error as { data?: unknown }).data;
  }
  return "ACCEPTED";
}

/** The error data of the first refusal the command would reach, from the command's own checks. */
const firstRefusalData = (d: Deal) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    const unfit = await handoverFitnessRefusals(app).next();
    if (!unfit.done) return unfit.value.error.data;
    const unpaid = await handoverMoneyRefusals(ctx, { orgId: d.orgId, app, now: Date.now() }).next();
    return unpaid.done ? null : unpaid.value.error.data;
  });

interface Fixture {
  name: string;
  build: (tag: string) => Promise<Deal>;
  /** The blockers a permitted person is told, or `null` when the handover is not the step the page answers. */
  blockers: string[] | null;
  /**
   * The one documented case where the query is stricter than the command (ADR): the command accepts although it cannot
   * work out whether cash is owed, and the page says it cannot check. SCRUM-1214 closes the command's side.
   */
  cashUndecidable?: true;
}

/** A cash deal owing its whole price, then made impossible to work out. */
const undecidableCash = (break_: (d: Deal, app: Awaited<ReturnType<typeof appOf>>) => Promise<unknown>) =>
  async (tag: string) => {
    const d = await cashDeal(tag);
    await break_(d, await appOf(d));
    return d;
  };
/** The row as written before the mode was recorded: inserted directly, not through any command. */
async function withoutRecordedMode(d: Deal): Promise<Deal> {
  const applicationId = await d.t.run(async (ctx) => {
    const { _id, _creationTime, quoteModeAtSubmission: _mode, ...row } = (await ctx.db.get(d.applicationId))!;
    await ctx.db.delete(_id);
    return await ctx.db.insert("financeApplications", row);
  });
  return { ...d, applicationId };
}
const dropQuote = async (d: Deal) => {
  const app = await appOf(d);
  await d.t.run((ctx) => ctx.db.delete(app.quoteId));
};

/** No public command leaves these states today, so each is written directly. */
const UNDECIDABLE: Fixture[] = [
  {
    name: "cash terms unreadable without the quote",
    build: undecidableCash((d, app) => d.t.run((ctx) => ctx.db.delete(app.quoteId))),
  },
  {
    name: "cash terms unreadable without the vehicle",
    build: undecidableCash((d, app) => d.t.run((ctx) => ctx.db.delete(app.vehicleId))),
  },
  {
    name: "a deposit larger than the bill",
    build: async (tag: string) => {
      const d = await cashDeal(tag, 5_000);
      const app = await appOf(d);
      // The deposit command refuses more than the price, so the price is lowered under the deposit instead.
      await d.t.run((ctx) => ctx.db.patch(app.quoteId, { vehiclePrice: 1_000 }));
      return d;
    },
  },
  {
    name: "no recorded mode and no quote",
    build: async (tag: string) => {
      const d = await withoutRecordedMode(await approvedDeal(tag));
      await dropQuote(d);
      return d;
    },
  },
].map((fixture) => ({ ...fixture, blockers: [], cashUndecidable: true as const }));

const FIXTURES: Fixture[] = [
  { name: "clear financed", build: (tag) => approvedDeal(tag), blockers: [] },
  { name: "clear cash", build: (tag) => cashDeal(tag, 20_000), blockers: [] },
  {
    name: "waiting deposit request",
    build: async (tag) => { const d = await approvedDeal(tag); await addDepositRequest(d); return d; },
    blockers: ["DEPOSIT_REQUEST_WAITING"],
  },
  {
    name: "first payment missing",
    build: (tag) => approvedDeal(tag, { firstPaymentMinor: H }),
    blockers: ["FIRST_PAYMENT_PROOF_MISSING"],
  },
  { name: "unapproved cash balance", build: (tag) => cashDeal(tag), blockers: ["CASH_HANDOVER_BALANCE_UNAPPROVED"] },
  { name: "unpostable excess", build: unpostableExcessDeal, blockers: ["HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"] },
  {
    name: "two faults together",
    build: async (tag) => { const d = await cashDeal(tag); await addDepositRequest(d); return d; },
    blockers: ["DEPOSIT_REQUEST_WAITING", "CASH_HANDOVER_BALANCE_UNAPPROVED"],
  },
  {
    name: "a fault in each group",
    build: async (tag) => {
      const d = await approvedDeal(tag);
      await addDepositRequest(d);
      await patch(d, {
        financeCompanyFundedPortionMinor: undefined, approvedPurchaseBasis: "APPRAISAL", appraisalStatus: "COMPLETED",
      });
      return d;
    },
    blockers: ["DEALER_ECONOMICS_NOT_READY"],
  },
  ...UNDECIDABLE,
  {
    name: "awaiting the credit decision",
    build: async (tag) => {
      const s = await seed(tag);
      const { applicationId } = await newApplication(s);
      await s.owner.as.mutation(api.applications.updateStatus, { orgId: s.orgId, applicationId, status: "UNDER_REVIEW" });
      return dealOf(s, applicationId);
    },
    blockers: null,
  },
  { name: "delivered", build: async (tag) => (await handedOverDeal(tag)).deal, blockers: null },
  { name: "closed and still owed", build: async (tag) => (await closedDeal(tag)).deal, blockers: null },
  {
    name: "cancelled",
    build: async (tag) => {
      const d = await approvedDeal(tag);
      await d.owner.mutation(api.applications.cancelApplication, {
        orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: `s1206q-cancel-${d.applicationId}`,
      });
      return d;
    },
    blockers: null,
  },
  {
    name: "legacy row without a quote mode",
    build: async (tag) => withoutRecordedMode(await approvedDeal(tag)),
    blockers: [],
  },
  {
    // The recorded mode says it is not cash, so the missing quote leaves nothing unanswered.
    name: "financed with the quote gone",
    build: async (tag) => { const d = await approvedDeal(tag); await dropQuote(d); return d; },
    blockers: [],
  },
];

const ACTORS = [
  { actor: "a permitted person", permissions: ["view:sales", "register:vehicle_handover"], own: false, permitted: true },
  { actor: "the deal's own salesperson", permissions: ["view:sales", "register:vehicle_handover"], own: true, permitted: true },
  { actor: "a person without the permission", permissions: ["view:sales"], own: false, permitted: false },
];

describe("the handover is offered exactly when the command accepts it", () => {
  describe.each(FIXTURES)("$name", ({ name, build, blockers, cashUndecidable }) => {
    test.each(ACTORS)("$actor", async ({ actor, permissions, own, permitted }) => {
      const d = await build(`${name} ${actor}`.replace(/[^a-z]/gi, ""));
      const person = await addActor(d.t, d.orgId, permissions);
      if (own) await patch(d, { salespersonId: person.userId });
      const answer = (await decide(d, person.as))!;
      if (cashUndecidable) {
        const unchecked = { kind: "UNKNOWN", action: "HAND_OVER", reason: null, waitingOn: null, since: null };
        expect(answer.now).toEqual(permitted ? unchecked : GENERIC_WAIT);
        expect(answer.blockers).toEqual([]);
        const accepted = (await commandOutcome(d, person.as)) === "ACCEPTED";
        expect(accepted).toBe(permitted);
        return;
      }
      expect(answer.now.kind).not.toBe("UNKNOWN");
      const expectedData = blockers?.length ? await firstRefusalData(d) : null;

      const outcome = await commandOutcome(d, person.as);
      expect(answer.now.kind === "DO").toBe(outcome === "ACCEPTED");

      if (blockers === null) {
        expect(answer.now).toMatchObject({ kind: "NOT_COVERED", action: null, waitingOn: null });
        expect(answer.blockers).toEqual([]);
        return;
      }
      expect(answer.now.action).toBe("HAND_OVER");
      if (!permitted) return;
      expect(answer.blockers).toEqual(blockers);
      expect(answer.now.kind).toBe(blockers.length === 0 ? "DO" : "WAIT");
      if (blockers.length > 0) expect(outcome).toEqual(expectedData);
    });

    test("another organisation gets nothing and may do nothing", async () => {
      const d = await build(`${name} outsider`.replace(/[^a-z]/gi, ""));
      const otherOrgId = await d.t.run((ctx) => ctx.db.insert("organizations", { name: "Other", createdAt: Date.now() }));
      const outsider = await addActor(d.t, otherOrgId, ["view:sales", "register:vehicle_handover"]);
      await expect(decide(d, outsider.as)).rejects.toThrow(/not a member/);
      expect(await commandOutcome(d, outsider.as)).not.toBe("ACCEPTED");
      expect(await decide({ ...d, orgId: otherOrgId }, outsider.as)).toBeNull();
      expect(await commandOutcome({ ...d, orgId: otherOrgId }, outsider.as)).toBe("Application not found");
    });
  });

  test("a person without view:sales is refused", async () => {
    const d = await approvedDeal("noread");
    const person = await addActor(d.t, d.orgId, ["register:vehicle_handover"]);
    await expect(decide(d, person.as)).rejects.toThrow(/view:sales/);
  });
});

const GENERIC_WAIT = { kind: "WAIT", action: "HAND_OVER", reason: null, waitingOn: "HANDOVER_STAFF", since: null };

describe("what a person without the permission is told", () => {
  const answerFor = async (d: Deal, permissions: string[]) =>
    (await decide(d, (await addActor(d.t, d.orgId, permissions)).as))!;

  interface Hidden {
    fact: string;
    ready: (tag: string) => Promise<Deal>;
    faulty: (tag: string) => Promise<Deal>;
    /** What someone who may hand over is told about the faulty deal, so no row passes by being fault-free. */
    told: { kind: "WAIT" | "UNKNOWN"; blockers: string[] };
  }
  const financed = (tag: string) => approvedDeal(tag);
  const wait = (code: string) => ({ kind: "WAIT" as const, blockers: [code] });
  const HIDDEN: Hidden[] = [
    {
      fact: "a waiting deposit request", ready: financed, told: wait("DEPOSIT_REQUEST_WAITING"),
      faulty: async (tag) => { const d = await approvedDeal(tag); await addDepositRequest(d); return d; },
    },
    {
      fact: "a refused first payment", ready: financed, told: wait("FIRST_PAYMENT_PROOF_MISSING"),
      faulty: (tag) => approvedDeal(tag, { firstPaymentMinor: H }),
    },
    {
      fact: "an unpostable excess", ready: financed, told: wait("HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"),
      faulty: unpostableExcessDeal,
    },
    {
      fact: "a missing funding split", ready: financed, told: wait("DEALER_ECONOMICS_NOT_READY"),
      faulty: async (tag) => {
        const d = await approvedDeal(tag);
        await patch(d, {
          financeCompanyFundedPortionMinor: undefined, approvedPurchaseBasis: "APPRAISAL", appraisalStatus: "COMPLETED",
        });
        return d;
      },
    },
    {
      fact: "an unpaid cash balance", told: wait("CASH_HANDOVER_BALANCE_UNAPPROVED"),
      ready: (tag) => cashDeal(tag, 20_000), faulty: (tag) => cashDeal(tag),
    },
    {
      fact: "unreadable evidence", ready: financed, told: { kind: "UNKNOWN", blockers: [] },
      faulty: async (tag) => {
        const d = await approvedDeal(tag, { firstPaymentMinor: H, directToSupplier: true });
        await d.t.run(async (ctx) => ctx.db.delete((await ctx.db.get(d.applicationId))!.quoteId));
        return d;
      },
    },
  ];
  const READERS = [
    ["view:sales"],
    ["view:sales", "view:finance", "view:finance_applications"],
  ];

  test.each(HIDDEN)("$fact changes nothing", async ({ fact, ready, faulty, told }) => {
    const tag = `hidden${fact}`.replace(/[^a-z]/gi, "");
    const clear = await ready(`${tag}ready`);
    const blocked = await faulty(`${tag}faulty`);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const permitted = (await decide(blocked))!;
    expect({ kind: permitted.now.kind, blockers: permitted.blockers }).toEqual(told);
    logged.mockClear();

    for (const permissions of READERS) {
      const expected = await answerFor(clear, permissions);
      expect(expected.now).toEqual(GENERIC_WAIT);
      expect(expected.blockers).toEqual([]);
      expect(await answerFor(blocked, permissions)).toEqual(expected);
    }
    // Nothing was evaluated for them, so nothing could fail.
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });
});

describe("mode, journey and failures", () => {
  const states = async (d: Deal) => (await decide(d))!.journey.map((entry) => `${entry.step}:${entry.state}`);

  test("the journey follows the rail and the recorded close", async () => {
    expect(await states(await approvedDeal("journeyopen"))).toEqual(
      ["APPROVAL:COMPLETE", "DELIVERY:CURRENT", "CLOSING:PENDING", "COLLECTION:PENDING"]);
    expect(await states((await handedOverDeal("journeyout")).deal)).toEqual(
      ["APPROVAL:COMPLETE", "DELIVERY:COMPLETE", "CLOSING:CURRENT", "COLLECTION:PENDING"]);
    expect(await states((await closedDeal("journeyclosed")).deal)).toEqual(
      ["APPROVAL:COMPLETE", "DELIVERY:COMPLETE", "CLOSING:COMPLETE", "COLLECTION:CURRENT"]);
  });

  test("closed is not finished while money is owed", async () => {
    expect((await decide((await closedDeal("owed")).deal))!.mode).toBe("ACTIVE");
  });

  test("finished once no stage is outstanding", async () => {
    const answer = (await decide((await disbursedDeal("done")).deal))!;
    expect(answer.mode).toBe("FINISHED");
    expect(answer.now.kind).toBe("NOT_COVERED");
    expect(answer.journey.map((entry) => entry.state)).toEqual(["COMPLETE", "COMPLETE", "COMPLETE", "COMPLETE"]);
  });

  test("an unwind in progress", async () => {
    const { s, deal } = await disbursedDeal("unwind");
    await s.owner.as.mutation(api.dealUnwind.startDealUnwind, {
      orgId: s.orgId, applicationId: deal.applicationId, reason: "Customer returned the car.",
      idempotencyKey: "s1206q-unwind",
    });
    expect((await decide(deal))!).toMatchObject({ mode: "UNWINDING", now: { kind: "NOT_COVERED" } });
  });

  test("paperwork required after the handover keeps delivery current on an active deal", async () => {
    const { s, deal } = await handedOverDeal("latepaper");
    await s.t.run((ctx) => ctx.db.insert("companyDocumentRules", {
      orgId: s.orgId, companyId: s.companyId, documentName: "Signed delivery note", isRequired: true,
    }));
    expect((await decide(deal))!.mode).toBe("ACTIVE");
    expect(await states(deal)).toContain("DELIVERY:CURRENT");
  });

  test("a finished unwind leaves the car shown as delivered", async () => {
    const { s, deal } = await disbursedDeal("unwound");
    const unwindId = await s.owner.as.mutation(api.dealUnwind.startDealUnwind, {
      orgId: s.orgId, applicationId: deal.applicationId, reason: "Customer returned the car.",
      idempotencyKey: "s1206q-unwound",
    });
    await s.owner.as.mutation(api.dealUnwind.recordDealUnwindForwardReturn, {
      orgId: s.orgId, unwindId, returnedAt: Date.now(), reference: "FC-RET-1", idempotencyKey: "s1206q-returned",
    });
    await s.owner.as.mutation(api.dealUnwind.finishDealUnwind, {
      orgId: s.orgId, unwindId, method: "BANK_TRANSFER", refundedAt: Date.now(), bankReference: "TRF-1206",
      creditNoteReference: "CN-1206", vehicleReturnedAt: Date.now(), vehicleReturnNote: "Returned to the lot.",
      customerPaymentDisposition: "RETAIN_CREDIT", idempotencyKey: "s1206q-finished",
    });
    await stoppedButDelivered(deal);
  });

  test("a cancelled deal is stopped", async () => {
    const d = await approvedDeal("stopped");
    await d.owner.mutation(api.applications.cancelApplication, {
        orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: `s1206q-cancel-${d.applicationId}`,
      });
    expect((await decide(d))!).toMatchObject({ mode: "STOPPED", now: { kind: "NOT_COVERED" } });
    expect(await states(d)).toContain("DELIVERY:STOPPED");
  });

  const stoppedButDelivered = async (d: Deal) => {
    expect((await decide(d))!).toMatchObject({ mode: "STOPPED", now: { kind: "NOT_COVERED" } });
    expect(await states(d)).toContain("DELIVERY:COMPLETE");
    expect(await commandOutcome(d, d.owner)).not.toBe("ACCEPTED");
  };

  test("a car that was handed over stays delivered when the deal is then cancelled", async () => {
    const { s, deal } = await handedOverDeal("canceldeal");
    // Closed, with the payment to the finance company taken back: a cancel is refused while it is on the books.
    await finalizeThenTakeForwardBack(s, deal.applicationId);
    await s.owner.as.mutation(api.applications.cancelApplication, {
      orgId: s.orgId, applicationId: deal.applicationId, idempotencyKey: "s1206q-closed-cancel",
    });
    await stoppedButDelivered(deal);
  });

  test("a sale cancelled on the sales side stops the deal, and the car stays delivered", async () => {
    const { s, deal } = await handedOverDeal("cancelsale");
    await finalizeThenTakeForwardBack(s, deal.applicationId);
    const saleId = (await appOf(deal)).finalizedSaleId!;
    const other = await addActor(deal.t, deal.orgId, PERMS);
    // The sales screen refuses a financed deal's sale today, so the cancelled row older records hold is written directly.
    await expect(
      other.as.mutation(api.sales.update, { orgId: deal.orgId, saleId, status: "CANCELLED" }),
    ).rejects.toThrow(/cancel this deal from the deal screen/);
    await deal.t.run((ctx) => ctx.db.patch(saleId, { status: "CANCELLED" }));
    await stoppedButDelivered(deal);
  });

  test("evidence that cannot be read is UNKNOWN, never ready, and is logged", async () => {
    const d = await approvedDeal("unknown", { firstPaymentMinor: H, directToSupplier: true });
    await d.t.run(async (ctx) => ctx.db.delete((await ctx.db.get(d.applicationId))!.quoteId));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = (await decide(d))!;
    expect(answer.now).toEqual({ kind: "UNKNOWN", action: "HAND_OVER", reason: null, waitingOn: null, since: null });
    expect(answer.blockers).toEqual([]);
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
    expect(await commandOutcome(d, d.owner)).not.toBe("ACCEPTED");
  });

  test("a cost line in another currency is UNKNOWN, not a capacity blocker", async () => {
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
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = (await decide(d))!;
    expect(answer.now).toEqual({ kind: "UNKNOWN", action: "HAND_OVER", reason: null, waitingOn: null, since: null });
    expect(answer.blockers).toEqual([]);
    logged.mockRestore();
    expect(await commandOutcome(d, d.owner)).toEqual(expect.stringContaining("recorded in USD"));
  });
});
