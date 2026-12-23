import { describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const DAY = 86_400_000;
const AS_OF = Date.UTC(2026, 11, 22, 22, 30); // 01:30 on 23 December in Amman
const TODAY = Date.UTC(2026, 11, 23); // the calendar key of that day
const ALL = ["view:customers", "create:customers", "view:finance", "view:sales"];

async function seed() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"), { transactionLimits: true });
  async function tenant(subject: string, permissions: string[], existing?: Id<"organizations">) {
    return await t.run(async (ctx) => {
      const orgId = existing ?? (await ctx.db.insert("organizations", { name: subject, createdAt: 1 }));
      const userId = await ctx.db.insert("users", { clerkId: subject, email: `${subject}@example.com`, name: subject });
      const roleId = await ctx.db.insert("roles", { orgId, name: subject, permissions });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return { orgId, userId };
    });
  }
  const a = await tenant("alice", ALL);
  const b = await tenant("bob", ALL);
  const vehicleId = await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId: a.orgId, make: "Toyota", model: "Camry", year: 2017, mileage: 1, color: "white",
      fuelType: "Petrol", transmission: "Automatic", sellingPrice: 9800, status: "AVAILABLE",
    })
  );
  const customer = (firstName: string, orgId = a.orgId, isDeleted?: boolean) =>
    t.run((ctx) => ctx.db.insert("customers", { orgId, firstName, lastName: "K", isDeleted }));
  async function debt(customerId: Id<"customers">, fields: Partial<Doc<"receivables">> = {}, count = 1) {
    await t.run(async (ctx) => {
      for (let i = 0; i < count; i++) {
        await ctx.db.insert("receivables", {
          orgId: a.orgId, customerId, sourceType: "INTERNAL_INSTALLMENT", title: "Instalment",
          originalAmount: 100, outstandingAmount: 100, dueDate: TODAY, status: "OPEN",
          createdBy: a.userId, createdAt: 1, updatedAt: 1, ...fields,
        });
      }
    });
  }
  const sale = (customerId: Id<"customers">, status: Doc<"sales">["status"], applicationId?: Id<"financeApplications">) =>
    t.run((ctx) =>
      ctx.db.insert("sales", {
        orgId: a.orgId, vehicleId, customerId, salespersonId: a.userId, salePrice: 9800, saleDate: 1, status, applicationId,
      })
    );
  const application = (customerId: Id<"customers">, status: Doc<"financeApplications">["status"]) =>
    t.run(async (ctx) => {
      const quoteId = await ctx.db.insert("quotes", {
        orgId: a.orgId, customerId, vehicleId, vehiclePrice: 9800, downPayment: 0, termMonths: 12,
        status: "ACCEPTED", createdBy: a.userId, createdAt: 1,
      });
      return await ctx.db.insert("financeApplications", {
        orgId: a.orgId, quoteId, customerId, vehicleId, salespersonId: a.userId, status, createdAt: 1, updatedAt: 1,
      });
    });
  const as = (subject: string) => t.withIdentity({ subject });
  const list = (customerIds: Id<"customers">[], subject = "alice") =>
    as(subject).query(api.customerFacts.forList, { orgId: a.orgId, customerIds, asOf: AS_OF });
  const one = (customerId: Id<"customers">, subject = "alice") =>
    as(subject).query(api.customerFacts.forCustomer, { orgId: a.orgId, customerId, asOf: AS_OF });
  const totals = (subject = "alice") => as(subject).query(api.customerFacts.totals, { orgId: a.orgId, asOf: AS_OF });
  return { t, a, b, tenant, vehicleId, customer, debt, sale, application, as, list, one, totals };
}

describe("what a customer owes", () => {
  test("adds up to what the collections summary shows, customer by customer", async () => {
    const s = await seed();
    const people = [await s.customer("A"), await s.customer("B"), await s.customer("C")];
    let owed = 0;
    for (const [i, id] of people.entries()) {
      for (const status of ["OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED", "PAID", "CANCELLED", "REFUNDED"] as const) {
        // A refunded row that still holds money makes the figure incomplete: customerFactsAuthority.test.ts.
        await s.debt(id, { status, outstandingAmount: status === "REFUNDED" ? 0 : 10 * (i + 1) + 0.125 });
      }
      const [row] = (await s.list([id])).rows;
      expect(row.owed).toMatchObject({ count: 4, complete: true });
      owed += row.owed!.amount;
      const summary = await s.as("alice").query(api.collections.summary, { orgId: s.a.orgId });
      expect(owed).toBeCloseTo(summary.totalOutstanding, 3);
    }
    expect((await s.totals()).owing).toMatchObject({ amount: owed, customers: 3, complete: true });
  });

  test("late means due before today in the dealership's time zone", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.debt(id, { dueDate: TODAY, status: "OVERDUE", outstandingAmount: 1 });
    await s.debt(id, { dueDate: TODAY - DAY, status: "RESCHEDULED", outstandingAmount: 2 });
    await s.debt(id, { dueDate: TODAY + DAY, outstandingAmount: 4 });
    await s.debt(id, { dueDate: TODAY - DAY, isDeleted: true, outstandingAmount: 8 });
    expect((await s.list([id])).rows[0].owed).toEqual({
      amount: 7, late: 2, count: 3, collections: 7, invoices: 0, complete: true,
    });

    const page = await s.one(id);
    expect(page.owed).toMatchObject({ amount: 7, late: 2, complete: true });
    expect(page.owed!.items.map((item) => [item.outstandingAmount, item.late])).toEqual([[2, true], [1, false], [4, false]]);
  });

  test("says when a customer has more open debts than it reads", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.debt(id, { status: "PAID" }, 150); // settled rows use none of the allowance
    await s.debt(id, {}, 100);
    expect((await s.list([id])).rows[0].owed).toMatchObject({ count: 100, complete: true });
    await s.debt(id, { status: "RESCHEDULED" });
    expect((await s.list([id])).rows[0].owed).toMatchObject({ count: 100, complete: false });
  });

  test("says when the organisation has more open debts than the totals read", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.debt(id, {}, 2000);
    expect((await s.totals()).owing).toMatchObject({ amount: 200_000, complete: true });
    await s.debt(id, { status: "OVERDUE" });
    expect((await s.totals()).owing).toMatchObject({ amount: 200_000, customers: 1, complete: false });
  });

  test("is absent, not zero, without view:finance", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.debt(id);
    await s.tenant("seller", ["view:customers", "view:sales"], s.a.orgId);
    expect((await s.list([id], "seller")).rows[0]).not.toHaveProperty("owed");
    expect(await s.one(id, "seller")).not.toHaveProperty("owed");
    expect(await s.totals("seller")).not.toHaveProperty("owing");
  });
});

describe("a customer's deals", () => {
  test("names the open deal once, newest application before its sale, and leaves finished ones out", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.application(id, "CLOSED");
    await s.application(id, "CANCELLED");
    await s.sale(id, "COMPLETED");
    expect((await s.list([id])).rows[0].deal).toEqual({ open: null, more: 0, complete: true });

    const applicationId = await s.application(id, "APPROVED");
    await s.sale(id, "PENDING", applicationId);
    const cash = await s.sale(id, "PENDING");
    const deal = (await s.list([id])).rows[0].deal!;
    expect(deal).toMatchObject({ more: 1, complete: true });
    expect(deal.open).toMatchObject({ kind: "SALE", id: cash, status: "PENDING", vehicle: "2017 Toyota Camry" });

    const page = await s.one(id);
    expect(page.deals!.complete).toBe(true);
    expect(page.deals!.rows.filter((row) => row.open).map((row) => row.id).sort()).toEqual([applicationId, cash].sort());
    expect(page.deals!.rows).toHaveLength(5);  });

  test("is absent without view:sales", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.sale(id, "PENDING");
    await s.tenant("accounts", ["view:customers", "view:finance"], s.a.orgId);
    expect((await s.list([id], "accounts")).rows[0]).not.toHaveProperty("deal");
    expect(await s.one(id, "accounts")).not.toHaveProperty("deals");
  });
});

describe("the doors", () => {
  test("refuse another organisation and a role without view:customers", async () => {
    const s = await seed();
    const id = await s.customer("A");
    await s.tenant("nobody", ["view:finance", "view:sales"], s.a.orgId);
    for (const subject of ["bob", "nobody"]) {
      await expect(s.list([id], subject)).rejects.toThrow();
      await expect(s.one(id, subject)).rejects.toThrow();
      await expect(s.totals(subject)).rejects.toThrow();
    }
  });

  test("leave out a foreign, deleted or repeated customer and refuse more than 50", async () => {
    const s = await seed();
    const mine = await s.customer("A");
    const theirs = await s.customer("B", s.b.orgId);
    const gone = await s.customer("C", s.a.orgId, true);
    expect((await s.list([mine, theirs, gone, mine])).rows.map((row) => row.customerId)).toEqual([mine]);
    expect((await s.list([])).rows).toEqual([]);
    await expect(s.one(theirs)).rejects.toThrow("Customer not found");
    await expect(s.one(gone)).rejects.toThrow("Customer not found");
    await expect(s.list(Array.from({ length: 51 }, () => mine))).rejects.toThrow("50");
  });

  test("count the live customers for the top of the list", async () => {
    const s = await seed();
    expect((await s.totals()).customers).toBe(0);    for (const phone of ["0791000001", "0791000002"]) {
      await s.as("alice").mutation(api.customers.create, { orgId: s.a.orgId, firstName: "A", lastName: "K", phone });
    }
    expect((await s.totals()).customers).toBe(2);  });
});
