/** One dealership, one car and one customer for the customer-facts tests, with another organisation beside it. */
import { expect } from "vitest";
import { convexTestWithComponents } from "./convexTest";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";

export const AS_OF = Date.UTC(2026, 11, 22, 22, 30); // 01:30 on 23 December in Amman
export const TODAY = Date.UTC(2026, 11, 23);
export const DAY = 86_400_000;

export async function seedCustomerFacts() {
  const t = convexTestWithComponents(schema, import.meta.glob("../convex/**/*.*s"), { transactionLimits: true });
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
      secondVehicleId: await ctx.db.insert("vehicles", { ...car, orgId }),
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
  /** `amountMinor` fils allocated to an invoice. */
  const allocate = (
    documentId: Doc<"receivableDocuments">["_id"],
    amountMinor: number,
    fields: Partial<Doc<"paymentAllocations">> = {}
  ) =>
    t.run(async (ctx) => {
      const paymentId = await ctx.db.insert("canonicalPayments", {
        orgId, direction: "IN", method: "CASH", amountMinor, currency: "JOD", scale: 3, status: "SETTLED",
        idempotencyKey: documentId, createdBy: userId, createdAt: 1,
      });
      await ctx.db.insert("paymentAllocations", {
        orgId, paymentId, receivableDocumentId: documentId, amountMinor, currency: "JOD", scale: 3,
        allocationDate: 1, status: "ACTIVE", createdBy: userId, createdAt: 1, ...fields,
      });
    });
  /** An invoice document, with `paid` fils already allocated to it. */
  async function invoice(sourceId: string, fields: Partial<Doc<"receivableDocuments">> = {}, paid = 0) {
    const documentId = await t.run((ctx) =>
      ctx.db.insert("receivableDocuments", {
        orgId, documentType: "INVOICE", documentNumber: "REC-1", payerType: "CUSTOMER", customerId,
        sourceType: "sales", sourceId, originalAmountMinor: 3_000_000, currency: "JOD", scale: 3,
        issueDate: 1, dueDate: TODAY - DAY, status: "OPEN", createdBy: userId, createdAt: 1, ...fields,
      })
    );
    if (paid) await allocate(documentId, paid);
    return documentId;
  }
  const alice = t.withIdentity({ subject: "alice" });
  const list = async () => (await alice.query(api.customerFacts.forList, { orgId, customerIds: [customerId], asOf: AS_OF })).rows[0];
  const page = () => alice.query(api.customerFacts.forCustomer, { orgId, customerId, asOf: AS_OF });
  const totals = () => alice.query(api.customerFacts.totals, { orgId, asOf: AS_OF });
  return { t, alice, ...ids, sale, debt, invoice, allocate, list, page, totals };
}

/** The list, the page and the totals must give one answer. */
export async function expectOwed(
  s: Awaited<ReturnType<typeof seedCustomerFacts>>,
  owed: Record<string, number>,
  complete = true
) {
  expect((await s.list()).owed).toMatchObject({ ...owed, complete });
  expect((await s.page()).owed).toMatchObject({ ...owed, complete });
  const { amount, late } = owed;
  expect((await s.totals()).owing).toMatchObject({ amount, ...(late !== undefined && { late }), complete });
}
