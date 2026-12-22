/**
 * SCRUM-1195: at most one live postDatedCheques row per organisation, bank and cheque number, whether the row was
 * made by registration or by replacement. A re-date of the same paper keeps its number.
 */
import { describe, expect, test } from "vitest";
import { convexTestWithComponents, registerHandover } from "../test-utils/convexTest";
import { approved, G, legacyFinancingMinor, SCALE, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { api } from "./_generated/api";
import { hasActiveDuplicateCheque } from "./collections/chequeLifecycle";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const MODULES = import.meta.glob("./**/*.ts");
const PERMS = [
  "create:sales", "view:sales", "view:vehicles", "edit:vehicles", "view:customers", "approve:requests",
  "view:finance_applications", "create:finance_application", "review:finance_application", "approve:finance_application",
  "verify:finance_documents", "register:vehicle_handover", "register:expected_payment", "manage:finance", "view:finance",
];
const seed = (tag: string) =>
  seedFinancedDealership(tag, { modules: MODULES, ownerPerms: PERMS, actors: {}, label: "S1195", vinPrefix: "VIN1195" });

describe("SCRUM-1195 a replacement cheque cannot reuse another cheque's bank and number", () => {
  const BANK = "Arab Bank";

  async function setupTwoCheques() {
    const s = await seed("two");
    const register = (chequeNumber: string) =>
      s.owner.as.mutation(api.collections.registerCheque, {
        orgId: s.orgId, customerId: s.customerId, bank: BANK, chequeNumber,
        chequeDate: Date.now() + 3 * 86_400_000, amount: 500,
      });
    const replace = (chequeId: Id<"postDatedCheques">, chequeNumber: string, bank = BANK) =>
      s.owner.as.mutation(api.collections.replaceCheque, {
        orgId: s.orgId, chequeId, bank, chequeNumber, chequeDate: Date.now() + 9 * 86_400_000, amount: 500,
      });
    const snapshot = () => s.t.run(async (ctx) => ({
      cheques: await ctx.db.query("postDatedCheques").collect(),
      receivables: await ctx.db.query("receivables").collect(),
      payments: await ctx.db.query("collectionPayments").collect(),
      reminders: await ctx.db.query("collectionReminders").collect(),
      events: await ctx.db.query("accountingEvents").collect(),
      journals: await ctx.db.query("journalEntries").collect(),
      notifications: await ctx.db.query("notifications").collect(),
    }));
    return { t: s.t, register, replace, snapshot, a: await register("A-1"), b: await register("B-1") };
  }

  test.each([
    ["the same text", "B-1", BANK],
    ["padded text", "  B-1 ", ` ${BANK} `],
  ])("replacing A with B's details (%s) is refused and nothing changes", async (_label, chequeNumber, bank) => {
    const s = await setupTwoCheques();
    const before = await s.snapshot();

    await expect(s.replace(s.a, chequeNumber, bank)).rejects.toMatchObject({
      data: { code: "CHEQUE_DUPLICATE_BANK_NUMBER", message: "A cheque with this bank and number already exists." },
    });
    expect(await s.snapshot()).toEqual(before);
  });

  test("the same cheque can be re-dated twice, and its number stays closed to any other cheque", async () => {
    const s = await setupTwoCheques();
    const second = await s.replace(s.a, "A-1");
    const third = await s.replace(second, "A-1");

    const rows = (await s.snapshot()).cheques.filter((c) => c.chequeNumber === "A-1");
    expect(rows.map((c) => c.status)).toEqual(["REPLACED", "REPLACED", "HELD"]);
    await expect(s.replace(s.b, "A-1")).rejects.toMatchObject({ data: { code: "CHEQUE_DUPLICATE_BANK_NUMBER" } });
    await expect(s.register("A-1")).rejects.toThrow("A cheque with this bank and number already exists.");
    expect(third).not.toBe(second);
  });

  test("a chain may go back to an earlier paper of its own", async () => {
    const s = await setupTwoCheques();
    const second = await s.replace(s.a, "A-2");
    await expect(s.replace(second, "A-1")).resolves.toBeTruthy();
  });

  test("another cheque's replaced number is still refused", async () => {
    const s = await setupTwoCheques();
    await s.replace(s.b, "B-2");
    await expect(s.replace(s.a, "B-1")).rejects.toMatchObject({ data: { code: "CHEQUE_DUPLICATE_BANK_NUMBER" } });
  });

  // A link excuses only a REPLACED row (or the row being replaced), inside one organisation and customer.
  test.each(["stale link on a HELD row", "self-link", "loop", "another customer's row", "another organisation's row"])(
    "a number stays held through a %s", async (shape) => {
      const s = await setupTwoCheques();
      await s.t.run(async (ctx) => {
        const b = (await ctx.db.get(s.b))!;
        const { _id, _creationTime, ...copy } = b;
        const replaced = { ...copy, status: "REPLACED" as const };
        if (shape === "stale link on a HELD row") return ctx.db.patch(s.b, { replacementChequeId: s.a });
        if (shape === "self-link") return ctx.db.patch(s.b, { status: "REPLACED", replacementChequeId: s.b });
        if (shape === "loop") {
          const other = await ctx.db.insert("postDatedCheques", { ...replaced, chequeNumber: "L-2", replacementChequeId: s.b });
          return ctx.db.patch(s.b, { status: "REPLACED", replacementChequeId: other });
        }
        const foreign = shape === "another customer's row"
          ? { customerId: await ctx.db.insert("customers", { orgId: b.orgId, firstName: "Other", lastName: "Buyer" }) }
          : { orgId: await ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() }) };
        const middle = await ctx.db.insert("postDatedCheques", {
          ...replaced, ...foreign, chequeNumber: "M-1", replacementChequeId: s.a,
        });
        return ctx.db.patch(s.b, { status: "REPLACED", replacementChequeId: middle });
      });
      const before = await s.snapshot();
      await expect(s.replace(s.a, "B-1")).rejects.toMatchObject({ data: { code: "CHEQUE_DUPLICATE_BANK_NUMBER" } });
      expect(await s.snapshot()).toEqual(before);
    });

  test.each([["cancelled", { status: "CANCELLED" as const }], ["deleted", { isDeleted: true }]])(
    "a %s cheque does not hold its number", async (_label, patch) => {
      const s = await setupTwoCheques();
      await s.t.run((ctx) => ctx.db.patch(s.b, patch));
      await expect(s.replace(s.a, "B-1")).resolves.toBeTruthy();
    });

  test("another organisation's cheque does not hold the number", async () => {
    const s = await setupTwoCheques();
    await s.t.run(async (ctx) => {
      const otherOrg = await ctx.db.insert("organizations", { name: "Other Dealer", createdAt: Date.now() });
      const row = (await ctx.db.get(s.b))!;
      const { _id, _creationTime, ...copy } = row;
      await ctx.db.insert("postDatedCheques", { ...copy, orgId: otherOrg, chequeNumber: "Z-9" });
    });
    await expect(s.replace(s.a, "Z-9")).resolves.toBeTruthy();
  });
});

describe("SCRUM-1195 the chain walk reads each row once", () => {
  /**
   * `held` REPLACED rows numbered A-1 feed a `tail` of differently numbered REPLACED rows that ends at the row being
   * replaced. With `tail` 0 they are one chain of re-dates that keeps its number.
   */
  async function walk(held: number, tail: number) {
    const t = convexTestWithComponents(schema, MODULES, { transactionLimits: true });
    return await t.run(async (ctx) => {
      const orgId = await ctx.db.insert("organizations", { name: "Chain Dealer", createdAt: Date.now() });
      const userId = await ctx.db.insert("users", { clerkId: "chain", email: "chain@example.com", name: "Chain" });
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Long", lastName: "Chain" });
      const add = (chequeNumber: string, next?: Id<"postDatedCheques">) =>
        ctx.db.insert("postDatedCheques", {
          orgId, customerId, bank: "Arab Bank", chequeNumber, chequeDate: 1, amount: 1,
          status: next ? "REPLACED" : "HELD", replacementChequeId: next, createdBy: userId, createdAt: 1, updatedAt: 1,
        });
      const replacing = await add("A-1");
      let end = replacing;
      for (let i = 0; i < tail; i++) end = await add(`T-${i}`, end);
      let previous = end;
      for (let i = 0; i < held; i++) {
        const row = await add("A-1", previous);
        if (tail === 0) previous = row;
      }
      const start = (await ctx.meta.getTransactionMetrics()).documentsRead.used;
      const duplicate = await hasActiveDuplicateCheque(ctx, { orgId, bank: "Arab Bank", chequeNumber: "A-1", replacing });
      return { duplicate, reads: (await ctx.meta.getTransactionMetrics()).documentsRead.used - start };
    });
  }

  test("a long chain costs one read per row", async () => {
    expect(await walk(142, 0)).toEqual({ duplicate: false, reads: 143 });
  });

  test("rows sharing a tail do not walk it again", async () => {
    expect(await walk(40, 40)).toEqual({ duplicate: false, reads: 81 });
  });
});

describe("SCRUM-1195 a finance-company cheque replacement", () => {
  test("cannot take another cheque's bank and number, and can still be re-dated on its own", async () => {
    const s = await seed("fc");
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
    await s.owner.as.mutation(api.applications.registerExpectedPayment, {
      orgId, applicationId, method: "CHEQUE", expectedDate: Date.now(),
      chequeDetails: { bank: "Arab Bank", chequeNumber: "FC-1" }, faceAmount: (G / SCALE).toFixed(3),
    });
    const rows = () => s.t.run(async (ctx) =>
      (await ctx.db.query("postDatedCheques").withIndex("by_application", (q) => q.eq("applicationId", applicationId)).collect())
        .sort((a, b) => a._creationTime - b._creationTime));
    const [fc] = await rows();
    const now = Date.now();
    await s.t.run((ctx) =>
      ctx.db.insert("postDatedCheques", {
        orgId, customerId: s.customerId, bank: "Arab Bank", chequeNumber: "OTHER-1",
        chequeDate: now, amount: 5, status: "HELD", createdBy: s.owner.userId, createdAt: now, updatedAt: now,
      })
    );
    const replace = (chequeId: Id<"postDatedCheques">, chequeNumber: string) =>
      s.owner.as.mutation(api.collections.replaceCheque, {
        orgId, chequeId, bank: "Arab Bank", chequeNumber, chequeDate: now + 86_400_000,
        faceAmount: (G / SCALE).toFixed(3),
      });

    await expect(replace(fc._id, "OTHER-1")).rejects.toMatchObject({ data: { code: "CHEQUE_DUPLICATE_BANK_NUMBER" } });
    expect(await rows()).toEqual([fc]);

    await replace(await replace(fc._id, "FC-1"), "FC-1");
    expect((await rows()).map((c) => c.status)).toEqual(["REPLACED", "REPLACED", "HELD"]);
  });
});
