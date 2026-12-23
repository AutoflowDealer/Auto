import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

const ALL = ["view:customers", "view:sales"];

async function seed() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"), { transactionLimits: true });
  async function member(subject: string, permissions: string[], existing?: Id<"organizations">) {
    return await t.run(async (ctx) => {
      const orgId = existing ?? (await ctx.db.insert("organizations", { name: subject, createdAt: 1 }));
      const userId = await ctx.db.insert("users", { clerkId: subject, email: `${subject}@example.com`, name: subject });
      const roleId = await ctx.db.insert("roles", { orgId, name: subject, permissions });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return { orgId, userId };
    });
  }
  const a = await member("alice", ALL);
  const b = await member("bob", ALL);
  const vehicleId = await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId: a.orgId, make: "Kia", model: "Sorento", year: 2019, mileage: 1, color: "white", fuelType: "Petrol",
      transmission: "Automatic", sellingPrice: 16900, purchasePrice: 12345, status: "AVAILABLE",
    })
  );
  const customerId = await t.run((ctx) => ctx.db.insert("customers", { orgId: a.orgId, firstName: "Zaid", lastName: "K" }));
  const quote = (fields: Partial<Doc<"quotes">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("quotes", {
        orgId: a.orgId, customerId, vehicleId, mode: "CASH", vehiclePrice: 16900, desiredProfit: 777, totalProfit: 888,
        manualCommission: 999, downPayment: 0, termMonths: 0, status: "DRAFT", createdBy: a.userId, createdAt: 5, ...fields,
      })
    );
  const application = (quoteId: Id<"quotes">, status: Doc<"financeApplications">["status"]) =>
    t.run((ctx) =>
      ctx.db.insert("financeApplications", {
        orgId: a.orgId, quoteId, customerId, vehicleId, salespersonId: a.userId, status, createdAt: 1, updatedAt: 1,
      })
    );
  const depositRequest = (quoteId: Id<"quotes">) =>
    t.run((ctx) =>
      ctx.db.insert("depositRequests", {
        orgId: a.orgId, quoteId, customerId, vehicleId, amount: 300, amountMinor: 300_000, currency: "JOD",
        status: "PENDING", requestedBy: a.userId, requestedAt: 9, idempotencyKey: `k-${quoteId}`,
      })
    );
  const as = (subject: string) => t.withIdentity({ subject });
  const open = (subject = "alice", mine?: boolean) => as(subject).query(api.quoteBoard.open, { orgId: a.orgId, mine });
  const older = (subject = "alice", numItems = 20) =>
    as(subject).query(api.quoteBoard.older, { orgId: a.orgId, paginationOpts: { numItems, cursor: null } });
  return { t, a, b, member, quote, application, depositRequest, open, older, customerId };
}

describe("the open quotes board", () => {
  test("lists each open quote with its customer, car, price and step, newest first", async () => {
    const s = await seed();
    const draft = await s.quote();
    const waiting = await s.quote({ status: "SHARED" });
    const deposit = await s.quote({ status: "ACCEPTED" });
    await s.depositRequest(deposit);
    const gone = await s.quote();
    await s.application(gone, "PENDING_DOCS");
    await s.quote({ status: "EXPIRED" });

    const board = await s.open();
    expect(board.rows.map((row) => row.quoteId)).toEqual([deposit, waiting, draft]);
    expect(board.rows[0]).toMatchObject({
      customerName: "Zaid K", vehicle: "2019 Kia Sorento", price: 16900, financed: false,
      step: "CONFIRM_DEPOSIT", waitingOn: "ACCOUNTANT", since: 9, mine: true,
    });
    expect(board.rows[1]).toMatchObject({ step: "CUSTOMER_ANSWER", waitingOn: "CUSTOMER" });
    expect(board.counts).toEqual({ open: 3, ours: 1 });
    expect(board.complete).toBe(true);
    expect(board.currency).toBe("JOD");
  });

  test("never carries cost, profit or commission", async () => {
    const s = await seed();
    await s.quote();
    const closed = await s.quote({ status: "EXPIRED" });
    const sent = JSON.stringify([await s.open(), await s.older()]);
    expect(sent).toContain(closed);
    for (const hidden of ["12345", "777", "888", "999", "Profit", "cost"]) expect(sent).not.toContain(hidden);
  });

  test("can be narrowed to the caller's own quotes", async () => {
    const s = await seed();
    const carol = await s.member("carol", ALL, s.a.orgId);
    await s.quote();
    const hers = await s.quote({ createdBy: carol.userId });
    expect((await s.open("carol")).rows).toHaveLength(2);
    const own = await s.open("carol", true);
    expect(own.rows.map((row) => row.quoteId)).toEqual([hers]);
    expect(own.counts.open).toBe(1);
  });

  test("needs both the sales and the customers permission, and stays inside the organisation", async () => {
    const s = await seed();
    await s.quote();
    await s.member("sales-only", ["view:sales"], s.a.orgId);
    await s.member("customers-only", ["view:customers"], s.a.orgId);
    for (const subject of ["sales-only", "customers-only", "bob"]) {
      await expect(s.open(subject)).rejects.toThrow();
      await expect(s.older(subject)).rejects.toThrow();
    }
  });

  test("gives no name or id from another organisation", async () => {
    const s = await seed();
    const foreign = await s.t.run(async (ctx) => {
      const orgId = s.b.orgId;
      const customerId = await ctx.db.insert("customers", { orgId, firstName: "Foreign", lastName: "F" });
      const vehicleId = await ctx.db.insert("vehicles", {
        orgId, make: "Foreign", model: "Car", year: 2001, mileage: 1, color: "white", fuelType: "Petrol",
        transmission: "Automatic", sellingPrice: 1, status: "AVAILABLE",
      });
      return { customerId, vehicleId };
    });
    const id = await s.quote(foreign);
    await s.t.run((ctx) =>
      ctx.db.insert("financeApplications", {
        orgId: s.b.orgId, quoteId: id, customerId: foreign.customerId, vehicleId: foreign.vehicleId,
        salespersonId: s.b.userId, status: "APPROVED", createdAt: 1, updatedAt: 1,
      })
    );
    const board = await s.open();
    expect(board.rows).toMatchObject([{ quoteId: id, customerName: null, vehicle: null, step: "SEND" }]);
    for (const hidden of ["Foreign", foreign.customerId, foreign.vehicleId]) {
      expect(JSON.stringify(board)).not.toContain(hidden);
    }
  });

  test("is empty with no quotes and says when it did not read them all", async () => {
    const s = await seed();
    expect(await s.open()).toMatchObject({ rows: [], counts: { open: 0, ours: 0 }, complete: true });
    for (let i = 0; i < 200; i++) await s.quote();
    expect(await s.open()).toMatchObject({ counts: { open: 200 }, complete: true });
    await s.quote();
    expect(await s.open()).toMatchObject({ counts: { open: 200 }, complete: false });
  });
});

describe("older quotes", () => {
  test("lists only ended ones with how each ended and the deal to open", async () => {
    const s = await seed();
    await s.quote();
    const closed = await s.quote({ status: "EXPIRED" });
    const refused = await s.quote({ mode: "MANUAL_FINANCE_COMPANY" });
    await s.application(refused, "REJECTED");
    const dealt = await s.quote({ mode: "MANUAL_FINANCE_COMPANY" });
    const applicationId = await s.application(dealt, "APPROVED");

    const result = await s.older();
    expect(result.page.map((row) => [row.quoteId, row.outcome])).toEqual([
      [dealt, "DEAL"], [refused, "APPLICATION_ENDED"], [closed, "CLOSED"],
    ]);
    expect(result.page[0]).toMatchObject({ applicationId, financed: true, customerName: "Zaid K" });
    expect(result.isDone).toBe(true);
  });

  test("reads at most fifty quotes a page", async () => {
    const s = await seed();
    for (let i = 0; i < 51; i++) await s.quote({ status: "EXPIRED" });
    const result = await s.older("alice", 500);
    expect(result.page).toHaveLength(50); // guardrail-4-fixture: the page cap, with 51 quotes seeded
    expect(result.isDone).toBe(false);
  });
});
