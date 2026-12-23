/** What the two reviews of the customer facts asked for: invoice balances, foreign references, one deal, days, budget. */
import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

const AS_OF = Date.UTC(2026, 11, 22, 22, 30); // 01:30 on 23 December in Amman
const TODAY = Date.UTC(2026, 11, 23);
const DAY = 86_400_000;

async function seed() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"), { transactionLimits: true });
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Ours", createdAt: 1 });
    const otherOrgId = await ctx.db.insert("organizations", { name: "Theirs", createdAt: 1 });
    const userId = await ctx.db.insert("users", { clerkId: "alice", email: "a@example.com", name: "Alice" });
    const permissions = ["view:customers", "view:finance", "view:sales"];
    const roleId = await ctx.db.insert("roles", { orgId, name: "R", permissions });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    const car = {
      make: "Toyota", model: "Camry", year: 2017, mileage: 1, color: "white", fuelType: "Petrol",
      transmission: "Automatic", sellingPrice: 9800, status: "AVAILABLE" as const,
    };
    return {
      orgId, otherOrgId, userId,
      vehicleId: await ctx.db.insert("vehicles", { ...car, orgId }),
      foreignVehicleId: await ctx.db.insert("vehicles", { ...car, orgId: otherOrgId }),
      customerId: await ctx.db.insert("customers", { orgId, firstName: "Sara", lastName: "K" }),
      foreignCustomerId: await ctx.db.insert("customers", { orgId: otherOrgId, firstName: "Foreign", lastName: "F" }),
    };
  });
  const { orgId, userId, vehicleId, customerId } = ids;
  const sale = (fields: Partial<Doc<"sales">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("sales", {
        orgId, vehicleId, customerId, salespersonId: userId, salePrice: 9800, saleDate: 1, status: "COMPLETED", ...fields,
      })
    );
  const debt = (fields: Partial<Doc<"receivables">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("receivables", {
        orgId, customerId, sourceType: "OTHER", title: "Instalment", originalAmount: 100, outstandingAmount: 100,
        dueDate: TODAY, status: "OPEN", createdBy: userId, createdAt: 1, updatedAt: 1, ...fields,
      })
    );
  /** An invoice document, with `paid` fils already allocated to it. */
  async function invoice(sourceId: string, fields: Partial<Doc<"receivableDocuments">> = {}, paid = 0) {
    return await t.run(async (ctx) => {
      const documentId = await ctx.db.insert("receivableDocuments", {
        orgId, documentType: "INVOICE", documentNumber: "REC-1", payerType: "CUSTOMER", customerId,
        sourceType: "sales", sourceId, originalAmountMinor: 3_000_000, currency: "JOD", scale: 3,
        issueDate: 1, dueDate: TODAY - DAY, status: "OPEN", createdBy: userId, createdAt: 1, ...fields,
      });
      if (paid) {
        const paymentId = await ctx.db.insert("canonicalPayments", {
          orgId, direction: "IN", method: "CASH", amountMinor: paid, currency: "JOD", scale: 3, status: "SETTLED",
          idempotencyKey: documentId, createdBy: userId, createdAt: 1,
        });
        await ctx.db.insert("paymentAllocations", {
          orgId, paymentId, receivableDocumentId: documentId, amountMinor: paid, currency: "JOD", scale: 3,
          allocationDate: 1, status: "ACTIVE", createdBy: userId, createdAt: 1,
        });
      }
      return documentId;
    });
  }
  const alice = t.withIdentity({ subject: "alice" });
  const list = async () => (await alice.query(api.customerFacts.forList, { orgId, customerIds: [customerId], asOf: AS_OF })).rows[0];
  const page = () => alice.query(api.customerFacts.forCustomer, { orgId, customerId, asOf: AS_OF });
  const totals = () => alice.query(api.customerFacts.totals, { orgId, asOf: AS_OF });
  return { t, ...ids, sale, debt, invoice, list, page, totals };
}

/** The list, the page and the totals must give one answer. */
async function expectOwed(s: Awaited<ReturnType<typeof seed>>, owed: Record<string, number>) {
  expect((await s.list()).owed).toMatchObject({ ...owed, complete: true });
  expect((await s.page()).owed).toMatchObject({ ...owed, complete: true });
  expect((await s.totals()).owing).toMatchObject({ amount: owed.amount, late: owed.late, complete: true });
}

describe("what is still owed on car invoices", () => {
  test("a cash sale with an approved balance, then after part payment", async () => {
    const s = await seed();
    await s.invoice(await s.sale());
    await expectOwed(s, { amount: 3000, late: 3000, count: 1, invoices: 3000, collections: 0 });

    const t = await seed();
    await t.invoice(await t.sale(), { status: "PARTIALLY_PAID", dueDate: TODAY + DAY }, 1_200_000);
    await expectOwed(t, { amount: 1800, late: 0, invoices: 1800 });
    expect((await t.page()).owed!.items[0]).toMatchObject({ source: "INVOICE", outstandingAmount: 1800, vehicle: "2017 Toyota Camry" });
  });

  test("a cancelled sale owes nothing", async () => {
    const s = await seed();
    await s.invoice(await s.sale({ status: "CANCELLED" }), { status: "CANCELLED" });
    await expectOwed(s, { amount: 0, late: 0, count: 0 });
  });

  test("on a financed sale only the customer's share counts, never the finance company's", async () => {
    const s = await seed();
    const saleId = await s.sale();
    await s.invoice(saleId, { originalAmountMinor: 500_000 });
    await s.invoice("application-1", { sourceType: "financeApplications", payerType: "FINANCE_COMPANY", customerId: s.customerId });
    await expectOwed(s, { amount: 500, late: 500, count: 1 });
  });

  test("one debt is counted once: the collections row's mirror, and an old row that names a sale", async () => {
    const s = await seed();
    const receivableId = await s.debt({ outstandingAmount: 100 });
    await s.invoice(receivableId, { sourceType: "legacy_receivable", originalAmountMinor: 100_000 });
    const saleId = await s.sale();
    await s.debt({ saleId, outstandingAmount: 40 });
    await s.invoice(saleId, { originalAmountMinor: 40_000 });
    await expectOwed(s, { amount: 140, count: 2, collections: 140, invoices: 0, late: 0 });
  });
});

describe("references into another organisation", () => {
  test("keep the amount and give no foreign id or name", async () => {
    const s = await seed();
    const foreignSale = await s.sale({ orgId: s.otherOrgId });
    await s.debt({ saleId: foreignSale, vehicleId: s.foreignVehicleId, outstandingAmount: 5 });
    await s.debt({ customerId: s.foreignCustomerId, outstandingAmount: 7 });
    await s.invoice("x", { orgId: s.otherOrgId });
    await s.t.run(async (ctx) => {
      const quoteId = await ctx.db.insert("quotes", {
        orgId: s.otherOrgId, customerId: s.customerId, vehicleId: s.foreignVehicleId, vehiclePrice: 1,
        downPayment: 0, termMonths: 0, status: "DRAFT", createdBy: s.userId, createdAt: 1,
      });
      await ctx.db.insert("financeApplications", {
        orgId: s.otherOrgId, quoteId, customerId: s.customerId, vehicleId: s.foreignVehicleId,
        salespersonId: s.userId, status: "APPROVED", createdAt: 1, updatedAt: 1,
      });
    });
    await s.sale({ vehicleId: s.foreignVehicleId, status: "PENDING" });

    const page = await s.page();
    expect(page.owed).toMatchObject({ amount: 5, complete: true });
    expect(page.deals!.rows.map((row) => [row.kind, row.vehicle])).toEqual([["SALE", null]]);
    const totals = await s.totals();
    expect(totals.owing).toMatchObject({ amount: 12, customers: 2 });
    const sent = JSON.stringify([page, totals, await s.list()]);
    for (const hidden of [foreignSale, s.foreignCustomerId, s.foreignVehicleId, "Foreign"]) expect(sent).not.toContain(hidden);
  });
});

test("one deal with two cars is one deal", async () => {
  const s = await seed();
  const dealId = await s.t.run((ctx) =>
    ctx.db.insert("commercialDeals", { kind: "WALK_IN", orgId: s.orgId, createdBy: s.userId, walkInSaleNumber: 1 })
  );
  const secondCar = await s.t.run(async (ctx) => {
    const { _id, _creationTime, ...car } = (await ctx.db.get(s.vehicleId))!;
    return await ctx.db.insert("vehicles", car);
  });
  await s.sale({ dealId, status: "PENDING" });
  await s.sale({ dealId, status: "PENDING", vehicleId: secondCar });
  expect((await s.list()).deal).toMatchObject({ more: 0, open: { moreVehicles: 1 } });
  expect((await s.page()).deals!.rows).toHaveLength(1);
});

test("a due date stored as a moment is read as the dealership's day", async () => {
  const s = await seed();
  await s.debt({ dueDate: AS_OF }); // already 23 December in Amman, the day asked about
  await s.invoice(await s.sale(), { dueDate: AS_OF - DAY });
  await expectOwed(s, { amount: 3100, late: 3000 });
});

test("large rows stop the read before the transaction's limit, and every answer says so", async () => {
  const s = await seed();
  for (let i = 0; i < 18; i++) await s.debt({ notes: "x".repeat(900_000) });
  expect((await s.list()).owed).toMatchObject({ complete: false });
  expect((await s.page()).owed).toMatchObject({ complete: false });
  expect((await s.totals()).owing).toMatchObject({ complete: false });
}, 60_000);
