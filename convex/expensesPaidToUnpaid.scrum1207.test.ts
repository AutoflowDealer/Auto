/**
 * SCRUM-1207: an expense paid from a bank does not go back to not paid. The expenses page says so and sends nothing; these
 * are the server's own refusals behind it.
 */
import { describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { api } from "./_generated/api";
import schema from "./schema";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const PERMISSIONS = ["create:expenses", "edit:expenses", "view:expenses", "manage:finance"];

/** An expense of 75 JOD paid from a bank, as `expenses.create` records it. With a chart and an open month it is posted; without, it is queued. */
async function paidFromBank({ postable }: { postable: boolean }) {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const now = Date.now();
  const { orgId, bankAccountId } = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Sample Dealer", createdAt: now });
    await ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: now, updatedAt: now });
    const userId = await ctx.db.insert("users", { clerkId: "payer", email: "payer@example.com", name: "Sample User" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "Finance", permissions: PERMISSIONS });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    const bankAccountId = await ctx.db.insert("bankAccounts", {
      orgId, name: "Main bank", currency: "JOD", openingBalanceMinor: 0, openingBalanceDate: now, isActive: true,
      isReconciliationTarget: false, createdBy: userId, createdAt: now, updatedAt: now,
    });
    return { orgId, bankAccountId };
  });
  const asUser = t.withIdentity({ subject: "payer" });
  if (postable) {
    await asUser.mutation(api.chartOfAccounts.initialize, { orgId });
    const today = new Date(now);
    await asUser.mutation(api.accountingPeriods.create, {
      orgId, fiscalYear: today.getFullYear(), periodNumber: today.getMonth() + 1,
      startDate: new Date(today.getFullYear(), today.getMonth(), 1).getTime(),
      endDate: new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999).getTime(),
      openImmediately: true,
    });
  }
  const expenseId = await asUser.mutation(api.expenses.create, {
    idempotencyKey: "paid-from-bank", orgId, title: "Rent", amount: 75, date: now, category: "RENT",
    paymentMethod: "BANK_TRANSFER", bankAccountId,
  });
  const kept = () =>
    t.run(async (ctx) => ({
      expense: await ctx.db.get(expenseId),
      cash: await ctx.db.query("transactions").collect(),
      events: await ctx.db.query("accountingEvents").collect(),
      queued: await ctx.db.query("pendingAccountingEvents").collect(),
      journals: await ctx.db.query("journalEntries").collect(),
      lines: await ctx.db.query("journalLines").collect(),
    }));
  const takeBack = (bank: { bankAccountId?: null }) =>
    asUser.mutation(api.expenses.update, { orgId, expenseId, status: "PENDING", ...bank });
  return { t, bankAccountId, kept, takeBack };
}

describe("expenses.update refuses to take a bank-paid expense back to not paid, and nothing changes", () => {
  test.each([
    ["posted", true],
    ["waiting to be posted", false],
  ] as const)("when it is %s, also with its bank cleared", async (_, postable) => {
    const { kept, takeBack } = await paidFromBank({ postable });
    const before = await kept();
    expect([before.events.length > 0, before.queued.length > 0]).toEqual([postable, !postable]);
    await expect(takeBack({ bankAccountId: null })).rejects.toThrow("Posted expenses are locked");
    expect(await kept()).toEqual(before);
  });

  test("when it never reached the books and its bank is left out, as the page leaves it out", async () => {
    const { t, bankAccountId, kept, takeBack } = await paidFromBank({ postable: false });
    // `expenses.create` always posts or queues. Only a row older than the books has neither.
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("pendingAccountingEvents").collect()) await ctx.db.delete(row._id);
    });
    const before = await kept();
    expect(before.expense).toMatchObject({ status: "PAID", bankAccountId });
    expect([before.events, before.queued, before.journals]).toEqual([[], [], []]);
    await expect(takeBack({})).rejects.toThrow("A cash or pending expense cannot name a bank account.");
    expect(await kept()).toEqual(before);
  });
});
