/** What the two reviews of the customer facts asked for: invoice balances, foreign references, one deal, days, budget. */
import { describe, expect, test } from "vitest";
import { AS_OF, DAY, expectOwed, seedCustomerFacts as seed, TODAY } from "../test-utils/customerFactsSeed";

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
    await s.invoice("application-1", { sourceType: "finance_application", payerType: "FINANCE_COMPANY", customerId: s.customerId });
    await expectOwed(s, { amount: 500, late: 500, count: 1 });
  });

  test("one debt is counted once: the collections row's mirror, and an old row that names a sale", async () => {
    const s = await seed();
    const receivableId = await s.debt({ outstandingAmount: 100 });
    await s.invoice(receivableId, { sourceType: "legacy_receivable", originalAmountMinor: 100_000 });
    const saleId = await s.sale();
    await s.debt({ saleId, outstandingAmount: 40 });
    await s.invoice(saleId, { originalAmountMinor: 40_000 });
    await expectOwed(s, { amount: 140, count: 2, collections: 100, invoices: 40, late: 40 });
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
  expect((await s.page()).deals!.rows).toHaveLength(1);});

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
