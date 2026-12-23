/** Which record is the authority for a debt, and what is withheld when a figure cannot be stood behind. */
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { AS_OF, expectOwed, seedCustomerFacts as seed, TODAY } from "../test-utils/customerFactsSeed";

describe("an old collections row that names a sale", () => {
  test("gives way to that sale's open invoice, and says so when the two differ", async () => {
    const s = await seed();
    const saleId = await s.sale();
    await s.debt({ saleId, outstandingAmount: 40 });
    await s.invoice(saleId);
    await expectOwed(s, { amount: 3000, count: 1, invoices: 3000, collections: 0 }, false);
  });

  test("is counted once without a warning when the amounts agree", async () => {
    const s = await seed();
    const saleId = await s.sale();
    await s.debt({ saleId, outstandingAmount: 3000 });
    await s.invoice(saleId);
    await expectOwed(s, { amount: 3000, count: 1, invoices: 3000, collections: 0 });
  });

  test("hides nothing when it names another customer's sale", async () => {
    const s = await seed();
    const otherId = await s.t.run((ctx) =>
      ctx.db.insert("customers", { orgId: s.orgId, firstName: "Omar", lastName: "K" })
    );
    const saleId = await s.sale({ customerId: otherId });
    await s.invoice(saleId, { customerId: otherId });
    await s.debt({ saleId, outstandingAmount: 40 });
    expect((await s.list()).owed).toMatchObject({ amount: 40, collections: 40, complete: true });
    expect((await s.totals()).owing).toMatchObject({ amount: 3040, customers: 2, complete: true });
  });
});

describe("what cannot be stood behind is not added, and the answer says so", () => {
  test("a refunded collections row that still shows money open", async () => {
    const s = await seed();
    await s.debt({ status: "REFUNDED", outstandingAmount: 100 });
    await expectOwed(s, { amount: 0, count: 0 }, false);
  });

  test("a refunded row with nothing open changes nothing", async () => {
    const s = await seed();
    await s.debt({ status: "REFUNDED", outstandingAmount: 0 });
    await expectOwed(s, { amount: 0, count: 0 });
  });

  test("an invoice in another currency than the dealership's", async () => {
    const s = await seed();
    await s.debt();
    await s.invoice(await s.sale(), { currency: "USD", scale: 2, originalAmountMinor: 500_000 });
    await expectOwed(s, { amount: 100, count: 1, invoices: 0 }, false);
  });

  test("an invoice with more allocations than are read", async () => {
    const s = await seed();
    const documentId = await s.invoice(await s.sale());
    for (let i = 0; i < 201; i++) await s.allocate(documentId, 1);
    await expectOwed(s, { amount: 0, invoices: 0 }, false);
  }, 60_000);
});

test("only an allocation of this organisation in the invoice's currency pays the invoice", async () => {
  const s = await seed();
  const documentId = await s.invoice(await s.sale(), { dueDate: TODAY });
  await s.allocate(documentId, 1_000_000, { orgId: s.otherOrgId });
  await s.allocate(documentId, 500_000, { currency: "USD" });
  await s.allocate(documentId, 200_000);
  await expectOwed(s, { amount: 2800, invoices: 2800, late: 0 });
});

test("customer and car lookups stop before the transaction's limit instead of failing the call", async () => {
  const s = await seed();
  const large = "x".repeat(900_000);
  const customerIds = [];
  for (let i = 0; i < 20; i++) {
    const customerId = await s.t.run((ctx) =>
      ctx.db.insert("customers", { orgId: s.orgId, firstName: "Big", lastName: "K", address: large })
    );
    customerIds.push(customerId);
    await s.debt({ customerId });
  }
  const list = await s.alice.query(api.customerFacts.forList, { orgId: s.orgId, customerIds, asOf: AS_OF });
  expect(list.rows).toHaveLength(20); // guardrail-4-fixture: the twenty customers seeded
  expect(list.rows.at(-1)!.owed).toMatchObject({ complete: false });
  expect((await s.totals()).owing).toMatchObject({ complete: false });
}, 60_000);

test("an open application for several cars says how many", async () => {
  const s = await seed();
  await s.t.run(async (ctx) => {
    const { orgId, customerId, userId, vehicleId, secondVehicleId } = s;
    const quoteId = await ctx.db.insert("quotes", {
      orgId, customerId, vehicleId, vehiclePrice: 1, downPayment: 0, termMonths: 0, status: "ACCEPTED",
      createdBy: userId, createdAt: 1,
    });
    await ctx.db.insert("financeApplications", {
      orgId, quoteId, customerId, vehicleId, salespersonId: userId, status: "APPROVED", createdAt: 1, updatedAt: 1,
      vehicleItems: [vehicleId, secondVehicleId].map((id) => ({ vehicleId: id, unitPrice: 1 })),
    });
  });
  expect((await s.list()).deal!.open).toMatchObject({ kind: "APPLICATION", moreVehicles: 1 });
  expect((await s.page()).deals!.rows).toMatchObject([{ moreVehicles: 1 }]);
});
