// @vitest-environment node
import { expect, test } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import { settleScheduledOnly, withFrozenScheduler } from "../test-utils/outboxWork";
import { api } from "./_generated/api";
import schema from "./schema";

// An ordinary legacy row lacks both an issuance and a verified opening allocation.
// Posting immediately and enqueueing must both leave its balance untouched.
test.each([false, true])("a legacy advance without issuance refuses recovery (period open=%s)", async (openInitially) => withFrozenScheduler(async () => {
  // Load the scheduled target before the bounded timer pump starts.
  await import("./accountingOutbox");
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "QA TEST legacy advance basis", createdAt: Date.now() });
    const actorId = await ctx.db.insert("users", { clerkId: "advance-basis-owner", email: "owner@example.test" });
    const employeeId = await ctx.db.insert("users", { clerkId: "advance-basis-employee", email: "employee@example.test" });
    const roleId = await ctx.db.insert("roles", { orgId, name: "OWNER", isSystemOwnerRole: true, permissions: [] });
    await ctx.db.insert("memberships", { orgId, userId: actorId, roleId });
    await ctx.db.insert("memberships", { orgId, userId: employeeId, roleId });
    await ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    await ctx.db.insert("orgSettings", { orgId, currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: ["CASH"] });
    const advanceId = await ctx.db.insert("employeeAdvances", { orgId, userId: employeeId, amountMinor: 100_000,
      recoveredMinor: 0, currency: "JOD", date: Date.now(), status: "OUTSTANDING", createdBy: actorId,
      createdAt: Date.now(), updatedAt: Date.now() });
    return { orgId, advanceId };
  });
  const owner = t.withIdentity({ subject: "advance-basis-owner" });
  await owner.mutation(api.chartOfAccounts.initialize, { orgId: ids.orgId });
  const year = new Date().getUTCFullYear();
  async function openPeriod() {
    await owner.mutation(api.accountingPeriods.create, { orgId: ids.orgId, startDate: Date.UTC(year, 0, 1),
      endDate: Date.UTC(year, 11, 31, 23, 59, 59, 999), fiscalYear: year, periodNumber: 1 });
    const period = (await owner.query(api.accountingPeriods.list, { orgId: ids.orgId }))[0];
    if (!period) throw new Error("Missing synthetic period");
    await owner.mutation(api.accountingPeriods.open, { orgId: ids.orgId, periodId: period._id });
  }
  if (openInitially) await openPeriod();
  // Own timers before fixture scheduling, then settle only the work it issued.
  await settleScheduledOnly(t, ids.orgId);
  const args = { orgId: ids.orgId, advanceId: ids.advanceId, amount: 40, method: "CASH" as const,
    idempotencyKey: "legacy-basis-recovery" };
  for (const attempt of [1, 2]) {
    await expect(owner.mutation(api.payroll.recoverAdvance, args), "attempt " + attempt)
      .rejects.toThrow(/issuance hasn't posted/);
  }
  if (!openInitially) await openPeriod();
  await settleScheduledOnly(t, ids.orgId);
  await t.run(async (ctx) => {
    expect((await ctx.db.get(ids.advanceId))?.recoveredMinor).toBe(0);
    expect(await ctx.db.query("employeeAdvanceRecoveries").collect()).toEqual([]);
    expect(await ctx.db.query("accountingEvents").collect()).toEqual([]);
    expect(await ctx.db.query("journalLines").collect()).toEqual([]);
    expect(await ctx.db.query("pendingAccountingEvents").collect()).toEqual([]);
  });
}));
