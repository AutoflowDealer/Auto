/**
 * SCRUM-1206 delivery step 4.1: the first refusals of closing a deal (`applications.finalizeDeal`) as ordered entries
 * the command and a later query both read. Every message below is the text the command threw before the move.
 * Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { confirmCashNoCosts } from "../test-utils/cashCloseoutFixture";
import { registerHandover,registerRateLimiter } from "../test-utils/convexTest";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import { runDeal, seedDealershipWith } from "../test-utils/financedConsignedSettlementHarness";
import { payForwardAsOwner, readyDeal, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { payThenFinalize, readyManualDeal, registerConvexModules, seedDealership, CASES } from "../test-utils/manualFinanceHarness";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { closeWorkflowRefusals } from "./domains/deal/closeRefusals";
import { executeFinalizeDeal } from "./domains/deal/finalizeDeal";
import schema from "./schema";
import * as depositGuards from "./utils/depositRequestGuards";
import * as cheques from "./utils/fcCheque";
import { requireTenantAuth } from "./utils/tenancy";

vi.mock("./rateLimit", () => ({
  rateLimiter: {
    limit: vi.fn().mockResolvedValue({ ok: true }),
    check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
  },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
registerConvexModules(MODULES);
const PERMS = ["view:sales", "create:sales", "view:finance_applications", "view:vehicles"];
const ALL_TABLES = Object.keys(schema.tables);

const NOT_APPROVED = "Application must be APPROVED before finalizing";
const RETIRED = {
  code: "DEAL_MODE_RETIRED",
  message: "Lease and in-house instalment deals are no longer offered. Choose cash or a finance company.",
};
const WAITING =
  "A deposit request is still waiting on this deal, so you cannot finalize the deal yet. Ask a manager or accountant to confirm receipt, reject the request, or have the requester withdraw it.";
const NO_HANDOVER = "Register the vehicle handover to the customer before finalizing the deal.";
const NO_EXPECTED_PAYMENT = "Register how and when the payment is expected before finalizing the deal.";
const CHEQUE_GONE =
  "The registered cheque is no longer live. Correct the expected payment and register the cheque again before finalizing the deal.";
const CHEQUE_TWICE =
  "This deal has more than one live finance-company cheque. Resolve the duplicate before finalizing the deal.";
const NO_APPROVED_AMOUNT =
  "The finance company's approved purchase amount is not recorded on this deal. Record it before finalizing.";
const NO_FUNDING_SPLIT =
  "This deal's funding split could not be calculated. Resolve the reconciliation note on it before finalizing.";
const DOCUMENTS = "Required finance documents must be verified or waived before approval: Salary letter";

/** A financed deal that closes once its forward is paid; every test breaks it from there. */
async function deal(tag: string) {
  const s = await seedFinancedDealership(tag, {
    modules: MODULES, ownerPerms: PERMS, label: "S1206c", vinPrefix: "VIN1206C",
    actors: { viewer: ["view:sales", "view:finance_applications"] },
  });
  registerRateLimiter(s.t);
  const { applicationId, quoteId } = await readyDeal(s);
  return { s, t: s.t, orgId: s.orgId, applicationId, quoteId };
}
type Deal = Awaited<ReturnType<typeof deal>>;

const patch = (d: Deal, fields: Record<string, unknown>) => d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));
const finalize = (d: Deal, idempotencyKey: string = crypto.randomUUID(), as = d.s.owner.as) =>
  as.mutation(api.applications.finalizeDeal, { orgId: d.orgId, applicationId: d.applicationId, idempotencyKey });

const addRequest = (d: Deal) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    await ctx.db.insert("depositRequests", {
      orgId: d.orgId, quoteId: d.quoteId, customerId: app.customerId, vehicleId: app.vehicleId, amount: 1,
      amountMinor: 1_000, currency: "JOD", status: "PENDING", requestedBy: app.salespersonId,
      requestedAt: Date.now(), idempotencyKey: "s1206-close-request",
    });
  });

const addLiveCheques = (d: Deal, count: number) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    for (let n = 0; n < count; n += 1) {
      await ctx.db.insert("postDatedCheques", {
        orgId: d.orgId, customerId: app.customerId, applicationId: d.applicationId, bank: "Arab Bank",
        chequeNumber: `S1206-${n}`, chequeDate: Date.now(), amount: 5, status: "HELD",
        createdBy: d.s.owner.userId, createdAt: Date.now(), updatedAt: Date.now(),
      });
    }
  });

const requireSalaryLetter = (d: Deal) =>
  d.t.run((ctx) =>
    ctx.db.insert("companyDocumentRules", { orgId: d.orgId, documentName: "Salary letter", isRequired: true }),
  );

/** Every entry, read past the first as the later query will. */
async function entries(t: Deal["t"], applicationId: Id<"financeApplications">) {
  return await t.run(async (ctx) => {
    const read = [];
    for await (const { code, error } of closeWorkflowRefusals(ctx, (await ctx.db.get(applicationId))!)) {
      read.push({ code, data: error.data });
    }
    return read;
  });
}

/** The error data a call refuses with, or `"ACCEPTED"`. */
async function thrownBy(call: Promise<unknown>): Promise<unknown> {
  try {
    await call;
  } catch (error) {
    return (error as { data?: unknown }).data;
  }
  return "ACCEPTED";
}

/** The command throws `data` and no table changes. */
async function expectRefused(d: Deal, data: unknown) {
  const before = await dbSnapshot(d.t, ALL_TABLES);
  expect(await thrownBy(finalize(d))).toEqual(data);
  expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
}

type Fault = { name: string; code: string; data: unknown; apply: (d: Deal) => Promise<unknown> };
const FAULTS: Fault[] = [
  { name: "not approved", code: "NOT_APPROVED", data: NOT_APPROVED, apply: (d) => patch(d, { status: "UNDER_REVIEW" }) },
  { name: "a retired mode", code: "DEAL_MODE_RETIRED", data: RETIRED, apply: (d) => patch(d, { quoteModeAtSubmission: "LEASE" }) },
  { name: "a waiting deposit request", code: "DEPOSIT_REQUEST_WAITING", data: WAITING, apply: addRequest },
  { name: "no handover", code: "HANDOVER_NOT_REGISTERED", data: NO_HANDOVER, apply: (d) => patch(d, { vehicleHandoverAt: undefined }) },
  { name: "no expected method", code: "EXPECTED_PAYMENT_NOT_REGISTERED", data: NO_EXPECTED_PAYMENT, apply: (d) => patch(d, { expectedPaymentMethod: undefined }) },
  { name: "no expected date", code: "EXPECTED_PAYMENT_NOT_REGISTERED", data: NO_EXPECTED_PAYMENT, apply: (d) => patch(d, { expectedPaymentDate: undefined }) },
  { name: "a cheque method with no live cheque", code: "CHEQUE_NOT_LIVE", data: CHEQUE_GONE, apply: (d) => patch(d, { expectedPaymentMethod: "CHEQUE" }) },
  {
    name: "two live cheques", code: "CHEQUE_DUPLICATED", data: CHEQUE_TWICE,
    apply: async (d) => { await patch(d, { expectedPaymentMethod: "CHEQUE" }); await addLiveCheques(d, 2); },
  },
  { name: "no approved amount", code: "DEALER_ECONOMICS_NOT_READY", data: NO_APPROVED_AMOUNT, apply: (d) => patch(d, { approvedDealerPurchaseAmountMinor: undefined }) },
  { name: "an incomplete funding split", code: "DEALER_ECONOMICS_NOT_READY", data: NO_FUNDING_SPLIT, apply: (d) => patch(d, { financeCompanyFundedPortionMinor: undefined }) },
];

/** A deal that closes, with one fault. */
async function faulted(tag: string, apply: Fault["apply"]) {
  const d = await deal(tag.replaceAll(" ", "_"));
  await payForwardAsOwner(d.s, d.applicationId);
  await apply(d);
  return d;
}

describe("one fault", () => {
  test.each(FAULTS)("the command refuses and writes nothing: $name", async ({ name, data, apply }) => {
    await expectRefused(await faulted(name, apply), data);
  });

  test.each(FAULTS)("the list holds that error alone: $name", async ({ name, code, data, apply }) => {
    const d = await faulted(name, apply);
    expect(await entries(d.t, d.applicationId)).toEqual([{ code, data }]);
  });
});

describe("order", () => {
  const breakAll = async (d: Deal) => {
    await patch(d, {
      quoteModeAtSubmission: "LEASE", vehicleHandoverAt: undefined, expectedPaymentDate: undefined,
      expectedPaymentMethod: "CHEQUE", financeCompanyFundedPortionMinor: undefined,
    });
    await addRequest(d);
  };

  /** Each refusal the command meets once the earlier faults are mended, one at a time. */
  test("the command refuses in this order", async () => {
    const d = await deal("commandorder");
    await payForwardAsOwner(d.s, d.applicationId);
    const app = (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!;
    await breakAll(d);
    await patch(d, { status: "UNDER_REVIEW" });
    await expectRefused(d, NOT_APPROVED);
    await patch(d, { status: "APPROVED" });
    await expectRefused(d, RETIRED);
    await patch(d, { quoteModeAtSubmission: app.quoteModeAtSubmission });
    await expectRefused(d, WAITING);
    await d.t.run(async (ctx) => {
      for (const row of await ctx.db.query("depositRequests").collect()) await ctx.db.delete(row._id);
    });
    await expectRefused(d, NO_HANDOVER);
    await patch(d, { vehicleHandoverAt: app.vehicleHandoverAt });
    await expectRefused(d, NO_EXPECTED_PAYMENT);
    await patch(d, { expectedPaymentDate: app.expectedPaymentDate });
    await expectRefused(d, CHEQUE_GONE);
    await patch(d, { expectedPaymentMethod: app.expectedPaymentMethod });
    await expectRefused(d, NO_FUNDING_SPLIT);
  });

  test("several faults are all listed, in that order", async () => {
    const d = await deal("several");
    await breakAll(d);
    expect((await entries(d.t, d.applicationId)).map((e) => e.code)).toEqual([
      "DEAL_MODE_RETIRED", "DEPOSIT_REQUEST_WAITING", "HANDOVER_NOT_REGISTERED",
      "EXPECTED_PAYMENT_NOT_REGISTERED", "CHEQUE_NOT_LIVE", "DEALER_ECONOMICS_NOT_READY",
    ]);
  });

  test("a deal that is not approved gets that entry only", async () => {
    const d = await deal("notapprovedall");
    await breakAll(d);
    await patch(d, { status: "UNDER_REVIEW" });
    expect(await entries(d.t, d.applicationId)).toEqual([{ code: "NOT_APPROVED", data: NOT_APPROVED }]);
  });

  test("one of these comes before an unreadable currency and missing documents", async () => {
    const d = await deal("neighbours");
    await requireSalaryLetter(d);
    await expectRefused(d, DOCUMENTS);
    await patch(d, { economicsCurrency: "XXX" });
    const later = await thrownBy(finalize(d));
    expect(later).toMatchObject({ code: expect.any(String) });
    await patch(d, { financeCompanyFundedPortionMinor: undefined });
    await expectRefused(d, NO_FUNDING_SPLIT);
  });

  test("a permission refusal comes first", async () => {
    const d = await deal("permission");
    await breakAll(d);
    const before = await dbSnapshot(d.t, ALL_TABLES);
    expect(await thrownBy(finalize(d, "s1206-viewer", d.s.actors.viewer.as))).toEqual({
      code: "FORBIDDEN", message: "Forbidden: Missing required permissions: confirm:finance_disbursement",
    });
    expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
  });

  test("a replay and a closed deal return the sale without asking the list", async () => {
    const d = await deal("closed");
    await payForwardAsOwner(d.s, d.applicationId);
    const saleId = await finalize(d, "s1206-close");
    await patch(d, { vehicleHandoverAt: undefined, expectedPaymentDate: undefined });
    const requests = vi.spyOn(depositGuards, "assertNoPendingDepositRequest");
    try {
      expect(await finalize(d, "s1206-again")).toBe(saleId);
      await patch(d, { status: "UNDER_REVIEW", finalizedSaleId: undefined });
      expect(await finalize(d, "s1206-close")).toBe(saleId);
      expect(requests).not.toHaveBeenCalled();
    } finally {
      requests.mockRestore();
    }
  });
});

describe("accepted closes", () => {
  const expectClosed = async (t: Deal["t"], applicationId: Id<"financeApplications">) =>
    expect((await t.run((ctx) => ctx.db.get(applicationId)))!.status).toBe("CLOSED");

  test("through the showroom", async () => {
    const d = await deal("through");
    await payForwardAsOwner(d.s, d.applicationId);
    expect(await entries(d.t, d.applicationId)).toEqual([]);
    await finalize(d);
    await expectClosed(d.t, d.applicationId);
  });

  test("a cash deal", async () => {
    const s = await seedCashApplicationDeal("s1206closecash", MODULES, { depositJod: 20000 });
    registerRateLimiter(s.t);
    const { orgId, applicationId } = s;
    await registerHandover(s.owner.as, api, orgId, applicationId);
    await s.owner.as.mutation(api.applications.registerExpectedPayment, {
      orgId, applicationId, method: "BANK_TRANSFER", expectedDate: Date.now(),
    });
    await confirmCashNoCosts({ salesperson: s.salesperson.as, approver: s.approver.as, api, orgId, applicationId });
    expect(await entries(s.t as unknown as Deal["t"], applicationId)).toEqual([]);
    await s.owner.as.mutation(api.applications.finalizeDeal, { orgId, applicationId, idempotencyKey: "s1206-cash" });
    await expectClosed(s.t as unknown as Deal["t"], applicationId);
  });

  test("direct payment to the supplier", async () => {
    const s = await seedDealershipWith(MODULES, "s1206closedirect");
    let listed: unknown;
    const { applicationId } = await runDeal(s, {
      route: "DIRECT_TO_SUPPLIER",
      beforeFinalize: async (id) => { listed = await entries(s.t as unknown as Deal["t"], id); },
    });
    expect(listed).toEqual([]);
    await expectClosed(s.t as unknown as Deal["t"], applicationId);
  });

  test("a manual finance company", async () => {
    const s = await seedDealership("s1206closemanual");
    const { applicationId } = await readyManualDeal(s, CASES[0]);
    expect(await entries(s.t as unknown as Deal["t"], applicationId)).toEqual([]);
    await payThenFinalize(s, applicationId);
    await expectClosed(s.t as unknown as Deal["t"], applicationId);
  });
});

describe("a plain error inside a guard is not a refusal", () => {
  const failing = () => new Error("index unavailable");
  const GUARDS = [
    {
      name: "the deposit requests", fields: {},
      spy: () => vi.spyOn(depositGuards, "assertNoPendingDepositRequest").mockRejectedValue(failing()),
    },
    {
      name: "the cheques", fields: { expectedPaymentMethod: "CHEQUE" },
      spy: () => vi.spyOn(cheques, "liveChequesForApplication").mockRejectedValue(failing()),
    },
  ];

  test.each(GUARDS)("the command fails on $name and writes nothing", async ({ fields, spy }) => {
    const d = await deal("plaincommand");
    await patch(d, fields);
    const before = await dbSnapshot(d.t, ALL_TABLES);
    const guard = spy();
    try {
      await expect(finalize(d)).rejects.toThrow("index unavailable");
    } finally {
      guard.mockRestore();
    }
    expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
  });

  test.each(GUARDS)("the list fails on $name", async ({ fields, spy }) => {
    const d = await deal("plainlist");
    await patch(d, fields);
    const guard = spy();
    try {
      await expect(entries(d.t, d.applicationId)).rejects.toThrow("index unavailable");
    } finally {
      guard.mockRestore();
    }
  });
});

/** The reads of the command after its door, in order, as `get <table>` / `query <table>`. */
async function readsOf(d: Deal) {
  return await d.s.owner.as.run(async (ctx) => {
    const reads: string[] = [];
    const db = new Proxy(ctx.db, {
      get(target, property) {
        const member: unknown = Reflect.get(target, property);
        if (typeof member !== "function") return member;
        return (...args: unknown[]) => {
          if (property === "get") reads.push(`get ${String(args.at(-1)).replace(/^\d+/, "")}`);
          if (property === "query") reads.push(`query ${String(args[0])}`);
          return Reflect.apply(member, target, args);
        };
      },
    });
    const auth = await requireTenantAuth(ctx, d.orgId);
    await expect(
      executeFinalizeDeal(
        { ...ctx, db } as unknown as MutationCtx,
        { orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: "s1206-reads" },
        auth,
        true,
      ),
    ).rejects.toThrow();
    return reads;
  });
}

describe("a refused command reads what it read before the move", () => {
  const APP = "get financeApplications";
  const REQUESTS = "query depositRequests";
  test.each([
    ["not approved", [APP]],
    ["a retired mode", [APP]],
    ["a waiting deposit request", [APP, REQUESTS]],
    ["no handover", [APP, REQUESTS]],
    ["no expected method", [APP, REQUESTS]],
    ["a cheque method with no live cheque", [APP, REQUESTS, "query postDatedCheques"]],
    ["an incomplete funding split", [APP, REQUESTS]],
  ] as const)("%s", async (name, expected) => {
    const d = await deal(`reads_${name.replaceAll(" ", "_")}`);
    await FAULTS.find((f) => f.name === name)!.apply(d);
    expect(await readsOf(d)).toEqual(expected);
  });

  test("a legacy deal with no recorded mode reads its quote first", async () => {
    const d = await deal("reads_legacy");
    await patch(d, { quoteModeAtSubmission: undefined, vehicleHandoverAt: undefined });
    expect(await readsOf(d)).toEqual([APP, "get quotes", REQUESTS]);
  });
});
