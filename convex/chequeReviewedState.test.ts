/**
 * SCRUM-974 (+520, 518, 823): a cheque action applies only to the cheque, in the state, that the operator reviewed
 * (docs/adr/2026-12-22-scrum974-cheque-identity.md). Every refusal is compared against EVERY table.
 *
 * Evidence boundary: convex-test serializes transactions, so the race between two commands is not exercised here.
 *
 * NON-PILOT-CERTIFYING: opens the post-delivery door to test the cleared-cheque return behind the block.
 */
import { registerHandover } from "../test-utils/convexTest";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import {
  approved, finalizeAsOwner, G, insertReceiptBank, legacyFinancingMinor, SCALE, seedFinancedDealership,
} from "../test-utils/financedDealFixture";
import { describe, expect, test, vi } from "vitest";
import { mutationGeneric } from "convex/server";
import { v } from "convex/values";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

// The cleared-cheque return is blocked for the narrow pilot; this suite exercises the door behind the block.
vi.mock("./utils/postDeliveryDoorContainment", async (importOriginal) =>
  (await import("../test-utils/postDeliveryDoorSwitches")).openPostDeliveryDoors(await importOriginal()));

const MODULES = import.meta.glob("./**/*.ts");
const PERMS = [
  "create:sales", "view:sales", "view:vehicles", "edit:vehicles", "view:customers", "approve:requests",
  "view:finance_applications", "create:finance_application", "review:finance_application",
  "approve:finance_application", "finalize:financed_deal", "confirm:finance_disbursement", "verify:finance_documents",
  "register:vehicle_handover", "register:expected_payment", "manage:finance", "view:finance",
];
const CHANGED = "CHEQUE_CHANGED_SINCE_REVIEW";
const FACE = { amountMinor: G, currency: "JOD" };
const key = () => crypto.randomUUID();

async function seed(tag: string) {
  const s = await seedFinancedDealership(tag, {
    modules: MODULES, ownerPerms: PERMS, actors: {
      viewer: ["view:sales"],
      // May confirm a disbursement and may not see finance figures (the default MANAGER role).
      confirmer: ["view:sales", "confirm:finance_disbursement", "view:cost_price"],
      // May manage money and may not see finance figures (only a custom role can be shaped so).
      blindManager: ["view:sales", "manage:finance"],
      // Sees finance and may clear and confirm, until a test takes the finance view away.
      reviewer: ["view:sales", "view:finance", "manage:finance", "confirm:finance_disbursement"],
      // The other mixes of the three permissions that decide what the cockpit serves about a cheque.
      financeViewer: ["view:sales", "view:finance"],
      blindBoth: ["view:sales", "manage:finance", "confirm:finance_disbursement"],
      financeManager: ["view:sales", "view:finance", "manage:finance"],
      financeConfirmer: ["view:sales", "view:finance", "confirm:finance_disbursement"],
    }, label: "S974", vinPrefix: "VIN974",
  });
  const snapshot = () => dbSnapshot(s.t, Object.keys(schema.tables));
  /** The call is refused with `code` and no row of any table changes. */
  const refused = async (call: () => Promise<unknown>, code: string = CHANGED) => {
    const before = await snapshot();
    await expect(call()).rejects.toMatchObject({ data: { code } });
    expect(await snapshot()).toEqual(before);
  };
  const cheque = (chequeId: Id<"postDatedCheques">) => s.t.run((ctx) => ctx.db.get(chequeId));
  return { ...s, snapshot, refused, cheque };
}

/** A customer cheque: HELD, no recorded face. */
async function customerCheque(tag: string) {
  const s = await seed(tag);
  const chequeId = await s.owner.as.mutation(api.collections.registerCheque, {
    orgId: s.orgId, customerId: s.customerId, bank: "Arab Bank", chequeNumber: tag, chequeDate: Date.now(), amount: 100,
  });
  const bankAccountId = await insertReceiptBank(s);
  const ids = { orgId: s.orgId, chequeId };
  const deposit = (reviewed: object = {}) => s.owner.as.mutation(api.collections.depositCheque, { ...ids, ...reviewed });
  const giveBack = (reviewed: object = {}) => s.owner.as.mutation(api.collections.returnCheque, { ...ids, ...reviewed });
  const replace = (reviewed: object = {}) =>
    s.owner.as.mutation(api.collections.replaceCheque, {
      ...ids, bank: "Arab Bank", chequeNumber: `${tag}-2`, chequeDate: Date.now(), amount: 100, ...reviewed,
    });
  const clear = (idempotencyKey: string, reviewed: object = {}) =>
    s.owner.as.mutation(api.collections.clearCheque, { ...ids, bankAccountId, idempotencyKey, ...reviewed });
  const giveBackCleared = (idempotencyKey: string) =>
    s.owner.as.mutation(api.collections.returnClearedCheque, { ...ids, idempotencyKey });
  const softDelete = () => s.t.run((ctx) => ctx.db.patch(chequeId, { isDeleted: true }));
  return { ...s, chequeId, bankAccountId, deposit, giveBack, replace, clear, giveBackCleared, softDelete };
}

/** A financed deal whose finance-company cheque is HELD, APPROVED or finalized (CLOSED). */
async function dealCheque(tag: string, finalize: boolean) {
  const s = await seed(tag);
  const { orgId } = s;
  const applicationId = await approved(s);
  await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
    orgId, applicationId, submittedQuotationMinor: G, source: "MANUAL_ENTRY",
  });
  await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
    orgId, applicationId, approvedAmountMinor: G, approvedFinancingAmountMinor: legacyFinancingMinor(G, 100),
    basis: "MANUAL", notes: "Approved at the quotation.",
  });
  await registerHandover(s.owner.as, api, orgId, applicationId);
  const register = (chequeNumber: string) =>
    s.owner.as.mutation(api.applications.registerExpectedPayment, {
      orgId, applicationId, method: "CHEQUE", expectedDate: Date.now(),
      chequeDetails: { bank: "Arab Bank", chequeNumber }, faceAmount: (G / SCALE).toFixed(3),
    });
  await register(`${tag}-1`);
  const rows = () =>
    s.t.run(async (ctx) =>
      (await ctx.db.query("postDatedCheques").withIndex("by_application", (q) => q.eq("applicationId", applicationId)).collect())
        .sort((a, b) => a._creationTime - b._creationTime));
  if (finalize) {
    await s.owner.as.mutation(api.financeDealCosts.recordLegalInvoice, {
      orgId, applicationId, legalInvoiceAmountMinor: G, legalInvoiceNumber: `INV-${tag}`,
      legalInvoiceDate: Date.now(), issuedTo: "FINANCE_COMPANY",
    });
    const feeId = await s.owner.as.mutation(api.financeDealCosts.recordDealFee, {
      expectedCurrency: "JOD", idempotencyKey: key(), orgId, applicationId, feeType: "OTHER_CLOSING_EXPENSE",
      paidBy: "DEALER", paidTo: "OTHER", accountingTreatment: "SELLING_EXPENSE", deductedFromSettlement: false,
      actualAmountMinor: 0, description: "No closing costs.",
    });
    await s.owner.as.mutation(api.financeDealCosts.reconcileDealFee, {
      orgId, feeId, notes: "Matched.", expectedActualAmountMinor: 0, expectedActualEvidenceRevision: 0,
    });
    await s.t.run((ctx) => ctx.db.patch(applicationId, { customerFirstPaymentMinor: 0 }));
    await finalizeAsOwner(s, applicationId);
  }
  const bankAccountId = await insertReceiptBank(s);
  const confirm = (idempotencyKey: string, reviewed: object = {}, as = s.owner.as) =>
    as.mutation(api.applications.confirmDisbursement, {
      orgId, applicationId, disbursedAmountMinor: G, bankAccountId, idempotencyKey, ...reviewed,
    });
  const correct = (reviewed: object = {}) =>
    s.owner.as.mutation(api.applications.correctExpectedPayment, {
      orgId, applicationId, reason: "Cheque exchanged", ...reviewed,
    });
  const [first] = await rows();
  return { ...s, applicationId, bankAccountId, register, rows, confirm, correct, first };
}
/** What the cockpit serves of the deal's cheque to one viewer. */
const live = async (d: Awaited<ReturnType<typeof dealCheque>>, as = d.owner.as) =>
  (await as.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))!.fcCheque.live;
/** A second row on the deal, copied from its cheque. */
const insertCopy = (d: Awaited<ReturnType<typeof dealCheque>>, patch: Partial<Doc<"postDatedCheques">> = {}) =>
  d.t.run(async (ctx) => {
    const { _id, _creationTime, ...copy } = (await ctx.db.get(d.first._id))!;
    return await ctx.db.insert("postDatedCheques", { ...copy, chequeNumber: "copy", ...patch });
  });
const named = (chequeId: Id<"postDatedCheques"> | null) => ({
  expectedChequeId: chequeId, expectedStatus: "HELD", expectedFace: FACE,
});

describe.each([
  ["deposit", "DEPOSITED"], ["giveBack", "RETURNED"], ["replace", "REPLACED"],
] as const)("customer cheque %s", (door, statusAfter) => {
  test("applies when it matches, and for a client that sends nothing", async () => {
    for (const reviewed of [{ expectedStatus: "HELD", expectedFace: null }, {}]) {
      const c = await customerCheque(`ok-${door}`);
      await c[door](reviewed);
      expect((await c.cheque(c.chequeId))!.status).toBe(statusAfter);
    }
  });
});

// Deposit and clear refused a deleted row already.
test("a stale screen is refused by deposit, return and replace, and nothing is written", async () => {
  for (const door of ["deposit", "giveBack", "replace"] as const) {
    const c = await customerCheque(`stale-${door}`);
    await c.refused(() => c[door]({ expectedStatus: "DEPOSITED", expectedFace: null }));
    await c.refused(() => c[door]({ expectedStatus: "HELD", expectedFace: FACE }));
  }
});

test("a deleted customer cheque refuses give back and replace, and nothing is written", async () => {
  for (const door of ["giveBack", "replace"] as const) {
    const c = await customerCheque(`del-${door}`);
    await c.softDelete();
    await c.refused(() => c[door](), "CHEQUE_NOT_FOUND");
  }
});

describe("clearing a customer cheque", () => {
  test("is refused when the reviewed status moved, and applies when it matches", async () => {
    const c = await customerCheque("clear-stale");
    await c.deposit();
    await c.refused(() => c.clear(key(), { expectedStatus: "HELD", expectedFace: null }));
    await c.clear(key(), { expectedStatus: "DEPOSITED", expectedFace: null });
    expect((await c.cheque(c.chequeId))!.status).toBe("CLEARED");
  });

  test.each([["with the reviewed state", { expectedStatus: "HELD", expectedFace: null }], ["from an old client", {}]])(
    "an exact replay %s returns the first success after the state moved on", async (_label, reviewed) => {
      const c = await customerCheque("clear-replay");
      const idempotencyKey = key();
      const first = await c.clear(idempotencyKey, reviewed);
      const before = await c.snapshot();
      expect(await c.clear(idempotencyKey, reviewed)).toEqual(first);
      // The same key with another reviewed state is a different request, not a replay.
      await expect(c.clear(idempotencyKey, { ...reviewed, expectedStatus: "DEPOSITED" })).rejects.toThrow(/idempotency/i);
      expect(await c.snapshot()).toEqual(before);
    });
});

describe("returning a cleared cheque", () => {
  test("refuses a deleted cheque, and still replays an earlier success", async () => {
    const c = await customerCheque("cleared-del");
    await c.clear(key());
    await c.softDelete();
    await c.refused(() => c.giveBackCleared(key()), "CHEQUE_NOT_FOUND");

    await c.t.run((ctx) => ctx.db.patch(c.chequeId, { isDeleted: false }));
    const idempotencyKey = key();
    await c.giveBackCleared(idempotencyKey);
    await c.softDelete();
    const before = await c.snapshot();
    await c.giveBackCleared(idempotencyKey);
    expect(await c.snapshot()).toEqual(before);
  });
});

describe("attesting a face", () => {
  async function unattested(tag: string) {
    const d = await dealCheque(tag, false);
    await d.t.run((ctx) => ctx.db.patch(d.first._id, { amountMinor: undefined, currency: undefined }));
    const attest = (reviewed: object = {}) =>
      d.owner.as.mutation(api.applications.attestChequeFace, {
        orgId: d.orgId, chequeId: d.first._id, faceAmount: (G / SCALE).toFixed(3), note: "Read off the cheque", ...reviewed,
      });
    return { ...d, attest };
  }

  test("is refused when the reviewed status or face differs", async () => {
    const d = await unattested("attest-stale");
    await d.refused(() => d.attest({ expectedStatus: "DEPOSITED", expectedFace: null }));
    await d.refused(() => d.attest({ expectedStatus: "HELD", expectedFace: FACE }));
  });

  test("applies when it matches, and for a client that sends nothing", async () => {
    for (const reviewed of [{ expectedStatus: "HELD", expectedFace: null }, {}]) {
      const d = await unattested("attest-ok");
      await d.attest(reviewed);
      expect((await d.cheque(d.first._id))!.amountMinor).toBe(G);
    }
  });

  test("a face attested since the review refuses the deposit of the finance cheque", async () => {
    const d = await unattested("attest-since");
    await d.attest();
    await d.refused(() =>
      d.owner.as.mutation(api.collections.depositCheque, {
        orgId: d.orgId, chequeId: d.first._id, expectedStatus: "HELD", expectedFace: null,
      }));
  });
});

describe("confirming the finance company's transfer", () => {
  test("is refused when the cheque was swapped, or the reviewed state differs", async () => {
    const d = await dealCheque("confirm-stale", true);
    await d.refused(() => d.confirm(key(), { expectedChequeId: null }));
    await d.refused(() => d.confirm(key(), { ...named(d.first._id), expectedStatus: "DEPOSITED" }));
    await d.refused(() => d.confirm(key(), { ...named(d.first._id), expectedFace: { ...FACE, currency: "USD" } }));
    await d.refused(() => d.confirm(key(), { ...named(d.first._id), expectedFace: { ...FACE, amountMinor: 1 } }));
    await d.correct();
    await d.refused(() => d.confirm(key(), named(d.first._id)));
    await d.register("confirm-stale-2");
    await d.refused(() => d.confirm(key(), named(d.first._id)));
  });

  test.each([["naming the cheque", true], ["from an old client", false]])(
    "applies %s, and an exact replay returns after the state moved on", async (_label, sends) => {
      const d = await dealCheque("confirm-ok", true);
      const reviewed = sends ? named(d.first._id) : {};
      const idempotencyKey = key();
      const first = await d.confirm(idempotencyKey, reviewed);
      expect((await d.cheque(d.first._id))!.status).toBe("CLEARED");
      const before = await d.snapshot();
      expect(await d.confirm(idempotencyKey, reviewed)).toEqual(first);
      await expect(d.confirm(idempotencyKey, { ...reviewed, expectedStatus: "DEPOSITED" })).rejects.toThrow(/idempotency/i);
      expect(await d.snapshot()).toEqual(before);
    });
});

describe("correcting the expected payment", () => {
  test("is refused when the cheque was swapped or moved since the review", async () => {
    const d = await dealCheque("correct-stale", false);
    await d.refused(() => d.correct({ expectedChequeId: null }));
    await d.refused(() => d.correct({ ...named(d.first._id), expectedStatus: "DEPOSITED" }));
    await d.correct();
    await d.register("correct-stale-2");
    await d.refused(() => d.correct(named(d.first._id)));
  });

  test("applies when it matches, when no live cheque was seen, and for a client that sends nothing", async () => {
    for (const sends of [true, false]) {
      const d = await dealCheque("correct-ok", false);
      await d.correct(sends ? named(d.first._id) : {});
      expect((await d.cheque(d.first._id))!.status).toBe("CANCELLED");
    }
    const d = await dealCheque("correct-none", false);
    await d.owner.as.mutation(api.collections.returnCheque, { orgId: d.orgId, chequeId: d.first._id });
    await d.correct({ expectedChequeId: null });
    expect((await d.cheque(d.first._id))!.status).toBe("RETURNED");
  });

  test("refuses when a second live HELD cheque would be cancelled unseen", async () => {
    const d = await dealCheque("correct-two", false);
    await insertCopy(d);
    await d.refused(() => d.correct(), "FINANCE_CONFIRM_MULTIPLE_LIVE_CHEQUES");
    await expect(d.correct()).rejects.toMatchObject({ data: { message: expect.stringContaining("correcting the payment") } });
    await d.refused(() => d.correct(named(d.first._id)), "FINANCE_CONFIRM_MULTIPLE_LIVE_CHEQUES");
  });
});

test("a status or face with no named cheque is refused as invalid by confirm and correct", async () => {
  for (const door of ["confirm", "correct"] as const) {
    const d = await dealCheque(`partial-${door}`, door === "confirm");
    for (const reviewed of [
      { expectedStatus: "HELD" },
      { expectedFace: null },
      { expectedChequeId: null, expectedStatus: "HELD" },
      { expectedChequeId: null, expectedFace: FACE },
    ]) {
      await d.refused(() => (door === "confirm" ? d.confirm(key(), reviewed) : d.correct(reviewed)), "VALIDATION_FAILED");
    }
  }
});

describe("what the screens read before acting", () => {
  test("one live cheque, with and without a recorded face", async () => {
    const d = await dealCheque("read-one", false);
    const paper = { id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "read-one-1" };
    expect(await live(d)).toEqual({ kind: "ONE", ...paper, face: FACE });
    await d.t.run((ctx) => ctx.db.patch(d.first._id, { amountMinor: undefined, currency: undefined }));
    expect(await live(d)).toEqual({ kind: "ONE", ...paper, face: null });
  });

  test("none and more than one stay apart", async () => {
    const d = await dealCheque("read-many", false);
    await insertCopy(d, {});
    expect(await live(d)).toEqual({ kind: "MANY" });
    await d.t.run(async (ctx) => {
      for (const row of await ctx.db.query("postDatedCheques").collect()) await ctx.db.patch(row._id, { status: "CANCELLED" });
    });
    expect(await live(d)).toEqual({ kind: "NONE" });
  });

  test("a viewer without finance access is told it is not shown, never that there is none", async () => {
    const d = await dealCheque("read-hidden", false);
    expect(await live(d, d.actors.viewer.as)).toEqual({ kind: "HIDDEN" });
  });

  test("another organization's cheque on the deal is not served and does not count for the command", async () => {
    const d = await dealCheque("read-foreign", false);
    const otherOrg = await d.t.run((ctx) => ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() }));
    await insertCopy(d, { orgId: otherOrg });
    expect(await live(d)).toEqual({
      kind: "ONE", id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "read-foreign-1", face: FACE,
    });
    const foreign = (await d.rows()).find((row) => row.orgId === otherOrg)!;
    await d.refused(() => d.correct(named(foreign._id)));
  });

  test.each([["confirm", "CLEARED"], ["correct", "CANCELLED"]] as const)(
    "what the cockpit serves is accepted by %s, and refused after the cheque changes", async (door, statusAfter) => {
    const d = await dealCheque(`round-${door}`, door === "confirm");
    const send = async () => {
      const seen = await live(d);
      if (seen.kind !== "ONE") throw new Error(seen.kind);
      return { expectedChequeId: seen.id, expectedStatus: seen.status, expectedFace: seen.face };
    };
    const reviewed = await send();
    const run = () => (door === "confirm" ? d.confirm(key(), reviewed) : d.correct(reviewed));
    await d.t.run((ctx) => ctx.db.patch(d.first._id, { status: "DEPOSITED" }));
    await d.refused(run);
    await d.t.run((ctx) => ctx.db.patch(d.first._id, { status: "HELD" }));
    await run();
    expect((await d.cheque(d.first._id))!.status).toBe(statusAfter);
  });

  test.each([
    ["with a face", { amountMinor: 100_000, currency: "JOD" }, { amountMinor: 100_000, currency: "JOD" }],
    ["without a face", {}, null],
  ])("a sale-invoice cheque row carries its face %s", async (_label, face, served) => {
      const d = await dealCheque("read-sale", true);
      const saleId = (await d.t.run((ctx) => ctx.db.get(d.applicationId)))!.finalizedSaleId!;
      await d.t.run(async (ctx) => {
        await ctx.db.insert("postDatedCheques", {
          orgId: d.orgId, customerId: d.customerId, invoiceSaleId: saleId, bank: "Arab Bank", chequeNumber: "INV-1",
          chequeDate: 1, amount: 100, status: "HELD", createdBy: d.first.createdBy, createdAt: 1, updatedAt: 1, ...face,
        });
      });
      const listed = await d.owner.as.query(api.collections.listSaleCustomerCheques, {
        orgId: d.orgId, saleId, paginationOpts: { numItems: 10, cursor: null },
      });
      expect(listed.page.map((row) => row.face)).toEqual([served]);
    });
});

describe("a row of another organization is not a cheque of this deal", () => {
  test.each([
    ["correct", "HELD"], ["correct", "DEPOSITED"], ["correct", "CLEARED"], ["confirm", "HELD"], ["confirm", "CLEARED"],
  ] as const)("%s acts on what the cockpit served beside a foreign %s row, and never touches it", async (door, status) => {
    const d = await dealCheque(`foreign-${door}-${status}`, door === "confirm");
    const orgId = await d.t.run((ctx) => ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() }));
    const foreignId = await insertCopy(d, { orgId, status });
    const foreign = await d.cheque(foreignId);
    const seen = await live(d);
    if (seen.kind !== "ONE") throw new Error(seen.kind);
    const reviewed = { expectedChequeId: seen.id, expectedStatus: seen.status, expectedFace: seen.face };
    await (door === "confirm" ? d.confirm(key(), reviewed) : d.correct(reviewed));
    expect((await d.cheque(d.first._id))!.status).toBe(door === "confirm" ? "CLEARED" : "CANCELLED");
    expect(await d.cheque(foreignId)).toEqual(foreign);
  });
});

test("correct is not offered while two cheques are held, and is offered again once one is returned", async () => {
  const d = await dealCheque("offer-two", false);
  const offered = async () =>
    (await d.owner.as.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))!
      .expectedPaymentCorrectable;
  expect(await offered()).toBe(true);
  const secondId = await insertCopy(d);
  expect(await offered()).toBe(false);
  await d.owner.as.mutation(api.collections.returnCheque, { orgId: d.orgId, chequeId: secondId });
  expect(await offered()).toBe(true);
});

describe("whoever may confirm is served enough to name the cheque, and no amount they may not see", () => {
  test("a confirm holder without finance access is served the cheque with its face not shown", async () => {
    const d = await dealCheque("b2-served", true);
    const paper = { id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "b2-served-1" };
    expect(await live(d, d.actors.confirmer.as)).toEqual({ kind: "ONE", ...paper, face: "NOT_SHOWN" });
    expect(await live(d)).toEqual({ kind: "ONE", ...paper, face: FACE });
    expect(await live(d, d.actors.viewer.as)).toEqual({ kind: "HIDDEN" });
  });

  test("a face sent by someone who is not shown it is refused alike, whether right, wrong or none", async () => {
    const d = await dealCheque("b2-guess", true);
    const sent = { expectedChequeId: d.first._id, expectedStatus: "HELD" };
    const before = await d.snapshot();
    const answers: unknown[] = [];
    for (const expectedFace of [FACE, { ...FACE, amountMinor: 1 }, null]) {
      const error = await d.confirm(key(), { ...sent, expectedFace }, d.actors.confirmer.as).then(() => "accepted", (e) => e.data);
      answers.push(error);
    }
    const refusal = { code: "CHEQUE_FACE_NOT_SHOWN", message: expect.any(String) };
    expect(answers).toEqual([refusal, refusal, refusal]);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
    expect(await d.snapshot()).toEqual(before);
  });

  test("the not-shown marker cannot be sent back as a face", async () => {
    const d = await dealCheque("b2-marker", true);
    const sent = { expectedChequeId: d.first._id, expectedFace: "NOT_SHOWN" };
    const before = await d.snapshot();
    await expect(d.confirm(key(), sent, d.actors.confirmer.as)).rejects.toThrow(/Validator error/);
    expect(await d.snapshot()).toEqual(before);
  });

  test("a confirm holder confirms with the id and status they were served", async () => {
    const d = await dealCheque("b2-confirm", true);
    const seen = await live(d, d.actors.confirmer.as);
    if (seen.kind !== "ONE") throw new Error(seen.kind);
    await d.confirm(key(), { expectedChequeId: seen.id, expectedStatus: seen.status }, d.actors.confirmer.as);
    expect((await d.cheque(d.first._id))!.status).toBe("CLEARED");
  });
});

type CustomerCheque = Awaited<ReturnType<typeof customerCheque>>;
type DealCheque = Awaited<ReturnType<typeof dealCheque>>;
type FaceDoorFixtures = { cheque: CustomerCheque; open: DealCheque; closed: DealCheque; bankAccountId: Id<"bankAccounts"> };
const WITHHELD = { expectedStatus: "HELD", expectedFace: null } as const;
const ids = (c: CustomerCheque) => ({ orgId: c.orgId, chequeId: c.chequeId, ...WITHHELD });

/** One call per public function that takes a face, each by a caller who is not shown it. */
const FACE_DOORS: Record<string, { on: "cheque" | "open" | "closed"; call: (f: FaceDoorFixtures) => Promise<unknown> }> = {
  "collections:depositCheque": {
    on: "cheque", call: ({ cheque: c }) => c.actors.blindManager.as.mutation(api.collections.depositCheque, ids(c)),
  },
  "collections:returnCheque": {
    on: "cheque", call: ({ cheque: c }) => c.actors.blindManager.as.mutation(api.collections.returnCheque, ids(c)),
  },
  "collections:clearCheque": {
    on: "cheque", call: ({ cheque: c, bankAccountId }) =>
      c.actors.blindManager.as.mutation(api.collections.clearCheque, { ...ids(c), bankAccountId, idempotencyKey: key() }),
  },
  "collections:replaceCheque": {
    on: "cheque", call: ({ cheque: c }) => c.actors.blindManager.as.mutation(api.collections.replaceCheque, {
      ...ids(c), bank: "Arab Bank", chequeNumber: "new", chequeDate: 1, amount: 100,
    }),
  },
  "applications:attestChequeFace": {
    on: "open", call: ({ open: d }) => d.actors.blindManager.as.mutation(api.applications.attestChequeFace, {
      orgId: d.orgId, chequeId: d.first._id, faceAmount: "1", note: "n", ...WITHHELD,
    }),
  },
  "applications:correctExpectedPayment": {
    on: "open", call: ({ open: d }) => d.actors.blindManager.as.mutation(api.applications.correctExpectedPayment, {
      orgId: d.orgId, applicationId: d.applicationId, reason: "r", expectedChequeId: d.first._id, ...WITHHELD,
    }),
  },
  "applications:confirmDisbursement": {
    on: "closed", call: ({ closed: d }) =>
      d.confirm(key(), { expectedChequeId: d.first._id, ...WITHHELD }, d.actors.confirmer.as),
  },
};

test("no door that takes a face accepts one from a caller who is not shown it", async () => {
  const cheque = await customerCheque("b2-doors");
  const fixtures: FaceDoorFixtures = {
    cheque, open: await dealCheque("b2-deal-open", false), closed: await dealCheque("b2-deal-closed", true),
    bankAccountId: await insertReceiptBank(cheque),
  };
  for (const { on, call } of Object.values(FACE_DOORS)) {
    await fixtures[on].refused(() => call(fixtures), "CHEQUE_FACE_NOT_SHOWN");
  }
});

/** Whether a function's exported argument validator names `expectedFace`. */
function takesExpectedFace(exportedArgs: string): boolean {
  const names = (node: unknown): boolean =>
    typeof node === "object" && node !== null &&
    Object.entries(node).some(([field, value]) => field === "expectedFace" || names(value));
  return names(JSON.parse(exportedArgs));
}

test("the census finds expectedFace at any depth of a validator", () => {
  const nested = mutationGeneric({
    args: {
      lines: v.array(v.union(v.number(), v.object({ reviewed: v.optional(v.object({ expectedFace: v.null() })) }))),
    },
    handler: async () => null,
  }) as unknown as { exportArgs: () => string };
  expect(takesExpectedFace(nested.exportArgs())).toBe(true);
});

test("every public function that takes expectedFace has a not-shown case", async () => {
  const taking: string[] = [];
  // Config modules declare no functions and do not load under the test runner.
  for (const [path, load] of Object.entries(MODULES)) {
    if (path.endsWith(".test.ts") || path.startsWith("./_generated/") || path.endsWith(".config.ts")) continue;
    for (const [name, value] of Object.entries((await (load as () => Promise<Record<string, unknown>>)()))) {
      const fn = value as { isPublic?: boolean; exportArgs?: () => string } | null | undefined;
      if (!fn?.isPublic || !fn.exportArgs) continue;
      if (takesExpectedFace(fn.exportArgs())) taking.push(`${path.slice(2, -3)}:${name}`);
    }
  }
  expect(taking.sort()).toEqual(Object.keys(FACE_DOORS).sort());
}, 120_000);

/** Takes the finance view away from one role of the dealership. */
const revokeFinanceView = (s: CustomerCheque | DealCheque, roleName: string) =>
  s.t.run(async (ctx) => {
    for (const role of (await ctx.db.query("roles").collect()).filter((row) => row.name === roleName)) {
      await ctx.db.patch(role._id, { permissions: role.permissions.filter((permission) => permission !== "view:finance") });
    }
  });

test("a retry after finance access is revoked is refused the same way by confirm and clear, and writes nothing", async () => {
  const cheque = await customerCheque("revoked-clear");
  const recorded = { amountMinor: 100_000, currency: "JOD" };
  await cheque.t.run((ctx) => ctx.db.patch(cheque.chequeId, recorded));
  const deal = await dealCheque("revoked-confirm", true);
  const commands = [
    {
      on: cheque, face: recorded,
      send: (idempotencyKey: string, expectedFace: typeof recorded | null) =>
        cheque.actors.reviewer.as.mutation(api.collections.clearCheque, {
          orgId: cheque.orgId, chequeId: cheque.chequeId, bankAccountId: cheque.bankAccountId, idempotencyKey,
          expectedStatus: "HELD", expectedFace,
        }),
    },
    {
      on: deal, face: FACE,
      send: (idempotencyKey: string, expectedFace: typeof recorded | null) =>
        deal.confirm(idempotencyKey, { expectedChequeId: deal.first._id, expectedStatus: "HELD", expectedFace },
          deal.actors.reviewer.as),
    },
  ];
  for (const { on, face, send } of commands) {
    const idempotencyKey = key();
    await send(idempotencyKey, face);
    await revokeFinanceView(on, "REVIEWER");
    for (const expectedFace of [face, { ...face, amountMinor: 1 }, null]) {
      await on.refused(() => send(idempotencyKey, expectedFace), "CHEQUE_FACE_NOT_SHOWN");
    }
  }
});

test("a system owner without an explicit view:finance is shown the face and may send it", async () => {
  const d = await dealCheque("owner-role", true);
  await revokeFinanceView(d, "OWNER");
  expect(await live(d)).toMatchObject({ kind: "ONE", face: FACE });
  await d.confirm(key(), named(d.first._id));
  expect((await d.cheque(d.first._id))!.status).toBe("CLEARED");
});

/** The cockpit's two answers about the deal's cheque: the live one, and the one an attestation would name. */
const served = async (d: DealCheque, as = d.owner.as) =>
  (await as.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))!.fcCheque;
/** A deal whose live cheque is a legacy one with no recorded face. */
async function legacyDeal(tag: string) {
  const d = await dealCheque(tag, false);
  await d.t.run((ctx) => ctx.db.patch(d.first._id, { amountMinor: undefined, currency: undefined }));
  return d;
}

describe("what each mix of permissions is served about the cheque", () => {
  type Seen = "none" | "paper" | "face";
  // [who, live cheque, attestation target]. "paper" = id, status, bank and number with the face not shown.
  test.each([
    ["viewer", "none", "none"],
    ["confirmer", "paper", "none"],
    ["blindManager", "paper", "paper"],
    ["financeViewer", "face", "none"],
    ["blindBoth", "paper", "paper"],
    ["financeManager", "face", "face"],
    ["financeConfirmer", "face", "none"],
    ["reviewer", "face", "face"],
  ] as const)("%s: live %s, attestation target %s", async (who, liveSeen, targetSeen) => {
    const d = await legacyDeal(`mix-${who.toLowerCase()}`);
    const paper = { id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: `mix-${who.toLowerCase()}-1` };
    const shape = (seen: Seen) => ({ ...paper, face: seen === "face" ? null : "NOT_SHOWN" });
    const answer = await served(d, d.actors[who].as);
    expect(answer.live).toEqual(liveSeen === "none" ? { kind: "HIDDEN" } : { kind: "ONE", ...shape(liveSeen) });
    expect(answer.attestTarget).toEqual(targetSeen === "none" ? null : shape(targetSeen));
  });

  test("with two live cheques the target is still served, and its holder without finance access can attest it", async () => {
    const d = await legacyDeal("target-two");
    await insertCopy(d, { amountMinor: 100_000, currency: "JOD" });
    const { live, attestTarget } = await served(d, d.actors.blindManager.as);
    expect(live).toEqual({ kind: "MANY" });
    expect(attestTarget).toEqual({
      id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "target-two-1", face: "NOT_SHOWN",
    });
    await d.actors.blindManager.as.mutation(api.applications.attestChequeFace, {
      orgId: d.orgId, chequeId: attestTarget!.id, faceAmount: "1", note: "read", expectedStatus: attestTarget!.status,
    });
    expect((await d.cheque(d.first._id))!.amountMinor).toBe(1000);
  });

  test("a finance manager without finance access is served the cheque while only correct is available", async () => {
    const d = await dealCheque("correct-only", false);
    expect(await served(d, d.actors.blindManager.as)).toEqual({
      live: { kind: "ONE", id: d.first._id, status: "HELD", bank: "Arab Bank", chequeNumber: "correct-only-1", face: "NOT_SHOWN" },
      attestTarget: null,
    });
    await d.t.run(async (ctx) => {
      await ctx.db.patch(d.first._id, { status: "CANCELLED" });
    });
    expect((await served(d, d.actors.blindManager.as)).live).toEqual({ kind: "NONE" });
  });

  test("a finance manager without finance access is served nothing while neither attest nor correct is available", async () => {
    const two = await dealCheque("neither-two", false);
    await insertCopy(two);
    const hidden = { live: { kind: "HIDDEN" }, attestTarget: null };
    expect(await served(two, two.actors.blindManager.as)).toEqual(hidden);
    expect((await served(two, two.actors.confirmer.as)).live).toEqual({ kind: "MANY" });
    // A cleared, unconfirmed cheque waits for accounting review: the screen offers neither action.
    const cleared = await dealCheque("neither-cleared", false);
    await cleared.t.run((ctx) => ctx.db.patch(cleared.first._id, { status: "CLEARED" }));
    expect(await served(cleared, cleared.actors.blindManager.as)).toEqual(hidden);
  });

  test("a system owner without an explicit manage:finance is still served the attestation target", async () => {
    const d = await legacyDeal("target-owner");
    await d.t.run(async (ctx) => {
      for (const role of (await ctx.db.query("roles").collect()).filter((row) => row.name === "OWNER")) {
        await ctx.db.patch(role._id, { permissions: role.permissions.filter((permission) => permission !== "manage:finance") });
      }
    });
    expect((await served(d)).attestTarget).toMatchObject({ id: d.first._id, face: null });
  });

  test("another organization's member is served nothing about the deal", async () => {
    const d = await legacyDeal("target-foreign");
    const orgId = await d.t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() });
      const userId = await ctx.db.insert("users", { clerkId: "other", email: "other@example.com", name: "other" });
      const roleId = await ctx.db.insert("roles", { orgId, name: "OTHER", permissions: PERMS });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return orgId;
    });
    const outsider = d.t.withIdentity({ subject: "other", clerkId: "other" });
    expect(await outsider.query(api.applications.dealCockpit, { orgId, applicationId: d.applicationId })).toBeNull();
    await expect(outsider.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))
      .rejects.toMatchObject({ data: { code: "UNAUTHORIZED" } });
  });
});
