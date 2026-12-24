import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";

const ALL = ["view:customers", "view:sales", "view:vehicles"];

async function seed() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"), { transactionLimits: true });
  async function member(subject: string, permissions: string[], existing?: Id<"organizations">, role: Partial<Doc<"roles">> = {}) {
    return await t.run(async (ctx) => {
      const orgId = existing ?? (await ctx.db.insert("organizations", { name: subject, createdAt: 1 }));
      const userId = await ctx.db.insert("users", { clerkId: subject, email: `${subject}@example.com`, name: subject });
      const roleId = await ctx.db.insert("roles", { orgId, name: subject, permissions, ...role });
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
  const application = (
    quoteId: Id<"quotes">,
    status: Doc<"financeApplications">["status"],
    fields: Partial<Doc<"financeApplications">> = {}
  ) =>
    t.run((ctx) =>
      ctx.db.insert("financeApplications", {
        orgId: a.orgId, quoteId, customerId, vehicleId, salespersonId: a.userId, status, createdAt: 1, updatedAt: 1,
        ...fields,
      })
    );
  const depositRequest = (quoteId: Id<"quotes">, fields: Partial<Doc<"depositRequests">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("depositRequests", {
        orgId: a.orgId, quoteId, customerId, vehicleId, amount: 300, amountMinor: 300_000, currency: "JOD",
        status: "PENDING", requestedBy: a.userId, requestedAt: 9, idempotencyKey: `k-${quoteId}`, ...fields,
      })
    );
  const sale = (quoteId: Id<"quotes">, fields: Partial<Doc<"sales">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("sales", {
        orgId: a.orgId, quoteId, customerId, vehicleId, salespersonId: a.userId, salePrice: 16900, saleDate: 1,
        status: "COMPLETED", ...fields,
      })
    );
  const car = (fields: Partial<Doc<"vehicles">> = {}) =>
    t.run((ctx) =>
      ctx.db.insert("vehicles", {
        orgId: a.orgId, make: "Kia", model: "Rio", year: 2020, mileage: 1, color: "white", fuelType: "Petrol",
        transmission: "Automatic", sellingPrice: 9000, status: "AVAILABLE", ...fields,
      })
    );
  const as = (subject: string) => t.withIdentity({ subject });
  const open = (subject = "alice", mine?: boolean) => as(subject).query(api.quoteBoard.open, { orgId: a.orgId, mine });
  const older = (subject = "alice", numItems = 20, cursor: string | null = null) =>
    as(subject).query(api.quoteBoard.older, { orgId: a.orgId, paginationOpts: { numItems, cursor } });
  return { t, a, b, member, quote, application, depositRequest, sale, car, as, open, older, customerId, vehicleId };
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
    expect(board.rows).toMatchObject([{ quoteId: id, customerName: null, vehicle: null, step: "CLOSE" }]);
    for (const hidden of ["Foreign", foreign.customerId, foreign.vehicleId]) {
      expect(JSON.stringify(board)).not.toContain(hidden);
    }
  });

  test("says nothing about the car without the vehicles permission", async () => {
    const s = await seed();
    await s.member("no-cars", ["view:customers", "view:sales"], s.a.orgId);
    const extra = await s.car();
    const items = { vehicleItems: [{ vehicleId: s.vehicleId, unitPrice: 16900 }, { vehicleId: extra, unitPrice: 9000 }] };
    await s.quote(items);
    await s.quote({ ...items, status: "EXPIRED" });
    const board = await s.open("no-cars");
    const past = await s.older("no-cars");
    for (const row of [board.rows[0], past.page[0]]) {
      expect(row.vehicle).toBeNull();
      expect(row).not.toHaveProperty("moreVehicles");
      expect(row.customerName).toBe("Zaid K");
    }
    expect(JSON.stringify([board, past])).not.toContain("Sorento");
    expect((await s.open()).rows[0]).toMatchObject({ vehicle: "2019 Kia Sorento", moreVehicles: 1 });
  });

  test.each(["DRAFT", "SHARED", "ACCEPTED"] as const)("a %s quote with a deleted car can only be closed", async (status) => {
    const s = await seed();
    const gone = await s.car({ isDeleted: true });
    const only = await s.quote({ vehicleId: gone, status });
    const second = await s.quote({
      status, vehicleItems: [{ vehicleId: s.vehicleId, unitPrice: 1 }, { vehicleId: gone, unitPrice: 1 }],
    });
    const rows = (await s.open()).rows;
    expect(rows).toMatchObject([
      { quoteId: second, step: "CLOSE", waitingOn: "US" },
      { quoteId: only, step: "CLOSE", waitingOn: "US" },
    ]);
    expect(rows[0]).not.toHaveProperty("since");
  });

  test.each(["SOLD", "ARCHIVED"] as const)("an accepted quote with a %s car can only be closed", async (status) => {
    const s = await seed();
    const id = await s.quote({ status: "ACCEPTED", vehicleId: await s.car({ status }) });
    expect((await s.open()).rows).toMatchObject([{ quoteId: id, step: "CLOSE", waitingOn: "US" }]);
  });

  test.each([
    { name: "two cars", lines: 2, car: {}, step: "DIRECT_SALE" },
    { name: "a consigned car", lines: 1, car: { sourceType: "SOURCED" as const }, step: "DIRECT_SALE" },
    { name: "one ordinary car", lines: 1, car: {}, step: "MAKE_DEAL" },
  ])("an accepted cash quote with $name has the step $step", async ({ lines, car, step }) => {
    const s = await seed();
    const vehicleId = await s.car(car);
    const vehicleItems = [{ vehicleId, unitPrice: 9000 }, { vehicleId: s.vehicleId, unitPrice: 16900 }].slice(0, lines);
    await s.quote({ status: "ACCEPTED", vehicleId, vehicleItems });
    expect((await s.open()).rows).toMatchObject([{ step, waitingOn: "US" }]);
  });

  test("gives a consigned and an ordinary car the same step without the vehicles permission", async () => {
    const s = await seed();
    await s.member("no-cars", ["view:customers", "view:sales"], s.a.orgId);
    await s.quote({ status: "ACCEPTED", vehicleId: await s.car({ sourceType: "SOURCED" }) });
    await s.quote({ status: "ACCEPTED" });
    expect((await s.open("no-cars")).rows.map((row) => row.step)).toEqual(["MAKE_DEAL", "MAKE_DEAL"]);
  });

  test("gives a quote for two cars the same step as one for a single car without the vehicles permission", async () => {
    const s = await seed();
    await s.member("no-cars", ["view:customers", "view:sales"], s.a.orgId);
    await s.quote({
      status: "ACCEPTED",
      vehicleItems: [{ vehicleId: s.vehicleId, unitPrice: 16900 }, { vehicleId: await s.car(), unitPrice: 9000 }],
    });
    await s.quote({ status: "ACCEPTED" });
    expect((await s.open("no-cars")).rows.map((row) => row.step)).toEqual(["MAKE_DEAL", "MAKE_DEAL"]);
    expect((await s.open()).rows.map((row) => row.step)).toEqual(["MAKE_DEAL", "DIRECT_SALE"]);
  });

  test("a pending deposit request comes first, even on a retired deal mode", async () => {
    const s = await seed();
    const id = await s.quote({ status: "ACCEPTED", mode: "LEASE" });
    await s.depositRequest(id);
    expect((await s.open()).rows).toMatchObject([{ quoteId: id, step: "CONFIRM_DEPOSIT", since: 9 }]);
  });

  test("waits since the oldest pending deposit request", async () => {
    const s = await seed();
    const id = await s.quote({ status: "ACCEPTED" });
    await s.depositRequest(id, { requestedAt: 86_400_000 });
    await s.depositRequest(id, { requestedAt: 172_800_000 });
    expect((await s.open()).rows).toMatchObject([{ quoteId: id, since: 86_400_000 }]);
  });

  test.each(["CONFIRMED", "REJECTED", "WITHDRAWN"] as const)("a %s deposit request waits on nobody", async (status) => {
    const s = await seed();
    await s.depositRequest(await s.quote({ status: "ACCEPTED" }), { status });
    expect((await s.open()).rows).toMatchObject([{ step: "MAKE_DEAL" }]);
  });

  test("gives no name or id of a deleted customer", async () => {
    const s = await seed();
    await s.quote();
    await s.quote({ status: "EXPIRED" });
    await s.t.run((ctx) => ctx.db.patch(s.customerId, { isDeleted: true }));
    for (const row of [(await s.open()).rows[0], (await s.older()).page[0]]) {
      expect(row.customerName).toBeNull();
      expect(row).not.toHaveProperty("customerId");
    }
  });

  test("shows the car to the system owner without the vehicles permission", async () => {
    const s = await seed();
    await s.member("owner", ["view:customers", "view:sales"], s.a.orgId, { isSystemOwnerRole: true });
    await s.quote();
    expect((await s.open("owner")).rows).toMatchObject([{ vehicle: "2019 Kia Sorento", moreVehicles: 0 }]);
  });

  test("finds a quote's deposit request however many newer ones other quotes have", async () => {
    const s = await seed();
    const asked = await s.quote({ status: "ACCEPTED" });
    await s.depositRequest(asked);
    const other = await s.quote({ status: "EXPIRED" });
    for (let i = 0; i < 201; i++) await s.depositRequest(other);
    expect((await s.open()).rows).toMatchObject([{ quoteId: asked, step: "CONFIRM_DEPOSIT", since: 9 }]);
  });

  test("ignores a sale and a deposit request of another organisation", async () => {
    const s = await seed();
    const id = await s.quote({ status: "ACCEPTED" });
    await s.sale(id, { orgId: s.b.orgId });
    const request = await s.depositRequest(id);
    await s.t.run((ctx) => ctx.db.patch(request, { orgId: s.b.orgId }));
    expect((await s.open()).rows).toMatchObject([{ quoteId: id, step: "MAKE_DEAL" }]);
    expect((await s.older()).page).toEqual([]);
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

  test("classifies a quote however many sales and applications it has", async () => {
    const s = await seed();
    const fleet = await s.quote({ status: "ACCEPTED" });
    for (let i = 0; i < 11; i++) await s.sale(fleet);
    const retried = await s.quote({ status: "EXPIRED" });
    for (let i = 0; i < 12; i++) await s.sale(retried, { status: "CANCELLED" });
    for (let i = 0; i < 12; i++) await s.application(retried, "CANCELLED");
    const result = await s.older();
    expect(result.page.map((row) => [row.quoteId, row.outcome])).toEqual([[retried, "CLOSED"], [fleet, "DEAL"]]);
    expect(result.complete).toBe(true);
  });

  /** Cancelled sales of about 900 KB each, so that three such quotes do not fit in one transaction. */
  async function heavyQuotes(s: Awaited<ReturnType<typeof seed>>, count: number, status: Doc<"quotes">["status"] = "EXPIRED") {
    const ids: Id<"quotes">[] = [];
    for (let i = 0; i < count; i++) {
      const id = await s.quote({ status });
      for (let j = 0; j < 5; j++) await s.sale(id, { status: "CANCELLED", idempotencyKey: "x".repeat(900_000) });
      ids.unshift(id);
    }
    return ids;
  }

  test("ends the page at a quote it has no room to classify, and moves on when asked for fewer", async () => {
    const s = await seed();
    const ids = await heavyQuotes(s, 4);
    const full = await s.older("alice", 4);
    expect(full).toMatchObject({ complete: false, isDone: false, continueCursor: null });
    expect(full.page.length).toBeGreaterThan(0);
    expect(full.page.length).toBeLessThan(ids.length);
    const one = await s.older("alice", 1);
    expect(one).toMatchObject({ complete: true, isDone: false });
    expect(one.page.map((row) => row.quoteId)).toEqual([ids[0]]);
  });

  test("open says it is incomplete when the read budget ends", async () => {
    const s = await seed();
    const ids = await heavyQuotes(s, 4, "DRAFT");
    const board = await s.open();
    expect(board.complete).toBe(false);
    expect(board.rows.length).toBeLessThan(ids.length);
  });

  test("does not call a page complete when Convex says it may have been cut", async () => {
    const s = await seed();
    const ids: Id<"quotes">[] = [];
    // Past the page's own byte limit, well inside the transaction's.
    for (let i = 0; i < 6; i++) ids.unshift(await s.quote({ status: "EXPIRED", recipientName: "x".repeat(900_000) }));
    expect(await s.older()).toMatchObject({ complete: false, isDone: false, continueCursor: null });
    const seen: Id<"quotes">[] = [];
    let cursor: string | null = null;
    for (let calls = 0; calls < ids.length + 1; calls++) {
      const result: Awaited<ReturnType<typeof s.older>> = await s.older("alice", 1, cursor);
      expect(result.complete).toBe(true);
      seen.push(...result.page.map((row) => row.quoteId));
      cursor = result.continueCursor;
      if (result.isDone) break;
    }
    expect(seen).toEqual(ids);
  });

  test("can be narrowed to the caller's own quotes", async () => {
    const s = await seed();
    const carol = await s.member("carol", ALL, s.a.orgId);
    await s.quote({ status: "EXPIRED" });
    const hers = await s.quote({ status: "EXPIRED", createdBy: carol.userId });
    const paginationOpts = { numItems: 20, cursor: null };
    const own = await s.as("carol").query(api.quoteBoard.older, { orgId: s.a.orgId, mine: true, paginationOpts });
    expect(own.page.map((row) => row.quoteId)).toEqual([hers]);
  });

  test("gives every ended quote exactly once when followed to the end", async () => {
    const s = await seed();
    const ids = await heavyQuotes(s, 4);
    const fleet = await s.quote({ status: "ACCEPTED" });
    for (let i = 0; i < 11; i++) await s.sale(fleet);
    await s.quote();
    const seen: Id<"quotes">[] = [];
    let cursor: string | null = null;
    let numItems = 8;
    let done = false;
    for (let calls = 0; calls < 20 && !done; calls++) {
      const result: Awaited<ReturnType<typeof s.older>> = await s.older("alice", numItems, cursor);
      if (!result.complete) {
        numItems = Math.max(1, Math.floor(numItems / 2));
        continue;
      }
      seen.push(...result.page.map((row) => row.quoteId));
      cursor = result.continueCursor;
      done = result.isDone;
    }
    expect(done).toBe(true);
    expect(seen).toEqual([fleet, ...ids]);
  });

  test("takes only the cursor and the page size from the caller", async () => {
    const s = await seed();
    for (let i = 0; i < 6; i++) await s.quote({ status: "EXPIRED" });
    const far = (await s.older("alice", 5)).continueCursor;
    const ask = (paginationOpts: { numItems: number; cursor: null; endCursor?: string | null; maximumRowsRead?: number; maximumBytesRead?: number }) =>
      s.as("alice").query(api.quoteBoard.older, { orgId: s.a.orgId, paginationOpts });
    expect((await ask({ numItems: 2, cursor: null, endCursor: far })).page).toHaveLength(2);
    const narrow = await ask({ numItems: 4, cursor: null, maximumRowsRead: 1, maximumBytesRead: 1 });
    expect(narrow.page).toHaveLength(4);
    expect((await ask({ numItems: -3, cursor: null })).page).toHaveLength(1);
  });

  test("reads at most fifty quotes a page", async () => {
    const s = await seed();
    for (let i = 0; i < 51; i++) await s.quote({ status: "EXPIRED" });
    const result = await s.older("alice", 500);
    expect(result.page).toHaveLength(50); // guardrail-4-fixture: the page cap, with 51 quotes seeded
    expect(result.isDone).toBe(false);
  });
});

describe("closing a quote that a deal was opened on", () => {
  type Seeded = Awaited<ReturnType<typeof seed>>;
  type QuoteStatus = Doc<"quotes">["status"];
  const setStatus = (s: Seeded, quoteId: Id<"quotes">, status: QuoteStatus) =>
    s.as("alice").mutation(api.quotes.updateQuoteStatus, { orgId: s.a.orgId, quoteId, status });
  const statusOf = (s: Seeded, quoteId: Id<"quotes">) => s.t.run(async (ctx) => (await ctx.db.get(quoteId))?.status);
  const onBoard = async (s: Seeded, quoteId: Id<"quotes">) =>
    (await s.open()).rows.some((row) => row.quoteId === quoteId);

  test("is refused while an application on it is live, and the quote stays as it was", async () => {
    const s = await seed();
    for (const live of ["DRAFT", "PENDING_DOCS", "UNDER_REVIEW", "APPROVED", "CLOSED"] as const) {
      const quoteId = await s.quote({ status: "ACCEPTED" });
      await s.application(quoteId, live);
      // The board no longer offers the quote, for the same reason the write refuses it.
      expect(await onBoard(s, quoteId)).toBe(false);
      await expect(setStatus(s, quoteId, "EXPIRED")).rejects.toThrow(/QUOTE_HAS_LIVE_DEAL/);
      expect(await statusOf(s, quoteId)).toBe("ACCEPTED");
    }
  });

  test("scenario a-quote-with-a-live-sale-cannot-be-closed: it is refused while a sale on it is live", async () => {
    const s = await seed();
    for (const status of ["PENDING", "COMPLETED"] as const) {
      const quoteId = await s.quote({ status: "ACCEPTED" });
      await s.sale(quoteId, { status });
      expect(await onBoard(s, quoteId)).toBe(false);
      await expect(setStatus(s, quoteId, "EXPIRED")).rejects.toThrow(/QUOTE_HAS_LIVE_DEAL/);
      expect(await statusOf(s, quoteId)).toBe("ACCEPTED");
    }
  });

  // Applications are read newest first and sales oldest first, so in both cases the ended row is read first.
  test("finds the live deal behind a row that is over", async () => {
    const s = await seed();
    const applied = await s.quote({ status: "ACCEPTED" });
    await s.application(applied, "APPROVED");
    await s.application(applied, "CANCELLED");
    await expect(setStatus(s, applied, "EXPIRED")).rejects.toThrow(/QUOTE_HAS_LIVE_DEAL/);
    const sold = await s.quote({ status: "ACCEPTED" });
    await s.sale(sold, { status: "CANCELLED" });
    await s.sale(sold);
    await expect(setStatus(s, sold, "EXPIRED")).rejects.toThrow(/QUOTE_HAS_LIVE_DEAL/);
  });

  test("is allowed once every deal on it is over", async () => {
    const s = await seed();
    const quoteId = await s.quote({ status: "ACCEPTED" });
    await s.application(quoteId, "REJECTED");
    await s.application(quoteId, "CANCELLED");
    await s.sale(quoteId, { status: "CANCELLED" });
    await s.sale(quoteId, { isDeleted: true });
    await setStatus(s, quoteId, "EXPIRED");
    expect(await statusOf(s, quoteId)).toBe("EXPIRED");
  });

  test("is not blocked by a row another organisation points at the quote", async () => {
    const s = await seed();
    const quoteId = await s.quote({ status: "SHARED" });
    await s.sale(quoteId, { orgId: s.b.orgId });
    await s.application(quoteId, "APPROVED", { orgId: s.b.orgId, salespersonId: s.b.userId });
    await setStatus(s, quoteId, "EXPIRED");
    expect(await statusOf(s, quoteId)).toBe("EXPIRED");
  });

  test("is refused when the history is too long to show that every deal is over", async () => {
    const s = await seed();
    const quoteId = await s.quote({ status: "ACCEPTED" });
    for (let i = 0; i < 18; i++) await s.sale(quoteId, { status: "CANCELLED", idempotencyKey: "x".repeat(900_000) });
    await expect(setStatus(s, quoteId, "EXPIRED")).rejects.toThrow(/An unexpected error occurred/);
    expect(await statusOf(s, quoteId)).toBe("ACCEPTED");
  });

  test("leaves the other status changes as they were", async () => {
    const s = await seed();
    const quoteId = await s.quote({ status: "SHARED" });
    await s.application(quoteId, "PENDING_DOCS");
    await setStatus(s, quoteId, "ACCEPTED");
    expect(await statusOf(s, quoteId)).toBe("ACCEPTED");
  });
});
