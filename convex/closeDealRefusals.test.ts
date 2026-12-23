/**
 * SCRUM-1206 delivery step 4.2: the refusals of closing a deal between its own workflow and closing readiness, as
 * ordered entries the command and a later query both read. Every message below is the text the command threw before the
 * move. Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { registerRateLimiter } from "../test-utils/convexTest";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import { runDeal, seedDealershipWith } from "../test-utils/financedConsignedSettlementHarness";
import { payForwardAsOwner, readyDeal, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { CASES, readyManualDeal, registerConvexModules, seedDealership } from "../test-utils/manualFinanceHarness";
import { thrownBy } from "../test-utils/thrownBy";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { closeDealRefusals, closeWorkflowRefusals, type CloseRefusal } from "./domains/deal/closeRefusals";
import { executeFinalizeDeal } from "./domains/deal/finalizeDeal";
import schema from "./schema";
import * as activeDocuments from "./utils/activeApplicationDocuments";
import * as anchor from "./utils/quoteEconomicsAnchor";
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
const CLOSER = ["view:sales", "view:finance_applications", "confirm:finance_disbursement"];
const ALL_TABLES = Object.keys(schema.tables);

const UNSUPPORTED = {
  code: "READINESS_INPUTS_UNAVAILABLE",
  message:
    'This deal\'s economics are recorded in "XXX", which AutoFlow cannot use as a currency, so finalizing this deal would scale the amount by a guess or fail later with the deal already sealed. Restate the deal in a supported currency first.',
};
const DRIFTED_CURRENCY = {
  code: "READINESS_CURRENCY_DRIFT",
  params: { recordedCurrency: "USD", orgCurrency: "JOD" },
  message:
    "This deal's figures were recorded in USD, but the organization's currency is now JOD. A deal is finalized in the currency its figures were recorded in — restore the organization's currency to USD before finalizing it.",
};
const WITHHELD = { code: "WITHHELD_UNAVAILABLE", message: "Detail withheld: finance access is required to see it." };
const NO_ROUTE =
  "This car belongs to Amman Importer Co and the deal is financed, so who the finance company pays decides whether the dealership owes him his entitlement or holds a claim on him for its margin. Record the settlement route before finalizing.";
const NO_DIRECT_AMOUNT =
  "On this deal the finance company pays Amman Importer Co directly, so what it approved is the amount he actually receives — and the dealership's claim on him is measured from it. That approved purchase amount is not recorded on this deal. Record it before finalizing.";
const OTHER_PARTY = "Application quote does not match the application customer and vehicle.";
const OTHER_COMPANY = "Application finance company does not match the quote.";
const DRIFTED_QUOTE = {
  code: "QUOTE_ECONOMICS_DRIFTED",
  message:
    "The quotation's pricing no longer matches the pricing frozen on this finance application, so the deal cannot be finalized. Cancel the finance application and start again from a new quotation.",
};
const DOCUMENTS = "Required finance documents must be verified or waived before approval: Salary letter";
const NO_FUNDING_SPLIT =
  "This deal's funding split could not be calculated. Resolve the reconciliation note on it before finalizing.";
const NO_COSTS = {
  code: "COSTS_NONE",
  message:
    "No costs are itemized on this deal, so its accounting cannot be finalized. Record them, or a zero-cost line saying the dealership bore none, before finalizing.",
};

/** A financed deal that closes; every test breaks it from there. */
async function deal(tag: string) {
  const s = await seedFinancedDealership(tag.replaceAll(" ", "_"), {
    modules: MODULES, ownerPerms: PERMS, label: "S1206d", vinPrefix: "VIN1206D",
    actors: { closer: CLOSER, accountant: [...CLOSER, "view:finance"] },
  });
  registerRateLimiter(s.t);
  const { applicationId, quoteId } = await readyDeal(s);
  await payForwardAsOwner(s, applicationId);
  return { s, t: s.t, orgId: s.orgId, applicationId, quoteId };
}
type Deal = Awaited<ReturnType<typeof deal>>;

const patch = (d: Deal, fields: Record<string, unknown>) => d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));
const patchQuote = (d: Deal, fields: Record<string, unknown>) => d.t.run((ctx) => ctx.db.patch(d.quoteId, fields));
const consign = (d: Deal) =>
  d.t.run((ctx) => ctx.db.patch(d.s.vehicleId, { sourceType: "SOURCED", sourcedFromName: "Amman Importer Co" }));
/** A legacy direct-route deal with no quotation, so only the close asks for the approved amount. */
const directWithoutAmount = async (d: Deal) => {
  await consign(d);
  await patch(d, {
    supplierSettlementRoute: "DIRECT_TO_SUPPLIER", submittedQuotationMinor: undefined,
    approvedDealerPurchaseAmountMinor: undefined,
  });
};
const otherCustomer = (d: Deal) =>
  d.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: d.orgId, firstName: "Other", lastName: "Buyer" });
    await ctx.db.patch(d.quoteId, { customerId });
  });
const otherVehicle = (d: Deal) =>
  d.t.run(async (ctx) => {
    const { _id, _creationTime, ...car } = (await ctx.db.get(d.s.vehicleId))!;
    await ctx.db.patch(d.quoteId, { vehicleId: await ctx.db.insert("vehicles", { ...car, vin: `${car.vin}-2` }) });
  });
const otherCompany = (d: Deal) =>
  d.t.run(async (ctx) => {
    const { _id, _creationTime, ...company } = (await ctx.db.get(d.s.companyId))!;
    await ctx.db.patch(d.quoteId, { companyId: await ctx.db.insert("financeCompanies", { ...company, name: "Other" }) });
  });
const driftQuote = (d: Deal) => patchQuote(d, { vehiclePrice: 1 });
const requireSalaryLetter = (d: Deal) =>
  d.t.run((ctx) =>
    ctx.db.insert("companyDocumentRules", { orgId: d.orgId, documentName: "Salary letter", isRequired: true }),
  );

const finalize = (d: Deal, as = d.s.owner.as) =>
  as.mutation(api.applications.finalizeDeal, {
    orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: crypto.randomUUID(),
  });

/** The command throws `data` and no table changes. */
async function expectRefused(d: Deal, data: unknown, as = d.s.owner.as) {
  const before = await dbSnapshot(d.t, ALL_TABLES);
  expect(await thrownBy(finalize(d, as))).toEqual(data);
  expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
}

/** Every entry, read past the first as the later query will, and what the list hands back. */
async function listed(d: Pick<Deal, "t" | "applicationId">, mayReadMoney = true) {
  return await d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    const refusals = closeDealRefusals(ctx, { app, mayReadMoney });
    const entries: { code: CloseRefusal["code"]; data: unknown }[] = [];
    let step = await refusals.next();
    for (; !step.done; step = await refusals.next()) entries.push({ code: step.value.code, data: step.value.error.data });
    return { entries, facts: step.value };
  });
}

type Fault = { name: string; code: CloseRefusal["code"]; data: unknown; apply: (d: Deal) => Promise<unknown> };
const FAULTS: Fault[] = [
  { name: "an unsupported currency", code: "CLOSING_INPUTS_UNAVAILABLE", data: UNSUPPORTED, apply: (d) => patch(d, { economicsCurrency: "XXX" }) },
  { name: "a drifted currency", code: "CLOSING_INPUTS_UNAVAILABLE", data: DRIFTED_CURRENCY, apply: (d) => patch(d, { economicsCurrency: "USD" }) },
  { name: "no settlement route", code: "SETTLEMENT_ROUTE_MISSING", data: NO_ROUTE, apply: consign },
  { name: "no amount on the direct route", code: "DIRECT_ROUTE_AMOUNT_MISSING", data: NO_DIRECT_AMOUNT, apply: directWithoutAmount },
  { name: "a quote for another customer", code: "QUOTE_PARTY_MISMATCH", data: OTHER_PARTY, apply: otherCustomer },
  { name: "a quote for another vehicle", code: "QUOTE_PARTY_MISMATCH", data: OTHER_PARTY, apply: otherVehicle },
  { name: "a quote for another company", code: "QUOTE_COMPANY_MISMATCH", data: OTHER_COMPANY, apply: otherCompany },
  { name: "a drifted quote", code: "QUOTE_ECONOMICS_DRIFTED", data: DRIFTED_QUOTE, apply: driftQuote },
  { name: "an outstanding document", code: "DOCUMENTS_OUTSTANDING", data: DOCUMENTS, apply: requireSalaryLetter },
];

describe("one fault", () => {
  test.each(FAULTS)("the command refuses and writes nothing: $name", async ({ name, data, apply }) => {
    const d = await deal(name);
    await apply(d);
    await expectRefused(d, data);
  });

  test.each(FAULTS)("the list holds that error alone: $name", async ({ name, code, data, apply }) => {
    const d = await deal(name);
    await apply(d);
    expect((await listed(d)).entries).toEqual([{ code, data }]);
  });

  test("a quote that is gone is thrown, not listed", async () => {
    const d = await deal("noquote");
    await d.t.run((ctx) => ctx.db.delete(d.quoteId));
    await expectRefused(d, "Quote not found");
    await expect(listed(d)).rejects.toMatchObject({ data: "Quote not found" });
  });
});

describe("redaction", () => {
  test.each(["an unsupported currency", "a drifted currency"])(
    "only a finance reader is told why: %s",
    async (name) => {
      const d = await deal(`redact_${name}`);
      const { apply, data } = FAULTS.find((f) => f.name === name)!;
      await apply(d);
      await expectRefused(d, WITHHELD, d.s.actors.closer.as);
      await expectRefused(d, data, d.s.actors.accountant.as);
    },
  );

  test("the entry itself is redacted", async () => {
    const d = await deal("redactentry");
    await patch(d, { economicsCurrency: "USD" });
    expect((await listed(d, false)).entries).toEqual([{ code: "CLOSING_INPUTS_UNAVAILABLE", data: WITHHELD }]);
  });
});

describe("order", () => {
  test("the command refuses in this order, from the last workflow check to closing readiness", async () => {
    const d = await deal("commandorder");
    const app = (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!;
    const quote = (await d.t.run((ctx) => ctx.db.get(d.quoteId)))!;
    await patch(d, { financeCompanyFundedPortionMinor: undefined, economicsCurrency: "USD" });
    await consign(d);
    await otherCustomer(d);
    await otherCompany(d);
    await driftQuote(d);
    await requireSalaryLetter(d);
    await d.t.run(async (ctx) => {
      for (const fee of await ctx.db.query("financeDealFees").collect()) await ctx.db.delete(fee._id);
    });
    await expectRefused(d, NO_FUNDING_SPLIT);
    await patch(d, { financeCompanyFundedPortionMinor: app.financeCompanyFundedPortionMinor });
    await expectRefused(d, DRIFTED_CURRENCY);
    await patch(d, { economicsCurrency: app.economicsCurrency });
    await expectRefused(d, NO_ROUTE);
    await patch(d, { supplierSettlementRoute: "THROUGH_DEALERSHIP" });
    await expectRefused(d, OTHER_PARTY);
    await patchQuote(d, { customerId: quote.customerId });
    await expectRefused(d, OTHER_COMPANY);
    await patchQuote(d, { companyId: quote.companyId });
    await expectRefused(d, DRIFTED_QUOTE);
    await patchQuote(d, { vehiclePrice: quote.vehiclePrice });
    await expectRefused(d, DOCUMENTS);
    await d.t.run(async (ctx) => {
      for (const rule of await ctx.db.query("companyDocumentRules").collect()) await ctx.db.delete(rule._id);
    });
    await expectRefused(d, NO_COSTS);
  });

  test("every fault that can still be judged is listed, in that order", async () => {
    const d = await deal("several");
    await patch(d, { economicsCurrency: "USD" });
    await consign(d);
    await driftQuote(d);
    await requireSalaryLetter(d);
    const { entries, facts } = await listed(d);
    expect(entries.map((e) => e.code)).toEqual([
      "CLOSING_INPUTS_UNAVAILABLE", "SETTLEMENT_ROUTE_MISSING", "QUOTE_ECONOMICS_DRIFTED", "DOCUMENTS_OUTSTANDING",
    ]);
    expect(facts).toBeNull();
  });

  test.each([
    ["QUOTE_PARTY_MISMATCH", otherCustomer],
    ["QUOTE_COMPANY_MISMATCH", otherCompany],
  ] as const)("nothing is judged from a quote that is not this deal's: %s", async (code, apply) => {
    const d = await deal(code);
    await apply(d);
    await driftQuote(d);
    await requireSalaryLetter(d);
    const { entries, facts } = await listed(d);
    expect(entries.map((e) => e.code)).toEqual([code]);
    expect(facts).toBeNull();
  });

  test("a clean list hands back the inputs and the quote", async () => {
    const d = await deal("facts");
    const { entries, facts } = await listed(d);
    expect(entries).toEqual([]);
    expect(facts).toEqual({
      readinessInputs: { settlesDirect: false, currency: "JOD" },
      quote: await d.t.run((ctx) => ctx.db.get(d.quoteId)),
    });
  });
});

describe("accepted closes", () => {
  const status = async (d: Pick<Deal, "t" | "applicationId">) =>
    (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!.status;

  test("a legacy deal with no recorded mode", async () => {
    const d = await deal("legacyclose");
    await patch(d, { quoteModeAtSubmission: undefined });
    await finalize(d);
    expect(await status(d)).toBe("CLOSED");
  });

  test("a sourced car settled through the dealership", async () => {
    const s = await seedDealershipWith(MODULES, "s1206dsourced");
    const { applicationId } = await runDeal(s, { route: "THROUGH_DEALERSHIP" });
    expect(await status({ t: s.t as unknown as Deal["t"], applicationId })).toBe("CLOSED");
  });
});

describe("a plain error inside a guard is not a refusal", () => {
  const failing = () => new Error("index unavailable");
  const GUARDS = [
    {
      name: "the economics anchor",
      spy: () => vi.spyOn(anchor, "assertQuoteEconomicsMatchFrozen").mockImplementation(() => { throw failing(); }),
    },
    {
      name: "the documents",
      spy: () => vi.spyOn(activeDocuments, "readActiveApplicationDocuments").mockRejectedValue(failing()),
    },
  ];

  test.each(GUARDS)("the command fails on $name and writes nothing", async ({ name, spy }) => {
    const d = await deal(`plaincommand_${name}`);
    await requireSalaryLetter(d);
    const before = await dbSnapshot(d.t, ALL_TABLES);
    const guard = spy();
    try {
      await expect(finalize(d)).rejects.toThrow("index unavailable");
    } finally {
      guard.mockRestore();
    }
    expect(await dbSnapshot(d.t, ALL_TABLES)).toEqual(before);
  });

  test.each(GUARDS)("the list fails on $name", async ({ name, spy }) => {
    const d = await deal(`plainlist_${name}`);
    await requireSalaryLetter(d);
    const guard = spy();
    try {
      await expect(listed(d)).rejects.toThrow("index unavailable");
    } finally {
      guard.mockRestore();
    }
  });
});

/** The reviews of step 4.1: the dealer-figure refusals nobody pinned at the close. */
describe("dealer figures at the close", () => {
  const UNSETTLED =
    "The finance company approved less than the amount requested on this deal, and who covers the difference has not been agreed. Resolve the appraisal gap before finalizing.";
  const UNKNOWN =
    "The shortfall on this deal could not be worked out from its recorded quotation, so who covers any difference cannot be agreed. Re-record the quotation and the approval before finalizing.";
  const NO_LETTER =
    "This deal's finance company approval letter is not fully recorded. Enter (or re-enter) the letter's approved amount, the company's name and the amount the dealership sends it before finalizing.";
  const workflow = (d: Pick<Deal, "t" | "applicationId">) =>
    d.t.run(async (ctx) => {
      const read = [];
      for await (const { code, error } of closeWorkflowRefusals(ctx, (await ctx.db.get(d.applicationId))!)) {
        read.push({ code, data: error.data });
      }
      return read;
    });

  test.each([
    ["an unsettled appraisal gap", { netShortfallMethod: "NET", netShortfallMinor: 1_000 }, UNSETTLED],
    ["an unavailable shortfall", { netShortfallMethod: "UNAVAILABLE" }, UNKNOWN],
  ])("%s", async (name, fields, data) => {
    const d = await deal(name);
    await patch(d, fields);
    expect(await workflow(d)).toEqual([{ code: "DEALER_ECONOMICS_NOT_READY", data }]);
    await expectRefused(d, data);
  });

  test("a missing manual approval letter", async () => {
    const s = await seedDealership("s1206dletter");
    const { applicationId } = await readyManualDeal(s, CASES[1]);
    await s.t.run((ctx) => ctx.db.patch(applicationId, { manualApproval: undefined }));
    const d = { t: s.t as unknown as Deal["t"], applicationId };
    expect(await workflow(d)).toEqual([{ code: "DEALER_ECONOMICS_NOT_READY", data: NO_LETTER }]);
    const before = await dbSnapshot(s.t, ALL_TABLES);
    expect(await thrownBy(s.owner.as.mutation(api.applications.finalizeDeal, {
      orgId: s.orgId, applicationId, idempotencyKey: "s1206-letter",
    }))).toEqual(NO_LETTER);
    expect(await dbSnapshot(s.t, ALL_TABLES)).toEqual(before);
  });
});

/** Runs the command itself over a `db` that records what it reads, as `get <table>` / `query <table>`. */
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
    let refused = false;
    try {
      await executeFinalizeDeal(
        { ...ctx, db } as unknown as MutationCtx,
        { orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: "s1206-reads" },
        auth,
        true,
      );
    } catch {
      refused = true;
    }
    return { refused, reads };
  });
}

const perTable = (reads: string[]) =>
  reads.reduce<Record<string, number>>((counts, read) => ({ ...counts, [read]: (counts[read] ?? 0) + 1 }), {});

describe("the command reads what it read before the move", () => {
  test.each(FAULTS)("refused: $name", async ({ name, apply }) => {
    const d = await deal(`reads_${name}`);
    await apply(d);
    const { refused, reads } = await readsOf(d);
    expect(refused).toBe(true);
    expect(reads).toEqual(REFUSED_READS[name]);
  });

  test("accepted", async () => {
    const d = await deal("reads_accepted");
    const { refused, reads } = await readsOf(d);
    expect(refused).toBe(false);
    expect(perTable(reads)).toEqual(ACCEPTED_READS);
  });
});

/** Measured on the base commit, before the checks moved. */
const TO_REQUESTS = ["get financeApplications", "query depositRequests"];
const TO_CURRENCY = [...TO_REQUESTS, "query orgSettings"];
const TO_VEHICLE = [...TO_CURRENCY, "get vehicles"];
const TO_QUOTE = [...TO_VEHICLE, "get quotes"];
const REFUSED_READS: Record<string, string[]> = {
  "an unsupported currency": TO_REQUESTS,
  "a drifted currency": TO_CURRENCY,
  "no settlement route": TO_VEHICLE,
  "no amount on the direct route": [...TO_VEHICLE, "get vehicles"],
  "a quote for another customer": TO_QUOTE,
  "a quote for another vehicle": TO_QUOTE,
  "a quote for another company": TO_QUOTE,
  "a drifted quote": TO_QUOTE,
  "an outstanding document": [...TO_QUOTE, "query companyDocumentRules", "query applicationDocuments"],
};
const ACCEPTED_READS: Record<string, number> = {
  "get financeApplications": 4, "query depositRequests": 2, "query orgSettings": 3, "get vehicles": 4, "get quotes": 5,
  "query companyDocumentRules": 1, "query financeDealFees": 3, "query financeDealCustody": 1,
  "query customerFinanceCompanyPayments": 1, "query chartOfAccounts": 22, "query accountingPeriods": 3,
  "query deposits": 4, "query depositApplications": 3, "query financeCompanyForwards": 1, "query accountingEvents": 4,
  "query pendingAccountingEvents": 2, "query commandIdempotency": 1, "query openingBalanceDrafts": 1,
  "query journalEntries": 1, "get customers": 1, "query memberships": 2, "query vehicleCommitmentClaims": 1,
  "query depositCancellationPendings": 1, "query commitmentRoots": 2, "query commercialDeals": 1, "get sales": 1,
  "query expenses": 1, "query depositVehicleHolds": 4, "query leads": 1, "get organizations": 3,
  "query accountBalanceSnapshots": 8, "query receivableDocuments": 2, "get receivableDocuments": 1, "query users": 1,
  "get roles": 4,
};
