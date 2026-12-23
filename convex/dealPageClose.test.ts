/**
 * SCRUM-1206 step 4.3: `dealPage.decision` offers the close if and only if `finalizeDeal` would accept the same person's
 * call, except for the refusals `completeSale` makes itself (listed in the ADR), and tells nobody a fact the command
 * would not tell them. Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { cashCloseDeal, CLOSER, DAY, financedCloseDeal, type FinancedCloseDeal } from "../test-utils/closeDealFixtures";
import { addActor, addDepositRequest, decide, patch, type Actor, type Deal } from "../test-utils/dealPageDecisionFixture";
import { api } from "./_generated/api";
import * as anchor from "./utils/quoteEconomicsAnchor";

vi.mock("./rateLimit", () => ({
  rateLimiter: {
    limit: vi.fn().mockResolvedValue({ ok: true }),
    check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
  },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
const deal = (tag: string, forward?: "PAID" | "UNPAID") =>
  financedCloseDeal(MODULES, `c${tag.replace(/[^a-z]/gi, "")}`, forward);
type Financed = FinancedCloseDeal;

const STEP = { action: "CLOSE" };
const FIXED_WAIT = { ...STEP, kind: "WAIT", waitingOn: "ACCOUNTING", since: null };
const DO = { ...STEP, kind: "DO" };
const UNKNOWN = { ...STEP, kind: "UNKNOWN" };

/** The text the command shows: a plain refusal carries a string, a coded one a `message`. */
const shown = (data: unknown) => (typeof data === "string" ? data : (data as { message: string }).message);

/** What the command throws for this person, or `"ACCEPTED"`. */
async function command(d: Pick<Deal, "orgId" | "applicationId">, as: Actor): Promise<unknown> {
  try {
    await as.mutation(api.applications.finalizeDeal, {
      orgId: d.orgId, applicationId: d.applicationId, idempotencyKey: crypto.randomUUID(),
    });
  } catch (error) {
    return (error as { data?: unknown }).data ?? error;
  }
  return "ACCEPTED";
}

interface Fixture {
  name: string;
  build: (d: Financed) => Promise<unknown>;
  /** The codes a finance reader is told. */
  codes: string[];
  forward?: "UNPAID";
}

const patchQuote = (d: Financed, fields: Record<string, unknown>) => d.t.run((ctx) => ctx.db.patch(d.quoteId, fields));
const consign = (d: Financed) =>
  d.t.run((ctx) => ctx.db.patch(d.vehicleId, { sourceType: "SOURCED", sourcedFromName: "Amman Importer Co" }));
const noCosts = (d: Financed) =>
  d.t.run(async (ctx) => {
    for (const fee of await ctx.db.query("financeDealFees").collect()) await ctx.db.delete(fee._id);
  });
const requireSalaryLetter = (d: Financed) =>
  d.t.run((ctx) =>
    ctx.db.insert("companyDocumentRules", { orgId: d.orgId, documentName: "Salary letter", isRequired: true }),
  );
const otherCustomer = (d: Financed) =>
  d.t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: d.orgId, firstName: "Other", lastName: "Buyer" });
    await ctx.db.patch(d.quoteId, { customerId });
  });

const FIXTURES: Fixture[] = [
  { name: "clear", build: async () => {}, codes: [] },
  { name: "waiting deposit request", build: addDepositRequest, codes: ["DEPOSIT_REQUEST_WAITING"] },
  {
    name: "no funding split",
    build: (d) => patch(d, { financeCompanyFundedPortionMinor: undefined }),
    codes: ["DEALER_ECONOMICS_NOT_READY"],
  },
  { name: "drifted currency", build: (d) => patch(d, { economicsCurrency: "USD" }), codes: ["CLOSING_INPUTS_UNAVAILABLE"] },
  { name: "no settlement route", build: consign, codes: ["SETTLEMENT_ROUTE_MISSING"] },
  { name: "another customer's quote", build: otherCustomer, codes: ["QUOTE_PARTY_MISMATCH"] },
  { name: "drifted quote", build: (d) => patchQuote(d, { vehiclePrice: 1 }), codes: ["QUOTE_ECONOMICS_DRIFTED"] },
  {
    name: "drifted quote and a document",
    build: async (d) => { await patchQuote(d, { vehiclePrice: 1 }); await requireSalaryLetter(d); },
    codes: ["QUOTE_ECONOMICS_DRIFTED", "DOCUMENTS_OUTSTANDING"],
  },
  { name: "a paper still owed", build: requireSalaryLetter, codes: ["DOCUMENTS_OUTSTANDING"] },
  { name: "no costs", build: noCosts, codes: ["COSTS_NONE"] },
  {
    // The command stops at the first list that refuses, so the later lists are not asked.
    name: "a fault in each list",
    build: async (d) => { await addDepositRequest(d); await patch(d, { economicsCurrency: "USD" }); await noCosts(d); },
    codes: ["DEPOSIT_REQUEST_WAITING"],
  },
  {
    name: "two cars",
    build: (d) => patchQuote(d, { vehicleItems: [1, 2].map(() => ({ vehicleId: d.vehicleId, unitPrice: 6_250 })) }),
    codes: ["CLOSING_PLAN_REFUSED"],
  },
  { name: "unpaid forward", build: async () => {}, forward: "UNPAID", codes: ["FORWARD_NOT_SETTLED"] },
  {
    name: "future handover",
    build: (d) => patch(d, { vehicleHandoverAt: Date.now() + DAY / 24 }),
    codes: ["RECOGNITION_DATE_REFUSED"],
  },
];

const ACTORS = ["owner", "accountant", "closer"] as const;

describe.each(FIXTURES)("$name", ({ name, build, codes, forward }) => {
  test.each(ACTORS)("the query agrees with the command for the %s", async (actor) => {
    const d = await deal(`${name}${actor}`, forward);
    await build(d);
    const answer = (await decide(d, d[actor]))!;
    const outcome = await command(d, d[actor]);
    expect(answer.blockers).toEqual([]);
    expect(answer.now.kind === "DO").toBe(outcome === "ACCEPTED");
    // Consigning the car makes cost access part of the door, which only the owner here holds.
    if (name === "no settlement route" && actor !== "owner") {
      expect(outcome).toMatchObject({ code: "CONSIGNED_SALE_NEEDS_COST_ACCESS" });
      expect([answer.now, answer.closeBlockers]).toEqual([FIXED_WAIT, []]);
      return;
    }
    if (codes.length === 0) {
      expect(answer.now).toEqual(DO);
      expect(answer.closeBlockers).toEqual([]);
      return;
    }
    expect(answer.now).toMatchObject({ ...STEP, kind: "WAIT" });
    expect(answer.closeBlockers).toHaveLength(codes.length);
    expect(answer.closeBlockers![0].message).toBe(shown(outcome));
    if (actor !== "closer") expect(answer.closeBlockers!.map((b) => b.code)).toEqual(codes);
  });
});

describe("beside the close", () => {
  test("a paper still owed after the handover leaves the close as the step, with the papers offered beside it", async () => {
    const d = await deal("latepaper");
    await requireSalaryLetter(d);
    const answer = (await decide(d, d.owner))!;
    // The rail stands on the papers, so without the close branch first the papers step would answer.
    expect(answer.journey[1]).toEqual({ step: "DELIVERY", state: "CURRENT" });
    expect(answer.now).toEqual({ ...STEP, kind: "WAIT", waitingOn: "CUSTOMER", since: null });
    expect(answer.closeBlockers!.map((b) => b.code)).toEqual(["DOCUMENTS_OUTSTANDING"]);
    expect(answer.also).toEqual(["COMPLETE_PAPERS"]);
    // The closer holds no papers permission, so nothing is offered to them.
    expect((await decide(d, d.closer))!.also).toEqual([]);
  });

  test("an expected payment date of zero is no date, so the papers stay the step", async () => {
    const d = await deal("zerodate");
    await requireSalaryLetter(d);
    await patch(d, { expectedPaymentDate: 0 });
    expect((await decide(d, d.owner))!.now).toEqual({ kind: "DO", action: "COMPLETE_PAPERS" });
  });

  test("with every paper in, nothing is offered beside the close", async () => {
    const d = await deal("nopaper");
    expect((await decide(d, d.owner))!.also).toEqual([]);
  });

  test("a waiting deposit request says since when", async () => {
    const d = await deal("since");
    await addDepositRequest(d);
    expect((await decide(d, d.owner))!.now).toEqual({
      ...STEP, kind: "WAIT", waitingOn: "APPROVER", since: expect.any(Number),
    });
  });
});

describe("what each person is told", () => {
  test("a closer without finance access gets the withheld code, never the figures", async () => {
    const d = await deal("withheld");
    await noCosts(d);
    expect((await decide(d, d.closer))!.closeBlockers).toEqual([
      { code: "WITHHELD_COSTS_CLOSABLE", message: "Detail withheld: finance access is required to see it." },
    ]);
  });

  test("a coded refusal keeps its params for a finance reader only", async () => {
    const d = await deal("params");
    await patch(d, { economicsCurrency: "USD" });
    expect((await decide(d, d.accountant))!.closeBlockers![0]).toMatchObject({
      params: { recordedCurrency: "USD", orgCurrency: "JOD" },
    });
    expect((await decide(d, d.closer))!.closeBlockers![0]).not.toHaveProperty("params");
  });

  test.each(FIXTURES.filter((f) => !f.forward))("without the permission, $name looks like any other deal", async (f) => {
    const d = await deal(`viewer${f.name}`);
    await f.build(d);
    const answer = (await decide(d, d.viewer))!;
    expect(answer.now).toEqual(FIXED_WAIT);
    expect([answer.blockers, answer.closeBlockers]).toEqual([[], []]);
  });

  test("on a sourced car, a closer without cost access gets the fixed wait; with it, the blockers", async () => {
    const d = await deal("sourced");
    await consign(d);
    const fixed = (await decide(d, d.closer))!;
    expect([fixed.now, fixed.closeBlockers]).toEqual([FIXED_WAIT, []]);
    expect(await command(d, d.closer)).toMatchObject({ code: "CONSIGNED_SALE_NEEDS_COST_ACCESS" });
    const coster = await addActor(d.t, d.orgId, [...CLOSER, "view:cost_price"]);
    const told = (await decide(d, coster.as))!;
    expect(told.closeBlockers!.map((b) => b.code)).toEqual(["SETTLEMENT_ROUTE_MISSING"]);
    expect(told.closeBlockers![0].message).toBe(shown(await command(d, coster.as)));
  });
});

describe("cash deals", () => {
  const cash = (tag: string) => cashCloseDeal(MODULES, tag);

  test("a clear cash deal is offered and accepted", async () => {
    const d = await cash("cashclear");
    expect((await decide(d as unknown as Deal))!.now).toEqual(DO);
    expect(await command(d, d.owner)).toBe("ACCEPTED");
  });

  test("a deposit larger than the bill asks for a treatment, as the command does", async () => {
    const d = await cash("cashover");
    await d.t.run((ctx) => ctx.db.patch(d.depositId, { amount: 25_000, amountMinor: 25_000_000 }));
    const answer = (await decide(d as unknown as Deal))!;
    expect(answer.closeBlockers!.map((b) => b.code)).toEqual(["DEPOSIT_TREATMENT_REQUIRED"]);
    expect(answer.closeBlockers![0].message).toBe(shown(await command(d, d.owner)));
  });

  test.each([
    { name: "larger than the bill", amount: 25_000, codes: ["DEPOSIT_TREATMENT_REQUIRED"] },
    { name: "within the bill", amount: undefined, codes: [] },
  ])("an old deal with no recorded mode and a deposit $name agrees with the command", async ({ amount, codes }) => {
    const d = await cashCloseDeal(MODULES, `cashold${codes.length}`, "OPEN", "UNRECORDED");
    if (amount) await d.t.run((ctx) => ctx.db.patch(d.depositId, { amount, amountMinor: amount * 1000 }));
    const answer = (await decide(d as unknown as Deal))!;
    expect(answer.closeBlockers!.map((b) => b.code)).toEqual(codes);
    const said = await command(d, d.owner);
    if (codes.length === 0) expect([answer.now, said]).toEqual([DO, "ACCEPTED"]);
    else expect(answer.closeBlockers![0].message).toBe(shown(said));
  });
});

describe("when it cannot be said", () => {
  test("a quote that is gone is UNKNOWN", async () => {
    const d = await deal("noquote");
    await d.t.run((ctx) => ctx.db.delete(d.quoteId));
    const answer = (await decide(d, d.owner))!;
    expect([answer.now, answer.closeBlockers]).toEqual([UNKNOWN, []]);
    expect(await command(d, d.owner)).toBe("Quote not found");
  });

  test("a cash deal whose deposit was never shared out between cars is UNKNOWN", async () => {
    const d = await cashCloseDeal(MODULES, "unallocated");
    await d.t.run(async (ctx) => {
      const { vehicleId } = (await ctx.db.get(d.applicationId))!;
      await ctx.db.insert("depositVehicleHolds", {
        orgId: d.orgId, depositId: d.depositId, vehicleId, active: true, createdAt: Date.now(),
      });
    });
    const answer = (await decide(d as unknown as Deal))!;
    expect([answer.now, answer.closeBlockers]).toEqual([UNKNOWN, []]);
    expect(await command(d, d.owner)).not.toBe("ACCEPTED");
  });

  test("a plain error is UNKNOWN, never ready", async () => {
    const d = await deal("plain");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    // A guard only the close runs: the rail reads the forward's state too, and its failure fails the whole query.
    const guard = vi.spyOn(anchor, "assertQuoteEconomicsMatchFrozen").mockImplementation(() => {
      throw new Error("index unavailable");
    });
    try {
      expect((await decide(d, d.owner))!.now).toEqual(UNKNOWN);
      expect(log).toHaveBeenCalled();
    } finally {
      guard.mockRestore();
      log.mockRestore();
    }
  });
});

describe("the limits of the answer", () => {
  test("with no expected payment registered the close is not answered yet", async () => {
    const d = await deal("noexpected");
    await patch(d, { expectedPaymentMethod: undefined, expectedPaymentDate: undefined });
    const answer = (await decide(d, d.owner))!;
    expect(answer.now.kind).toBe("NOT_COVERED");
    expect(answer).not.toHaveProperty("closeBlockers");
  });

  test("a refusal inside completeSale is out of reach: the query says DO and the command shows its own", async () => {
    const d = await deal("soldcar");
    await d.t.run((ctx) => ctx.db.patch(d.vehicleId, { status: "SOLD" }));
    expect((await decide(d, d.owner))!.now).toEqual(DO);
    expect(await command(d, d.owner)).not.toBe("ACCEPTED");
  });
});
