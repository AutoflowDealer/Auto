/**
 * SCRUM-974 (+520, 518, 823): a cheque action applies only to the cheque, in the state, that the operator reviewed
 * (docs/adr/2026-12-22-scrum974-cheque-identity.md). Every refusal is compared against EVERY table.
 *
 * Evidence boundary: convex-test serializes transactions, so the race between two commands is not exercised here.
 *
 * NON-PILOT-CERTIFYING: opens the post-delivery door to test the cleared-cheque return behind the block.
 */
import { convexTestWithComponents, registerHandover } from "../test-utils/convexTest";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import {
  approved, finalizeAsOwner, G, insertReceiptBank, legacyFinancingMinor, SCALE, seedFinancedDealership,
} from "../test-utils/financedDealFixture";
import { describe, expect, test, vi } from "vitest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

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
    modules: MODULES, ownerPerms: PERMS, actors: { viewer: ["view:sales"] }, label: "S974", vinPrefix: "VIN974",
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
type Seeded = Awaited<ReturnType<typeof seed>>;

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
  return { ...s, chequeId, deposit, giveBack, replace, clear, giveBackCleared, softDelete };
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
  const confirm = (idempotencyKey: string, reviewed: object = {}) =>
    s.owner.as.mutation(api.applications.confirmDisbursement, {
      orgId, applicationId, disbursedAmountMinor: G, bankAccountId, idempotencyKey, ...reviewed,
    });
  const correct = (reviewed: object = {}) =>
    s.owner.as.mutation(api.applications.correctExpectedPayment, {
      orgId, applicationId, reason: "Cheque exchanged", ...reviewed,
    });
  const [first] = await rows();
  return { ...s, applicationId, register, rows, confirm, correct, first };
}
const named = (chequeId: Id<"postDatedCheques"> | null) => ({
  expectedChequeId: chequeId, expectedStatus: "HELD", expectedFace: FACE,
});

describe.each(["deposit", "giveBack", "replace"] as const)("customer cheque %s", (door) => {
  test.each([
    ["the status", { expectedStatus: "DEPOSITED", expectedFace: null }],
    ["the face", { expectedStatus: "HELD", expectedFace: FACE }],
  ])("is refused when %s differs from what was reviewed", async (_label, reviewed) => {
    const c = await customerCheque(`stale-${door}`);
    await c.refused(() => c[door](reviewed));
  });

  test("applies when it matches, and for a client that sends nothing", async () => {
    for (const reviewed of [{ expectedStatus: "HELD", expectedFace: null }, {}]) {
      const c = await customerCheque(`ok-${door}`);
      await c[door](reviewed);
      expect((await c.cheque(c.chequeId))!.status).not.toBe("HELD");
    }
  });
});

// Deposit and clear refused a deleted row already.
test.each(["giveBack", "replace"] as const)("a deleted customer cheque refuses %s", async (door) => {
  const c = await customerCheque(`del-${door}`);
  await c.softDelete();
  await c.refused(() => c[door](), "CHEQUE_NOT_FOUND");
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
    await d.t.run(async (ctx) => {
      const { _id, _creationTime, ...copy } = (await ctx.db.get(d.first._id))!;
      await ctx.db.insert("postDatedCheques", { ...copy, chequeNumber: "correct-two-9" });
    });
    await d.refused(() => d.correct(), "FINANCE_CONFIRM_MULTIPLE_LIVE_CHEQUES");
    await expect(d.correct()).rejects.toMatchObject({ data: { message: expect.stringContaining("correcting the payment") } });
    await d.refused(() => d.correct(named(d.first._id)), "FINANCE_CONFIRM_MULTIPLE_LIVE_CHEQUES");
  });
});

describe.each(["confirm", "correct"] as const)("%s with a reviewed state that names no cheque", (door) => {
  test.each([
    ["a status", { expectedStatus: "HELD" }],
    ["a face", { expectedFace: null }],
    ["no cheque and a status", { expectedChequeId: null, expectedStatus: "HELD" }],
    ["no cheque and a face", { expectedChequeId: null, expectedFace: FACE }],
  ])("is refused as invalid when it sends %s", async (_label, reviewed) => {
    const d = await dealCheque(`partial-${door}`, door === "confirm");
    await d.refused(() => (door === "confirm" ? d.confirm(key(), reviewed) : d.correct(reviewed)), "VALIDATION_FAILED");
  });
});
describe("what the screens read before acting", () => {
  const live = async (d: Awaited<ReturnType<typeof dealCheque>>, as = d.owner.as) =>
    (await as.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))!.fcCheque.live;
  const insertCopy = (d: Awaited<ReturnType<typeof dealCheque>>, patch: object) =>
    d.t.run(async (ctx) => {
      const { _id, _creationTime, ...copy } = (await ctx.db.get(d.first._id))!;
      await ctx.db.insert("postDatedCheques", { ...copy, chequeNumber: "copy", ...patch });
    });

  test("one live cheque, with and without a recorded face", async () => {
    const d = await dealCheque("read-one", false);
    expect(await live(d)).toEqual({ kind: "ONE", id: d.first._id, status: "HELD", face: FACE });
    await d.t.run((ctx) => ctx.db.patch(d.first._id, { amountMinor: undefined, currency: undefined }));
    expect(await live(d)).toEqual({ kind: "ONE", id: d.first._id, status: "HELD", face: null });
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
    expect(await live(d)).toEqual({ kind: "ONE", id: d.first._id, status: "HELD", face: FACE });
    const foreign = (await d.rows()).find((row) => row.orgId === otherOrg)!;
    await d.refused(() => d.correct(named(foreign._id)));
  });

  test.each(["confirm", "correct"] as const)("what the cockpit serves is accepted by %s, and refused after the cheque changes", async (door) => {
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
    expect((await d.cheque(d.first._id))!.status).not.toBe("HELD");
  });

  test.each([["with a face", { amountMinor: 100_000, currency: "JOD" }], ["without a face", {}]])(
    "a sale-invoice cheque row carries its face %s", async (_label, face) => {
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
      expect(listed.page.map((row) => row.face)).toEqual(["amountMinor" in face ? face : null]);
    });
});

describe("a row of another organization is not a cheque of this deal", () => {
  test.each([
    ["correct", "HELD"], ["correct", "DEPOSITED"], ["correct", "CLEARED"], ["confirm", "HELD"], ["confirm", "CLEARED"],
  ] as const)("%s acts on what the cockpit served beside a foreign %s row, and never touches it", async (door, status) => {
    const d = await dealCheque(`foreign-${door}-${status}`, door === "confirm");
    const foreignId = await d.t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() });
      const { _id, _creationTime, ...copy } = (await ctx.db.get(d.first._id))!;
      return await ctx.db.insert("postDatedCheques", { ...copy, orgId, chequeNumber: "foreign", status });
    });
    const foreign = await d.cheque(foreignId);
    const seen = (await d.owner.as.query(api.applications.dealCockpit, { orgId: d.orgId, applicationId: d.applicationId }))!.fcCheque.live;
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
  const secondId = await d.t.run(async (ctx) => {
    const { _id, _creationTime, ...copy } = (await ctx.db.get(d.first._id))!;
    return await ctx.db.insert("postDatedCheques", { ...copy, chequeNumber: "offer-two-9" });
  });
  expect(await offered()).toBe(false);
  await d.owner.as.mutation(api.collections.returnCheque, { orgId: d.orgId, chequeId: secondId });
  expect(await offered()).toBe(true);
});
