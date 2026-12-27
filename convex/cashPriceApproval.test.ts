import { convexToJson } from "convex/values";
import { expect, test, vi } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import { financedQuote, seedOrg } from "../test-utils/profitApprovalFixture";
import { api } from "./_generated/api";
import schema from "./schema";
import { projectFinanceApplication } from "./utils/financeApplicationProjection";
import { checkCashLine, checkCashQuote } from "./utils/cashPriceApproval";
import { profitDecision } from "./utils/profitApproval";

// Separate from profitApprovalEnforcement, which pins the shipped pilot behavior.
vi.mock("./utils/cashPricePolicy", () => ({ cashPriceEnabled: () => true }));

async function fixture() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  const ids = await seedOrg(t, "cash-control", 1000);
  const { orgId, vehicleId, customerId, asOwner, asApprover } = ids;
  const quote = {
    orgId, vehicleId, customerId, mode: "CASH" as const, vehiclePrice: 20999.999, downPayment: 0, termMonths: 0,
  };
  const price = { orgId, vehicleId, salePrice: quote.vehiclePrice };
  const intent = { customerId, lineKey: crypto.randomUUID() };
  const request = () => asOwner.mutation(api.approvals.requestProfitApproval, { ...price, cashIntent: intent });
  const approve = async () => {
    const requestId = await request();
    await asApprover.mutation(api.approvals.respondToApproval, { orgId, requestId, status: "APPROVED" });
    return requestId;
  };
  return { t, ids, price, quote, intent, request, approve };
}

test("cash refuses one fils below the vehicle minimum and accepts equality", async () => {
  const { ids, quote } = await fixture();
  await expect(ids.asOwner.mutation(api.quotes.saveQuote, quote)).rejects.toThrow(/minimum profit/i);
  expect(await ids.asOwner.mutation(api.quotes.saveQuote, { ...quote, vehiclePrice: 21000 })).toBeTruthy();
});

test("a cash approval belongs to one buyer and cannot authorize a financed quote", async () => {
  const { t, ids, quote, request, approve, price, intent } = await fixture();
  const { orgId, asOwner } = ids;
  const pending = await request();
  expect(await request()).toBe(pending);
  await expect(asOwner.mutation(api.approvals.respondToApproval, { orgId, requestId: pending, status: "APPROVED" }))
    .rejects.toMatchObject({ data: { code: "PRICE_APPROVAL_REQUIRES_OTHER" } });
  const grant = await approve();
  expect(grant).toBe(pending);
  const approved = { ...quote, cashPriceRequests: [grant] };
  const other = await t.run(ctx => ctx.db.insert("customers", { orgId, firstName: "Another", lastName: "Buyer" }));
  await expect(asOwner.mutation(api.quotes.saveQuote, { ...approved, customerId: other })).rejects.toThrow(/minimum profit/i);
  await expect(asOwner.mutation(api.quotes.saveQuote, financedQuote(ids, 999.999))).rejects.toThrow(/minimum profit/i);
  const status = () => asOwner.query(api.approvals.profitApprovalStatus, { ...price, cashIntent: intent });
  expect(await status()).toMatchObject({ status: "APPROVED", requestId: grant });
  const first = await asOwner.mutation(api.quotes.saveQuote, approved);
  expect(await asOwner.mutation(api.quotes.saveQuote, approved)).toBe(first);
  expect(await t.run(ctx => ctx.db.query("quotes").collect())).toHaveLength(1);
  await expect(asOwner.mutation(api.quotes.saveQuote, { ...approved, downPayment: 10 })).rejects.toThrow();
  expect((await t.run(ctx => ctx.db.get(grant)))?.cash?.quoteId).toBe(first);
});

test("a grant for one cash line cannot cover a second car", async () => {
  const { t, ids, quote, approve } = await fixture();
  const car = await t.run(ctx => ctx.db.get(ids.vehicleId));
  if (!car) throw new Error("Missing fixture car");
  const { _id, _creationTime, ...copy } = car;
  const second = await t.run(ctx => ctx.db.insert("vehicles", { ...copy, vin: "SECOND" }));
  const grant = await approve();
  const vehicleItems = [ids.vehicleId, second].map(vehicleId => ({ vehicleId, unitPrice: quote.vehiclePrice }));
  await expect(ids.asOwner.mutation(api.quotes.saveQuote, {
    ...quote, vehicleItems, cashPriceRequests: [grant],
  })).rejects.toThrow(/minimum profit/i);
  expect(await t.run(ctx => ctx.db.query("quotes").collect())).toHaveLength(0);
  expect((await t.run(ctx => ctx.db.get(grant)))?.cash?.quoteId).toBeUndefined();
});

test("a direct cash sale cannot bypass per-car pricing", async () => {
  const { ids, quote } = await fixture();
  await expect(ids.asOwner.mutation(api.sales.create, {
    orgId: ids.orgId, vehicleId: ids.vehicleId, customerId: ids.customerId, salespersonId: ids.userId,
    financingType: "CASH", salePrice: quote.vehiclePrice, saleDate: Date.now(), status: "COMPLETED",
    downPayment: quote.vehiclePrice, idempotencyKey: crypto.randomUUID(),
  })).rejects.toThrow(/minimum profit/i);
});

test("a replacement retires the previous approval even if the salesperson restores the first price", async () => {
  const { ids, quote, price, intent, approve, request } = await fixture();
  const first = await approve();
  await ids.asOwner.mutation(api.approvals.requestProfitApproval, { ...price, salePrice: 20980, cashIntent: intent });
  const third = await request();
  expect(third).not.toBe(first);
  await expect(ids.asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests: [first] }))
    .rejects.toMatchObject({ data: { code: "CASH_PRICE_REVIEW" } });
});

test("buyer and tenant are verified on requests and a decision cannot survive an inventory edit and undo", async () => {
  const { t, ids, price, intent, request } = await fixture();
  const { orgId, asOwner, asApprover, vehicleId } = ids;
  const other = await seedOrg(t, "foreign", 1000);
  await expect(asOwner.mutation(api.approvals.requestProfitApproval,
    { ...price, cashIntent: { ...intent, customerId: other.customerId } })).rejects.toThrow();
  const id = await request();
  await t.run(async ctx => {
    await ctx.db.patch(vehicleId, { sellingPrice: 20001 });
    await ctx.db.patch(vehicleId, { sellingPrice: 20000 });
  });
  expect((await t.run(ctx => ctx.db.get(vehicleId)))?.priceRevision).toBe(2);
  await expect(asApprover.mutation(api.approvals.respondToApproval, { orgId, requestId: id, status: "APPROVED" }))
    .rejects.toMatchObject({ data: { code: "CASH_PRICE_REVIEW" } });
  expect(await asOwner.query(api.approvals.profitApprovalStatus, { ...price, cashIntent: intent, livenessOnly: true }))
    .toEqual({ status: "REQUIRED" });
  expect(await request()).not.toBe(id);
});

test("an approved line is still found behind 52 other cash intents without leaking the buyer", async () => {
  const { ids, t, price, intent, approve } = await fixture();
  const id = await approve();
  await t.run(async ctx => {
    const row = await ctx.db.get(id);
    if (!row?.cash) throw new Error("Missing grant");
    const { _id, _creationTime, cash, ...copy } = row;
    for (let i = 0; i < 52; i++) {
      await ctx.db.insert("profitApprovalRequests", { ...copy, cash: { ...cash, lineKey: "other-" + i } });
    }
  });
  expect(await ids.asOwner.query(api.approvals.profitApprovalStatus, { ...price, cashIntent: intent, livenessOnly: true }))
    .toEqual({ status: "APPROVED", requestId: id });
});

test("a replay returns the same quote after a price change, new offers refuse, delivered proof stays exact", async () => {
  const { t, ids, quote, approve } = await fixture();
  const requestId = await approve();
  const { asOwner, orgId, customerId, vehicleId, userId } = ids;
  const save = () => asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests: [requestId] });
  const quoteId = await save();
  const application = await t.run(async ctx => {
    const appId = await ctx.db.insert("financeApplications", {
      orgId, quoteId, customerId, vehicleId, salespersonId: userId, status: "DRAFT", createdAt: 1, updatedAt: 1,
    });
    await ctx.db.patch(appId, { vehicleHandoverAt: Date.now(), handoverStatus: "HANDED_OVER" });
    const app = await ctx.db.get(appId);
    if (!app) throw new Error("Missing deal");
    const { cashPriceProof } = app;
    const role = await ctx.db.query("roles").first();
    if (!role) throw new Error("Missing role");
    expect(convexToJson(projectFinanceApplication(app, role))).not.toHaveProperty("cashPriceProof");
    expect(cashPriceProof?.lines).toMatchObject([{ vehicleId, requestId, priceMinor: 20999999 }]);
    await ctx.db.patch(vehicleId, { minimumProfit: 2000 });
    return app;
  });
  expect(await save()).toBe(quoteId);
  await t.run(async ctx => {
    const vehicle = await ctx.db.get(vehicleId);
    const stored = await ctx.db.get(quoteId);
    if (!vehicle || !stored) throw new Error("Missing issued quote");
    await expect(checkCashQuote(ctx, stored)).rejects.toThrow();
    const line = { vehicle, price: quote.vehiclePrice, currency: "JOD", customerId, actorId: userId, quoteId, application };
    expect(await checkCashLine(ctx, line)).toMatchObject({ requestId });
    await expect(checkCashLine(ctx, { ...line, price: 21000 })).rejects.toThrow();
    await expect(checkCashLine(ctx, { ...line, application: { ...application, cashPriceProof: undefined } })).rejects.toThrow();
  });
});

test("a second car with changed terms refuses the whole close before payment or ledger effects", async () => {
  const { t, ids, quote } = await fixture();
  const { orgId, vehicleId, asOwner } = ids;
  const car = await t.run(ctx => ctx.db.get(vehicleId));
  if (!car) throw new Error("Missing car");
  const { _id, _creationTime, ...copy } = car;
  const second = await t.run(ctx => ctx.db.insert("vehicles", { ...copy, vin: "SECOND" }));
  const vehicleItems = [vehicleId, second].map(id => ({ vehicleId: id, unitPrice: 21000 }));
  const quoteId = await asOwner.mutation(api.quotes.saveQuote, { ...quote, vehiclePrice: 42000, vehicleItems });
  await asOwner.mutation(api.deposits.create, { orgId, quoteId, method: "CASH", amount: 42000, idempotencyKey: crypto.randomUUID() });
  await asOwner.mutation(api.deposits.allocateToVehicles, {
    orgId, quoteId, allocations: vehicleItems.map(line => ({ vehicleId: line.vehicleId, amount: line.unitPrice })),
  });
  await asOwner.mutation(api.vehicles.update, { orgId, vehicleId: second, minimumProfit: 1000.001 });
  const before = () => t.run(async ctx => {
    const result = [];
    for (const table of ["sales", "vehicles", "canonicalPayments", "pendingAccountingEvents", "journalEntries",
      "deposits", "depositVehicleHolds", "depositApplications", "profitApprovalRequests", "commandIdempotency", "quotes"] as const) {
      result.push(await ctx.db.query(table).take(50));
    }
    return result;
  });
  const original = await before();
  await expect(asOwner.mutation(api.sales.completeFromQuote, { orgId, quoteId, idempotencyKey: crypto.randomUUID(),
    depositResolution: { treatment: "APPLY_TO_DEALER_AMOUNT" } }))
    .rejects.toMatchObject({ data: { code: "CASH_PRICE_REVIEW" } });
  await expect(asOwner.query(api.quotes.get, { orgId, quoteId, forIssue: true })).rejects.toThrow();
  await expect(asOwner.mutation(api.quotes.updateQuoteStatus, { orgId, quoteId, status: "SHARED" })).rejects.toThrow();
  expect(await before()).toEqual(original);
  expect((await asOwner.query(api.quotes.get, { orgId, quoteId })).status).toBe("DRAFT");
});

test("an independent direct approval cannot waive the pilot payment rule or authorize another actor", async () => {
  const { t, ids, quote, approve } = await fixture();
  const cashPriceRequestId = await approve();
  const args = {
    orgId: ids.orgId, vehicleId: ids.vehicleId, customerId: ids.customerId, salespersonId: ids.userId,
    financingType: "CASH" as const, salePrice: quote.vehiclePrice, saleDate: Date.now(), status: "COMPLETED" as const,
    downPayment: quote.vehiclePrice, idempotencyKey: crypto.randomUUID(), cashPriceRequestId,
  };
  await expect(ids.asApprover.mutation(api.sales.create, args)).rejects.toMatchObject({ data: { code: "CASH_PRICE_REVIEW" } });
  await expect(ids.asOwner.mutation(api.sales.create, args))
    .rejects.toMatchObject({ data: { code: "CASH_SALE_BALANCE_UNPAID_REFUSED" } });
  expect((await t.run(ctx => ctx.db.get(cashPriceRequestId)))?.cash?.saleId).toBeUndefined();
});

test("a saved draft has its own approval and undoing a price edit does not revive it", async () => {
  const { ids, price, intent, quote } = await fixture();
  const { orgId, asOwner, asApprover } = ids;
  const saleId = await asOwner.mutation(api.sales.createDraft, {
    ...price, customerId: ids.customerId, salespersonId: ids.userId, financingType: "CASH",
    saleDate: Date.now(), status: "PENDING", downPayment: quote.vehiclePrice, idempotencyKey: crypto.randomUUID(),
  });
  const cashIntent = { ...intent, draftId: saleId };
  const requestId = await asOwner.mutation(api.approvals.requestProfitApproval, { ...price, cashIntent });
  await asApprover.mutation(api.approvals.respondToApproval, { orgId, requestId, status: "APPROVED" });
  await expect(asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests: [requestId] })).rejects.toThrow();
  const complete = (expectedDraftRevision: number) => asOwner.mutation(api.sales.completeDraft, {
    orgId, saleId, expectedDraftRevision, cashPriceRequestId: requestId, idempotencyKey: crypto.randomUUID(),
  });
  await expect(complete(0)).rejects.toMatchObject({ data: { code: "CASH_SALE_BALANCE_UNPAID_REFUSED" } });
  for (const [expectedDraftRevision, salePrice] of [21001, quote.vehiclePrice].entries()) {
    await asOwner.mutation(api.sales.update, { orgId, saleId, salePrice, expectedDraftRevision });
  }
  await expect(complete(2)).rejects.toMatchObject({ data: { code: "CASH_PRICE_REVIEW" } });
});

test("a paid approved quote consumes one approval and closing again returns the same sale", async () => {
  const { t, ids, quote, approve } = await fixture();
  const { orgId, vehicleId, asOwner } = ids;
  await t.run(ctx => ctx.db.patch(vehicleId, { purchasePrice: 18000 }));
  const grant = await approve();
  const quoteId = await asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests: [grant] });
  await asOwner.mutation(api.deposits.create, {
    orgId, quoteId, method: "CASH", amount: quote.vehiclePrice, idempotencyKey: crypto.randomUUID(),
  });
  const idempotencyKey = crypto.randomUUID();
  const close = () => asOwner.mutation(api.sales.completeFromQuote, {
    orgId, quoteId, idempotencyKey, depositResolution: { treatment: "APPLY_TO_DEALER_AMOUNT" },
  });
  const sales = await close();
  expect(await close()).toEqual(sales);
  const rows = await t.run(ctx => ctx.db.query("sales").take(2));
  expect(rows).toHaveLength(1);
  expect((await t.run(ctx => ctx.db.get(grant)))?.cash?.saleId).toEqual(rows[0]._id);
});

test("a sourced car uses the list uplift and still requires independent approval", async () => {
  const { t, ids, quote, approve } = await fixture();
  await t.run(ctx => ctx.db.patch(ids.vehicleId, { sourceType: "SOURCED", sourceCost: 17000 }));
  await expect(ids.asOwner.mutation(api.quotes.saveQuote, quote)).rejects.toMatchObject({ data: { code: "CASH_PRICE_REVIEW" } });
  const grant = await approve();
  const quoteId = await ids.asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests: [grant] });
  await t.run(ctx => ctx.db.patch(ids.vehicleId, { sourceCost: 17500 }));
  await expect(ids.asOwner.query(api.quotes.get, { orgId: ids.orgId, quoteId, forIssue: true })).rejects.toThrow();
  await ids.asOwner.mutation(api.quotes.updateQuoteStatus, { orgId: ids.orgId, quoteId, status: "EXPIRED" });
});

test("a deleted buyer cannot receive a new price, and a stale query stays readable", async () => {
  const { ids, t, quote, approve, price, intent } = await fixture();
  const { asOwner, customerId } = ids;
  const cashPriceRequests = [await approve()];
  await t.run(ctx => ctx.db.patch(customerId, { isDeleted: true }));
  expect(await asOwner.query(api.approvals.profitApprovalStatus, { ...price, cashIntent: intent })).toEqual({ status: "INVALID" });
  await expect(asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests })).rejects.toThrow();
  await expect(asOwner.mutation(api.quotes.saveQuote, { ...quote, vehiclePrice: 21000 })).rejects.toThrow();
  expect(await t.run(ctx => ctx.db.query("quotes").take(1))).toEqual([]);
});

test.each(["buyer", "sold", "archived"])("after issue, removing the %s still permits replay and expiry", async state => {
  const { ids, t, quote, approve } = await fixture();
  const { asOwner, orgId, customerId, vehicleId } = ids;
  const cashPriceRequests = [await approve()];
  const save = () => asOwner.mutation(api.quotes.saveQuote, { ...quote, cashPriceRequests });
  const quoteId = await save();
  await t.run(ctx => state === "buyer" ? ctx.db.patch(customerId, { isDeleted: true }) :
    ctx.db.patch(vehicleId, { status: state === "sold" ? "SOLD" : "ARCHIVED" }));
  expect(await save()).toBe(quoteId);
  await expect(asOwner.query(api.quotes.get, { orgId, quoteId, forIssue: true })).rejects.toThrow();
  await expect(asOwner.mutation(api.quotes.updateQuoteStatus, { orgId, quoteId, status: "SHARED" })).rejects.toThrow();
  await asOwner.mutation(api.quotes.updateQuoteStatus, { orgId, quoteId, status: "EXPIRED" });
});

test("the cash desk shows the authorized buyer, masks the figures and still permits withdrawal", async () => {
  const { t, ids, request, price, intent } = await fixture();
  const { orgId, asOwner, asApprover, approverId } = ids;
  const requestId = await request();
  const read = () => asApprover.query(api.approvalFeed.waiting, { orgId });
  expect((await read()).items.find(i => i.id === requestId)).toMatchObject({ cashPrice: true, customerName: "Sam Buyer" });
  await t.run(async ctx => {
    const roleId = await ctx.db.insert("roles", { orgId, name: "Approver", permissions: ["approve:requests"] });
    const m = await ctx.db.query("memberships").withIndex("by_org_user",
      q => q.eq("orgId", orgId).eq("userId", approverId)).unique();
    if (!m) throw new Error("Missing approver");
    await ctx.db.patch(m._id, { roleId });
  });
  const masked = (await read()).items.find(i => i.id === requestId);
  expect(masked).toMatchObject({ cashPrice: true, withheld: ["PROFIT"] });
  const rows = await asApprover.query(api.approvals.listPendingApprovals, { orgId });
  expect(rows[0]).toMatchObject({ _id: requestId, salePrice: price.salePrice });
  for (const name of ["customerId", "customerName", "cash", "requestedProfit", "minimumProfit", "minimumProfitMinor",
    "listPriceMinor", "listPrice", "wizardSnapshot"]) {
    expect(rows[0]).not.toHaveProperty(name);
    expect(masked).not.toHaveProperty(name);
  }
  await asOwner.mutation(api.approvals.cancelMyApproval, { orgId, requestId });
  expect(await asOwner.query(api.approvals.profitApprovalStatus, { ...price, cashIntent: intent })).toEqual({ status: "REQUIRED" });
  expect(await request()).not.toBe(requestId);
});

test("price decisions compare exact currency units and reject malformed minimums", () => {
  const car = { sellingPrice: 1250, minimumProfit: 1 };
  expect(profitDecision(car, 1250, "JPY").required).toBe(true);
  expect(profitDecision(car, 1251, "JPY").required).toBe(false);
  expect(profitDecision({ ...car, minimumProfit: 0 }, 125, "JOD").required).toBe(false);
  expect(() => profitDecision({ ...car, minimumProfit: -1 }, 1250, "JOD")).toThrow();
  expect(() => profitDecision(car, 1250.0001, "JOD")).toThrow();
});
