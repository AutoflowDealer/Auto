import { convexTestWithComponents } from "../test-utils/convexTest";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import schema from "./schema";
import { HARNESS_MODULES, reverseWorkflowRef } from "../test-utils/scrum1083Fixture";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

vi.mock("./rateLimit", () => ({
  rateLimiter: {
    limit: vi.fn().mockResolvedValue({ ok: true }),
    check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
  },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));


beforeEach(() => { vi.setSystemTime(new Date("2025-12-10T12:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

async function setup(suffix = "cash") {
  const t = convexTestWithComponents(schema, { ...import.meta.glob("./**/*.ts"), ...HARNESS_MODULES });
  const orgId = await t.run((ctx) => ctx.db.insert("organizations", { name: `Payroll ${suffix}`, createdAt: Date.now() }));
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: `pay_${suffix}`, email: `${suffix}@example.com`, name: "Emp" })
  );
  const roleId = await t.run((ctx) =>
    ctx.db.insert("roles", {
      orgId, name: "Admin", isSystemOwnerRole: true,
      permissions: ["view:payroll", "manage:payroll", "view:commissions", "manage:commissions"],
    })
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  await t.run((ctx) =>
    ctx.db.insert("orgSettings", { orgId, currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: [] })
  );
  const asAdmin = t.withIdentity({ subject: `pay_${suffix}`, clerkId: `pay_${suffix}` });

  if (suffix === "chart") {
    await t.run(ctx => ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now() }));
    await asAdmin.mutation(api.chartOfAccounts.initialize, { orgId });
    for (const fiscalYear of [2025, 2026]) {
      await asAdmin.mutation(api.accountingPeriods.create, {
        orgId, startDate: Date.UTC(fiscalYear, 0, 1), endDate: Date.UTC(fiscalYear, 11, 31, 23, 59, 59, 999), fiscalYear, periodNumber: 1,
      });
    }
    for (const period of await asAdmin.query(api.accountingPeriods.list, { orgId })) {
      await asAdmin.mutation(api.accountingPeriods.open, { orgId, periodId: period._id });
    }
  }

  await asAdmin.mutation(api.payroll.setCompensation, { orgId, userId, monthlySalary: 500 });

  vi.setSystemTime(new Date("2026-05-15T12:00:00Z"));
  const issue = (amount = 300) => asAdmin.mutation(api.payroll.recordAdvance, {
    orgId, userId, amount, date: Date.UTC(2025, 11, 10), idempotencyKey: crypto.randomUUID(),
  });
  const advanceId = await issue();
  const create = (periodMonth: number) => asAdmin.mutation(api.payroll.createRun, { orgId, periodYear: 2026, periodMonth });
  const items = (runId: Id<"payrollRuns">) => asAdmin.query(api.payroll.listRunItems, { orgId, runId });
  const pay = async (runId: Id<"payrollRuns">) => asAdmin.mutation(api.payroll.payRun, {
    orgId, runId, approvalRevision: (await t.run(ctx => ctx.db.get(runId)))?.approvalRevision, method: "CASH" });
  const plan = (installments: {date:number; amount:number}[], revision = 0, id = advanceId, recovered = 0) =>
    asAdmin.mutation(api.payroll.setAdvancePlan, {
      orgId, advanceId: id, expectedRevision: revision, expectedRecoveredMinor: recovered, installments,
    });
  const approve = async (runId: Id<"payrollRuns">) => asAdmin.mutation(api.payroll.approveRun,
    { orgId, runId, reviewed: (await items(runId)).map(i => i.reviewKey) });
  const list = async () => Promise.all((await asAdmin.query(api.payroll.listAdvances, { orgId })).map(async a => ({
    ...a, repayments: (await asAdmin.query(api.payroll.listAdvanceRepayments, {
      orgId, advanceId: a._id, paginationOpts: { numItems: 30, cursor: null },
    })).page,
  })));
  return { orgId, userId, roleId, asAdmin, t, issue, advanceId, create, items, pay, plan, approve, list };
}

describe("Dealer-directed payroll repayments (SCRUM-1207)", () => {
  test("no instruction leaves all salary and the entire outstanding balance intact", async () => {
    const { orgId, asAdmin, create, items, pay, t, advanceId } = await setup();
    const runId = await create(1);
    expect((await items(runId))[0]).toMatchObject({ advanceDeduction: 0, net: 500 });
    await asAdmin.mutation(api.payroll.approveRun, { orgId, runId });
    expect((await pay(runId)).status).toBe("PAID");
    expect((await t.run(ctx => ctx.db.get(advanceId)))?.recoveredMinor).toBe(0);
    expect(await t.run(ctx => ctx.db.query("employeeAdvanceRecoveries").collect())).toHaveLength(0);
  });

  const row = (month: number, amount: number, day = 10) => ({ date: Date.UTC(2026, month - 1, day), amount });

  test("300 JOD follows 50 in January, zero in February, 100 in March and 150 in April once", async () => {
    const { plan, create, items, approve, pay, list, t, orgId, asAdmin, userId } = await setup("chart");
    const accounts = await asAdmin.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
    const asset = accounts.find(a => a.systemKey === "EMPLOYEE_ADVANCES");
    expect(asset).toBeDefined();
    await plan([row(4, 150), row(1, 50), row(3, 100)]);
    for (const [month, deduction, balance] of [[1, 50, 250], [2, 0, 250], [3, 100, 150], [4, 150, 0]]) {
      const id = await create(month);
      const before = await items(id);
      expect(before[0]).toMatchObject({ advanceDeduction: deduction, net: 500 - deduction });
      expect(await items(id)).toEqual(before);
      await approve(id);
      expect((await list())[0].outstanding).toBe(balance + deduction);
      expect((await pay(id)).status).toBe("PAID");
      await expect(pay(id)).rejects.toThrow(/approved/);
      expect((await list())[0].outstanding).toBe(balance);
      const trial = await asAdmin.query(api.accountingReports.trialBalance, { orgId, toDate: Date.now() });
      expect(trial.rows.find(r => r.accountId === asset?._id)?.netMinor ?? 0).toBe(balance * 1000);
    }
    const a = (await list())[0];
    expect(a.installments).toEqual([]);
    expect(a.status).toBe("RECOVERED");
    expect(a.repayments).toHaveLength(3);
    expect(a.repayments.map(p => p.plannedDate).sort()).toEqual([1, 3, 4].map(m => row(m, 1).date));
    expect(a.repayments.every(p => p.source === "PAYROLL" && p.date === Date.now())).toBe(true);
    const paid = await t.run(ctx => ctx.db.query("accountingEvents").filter(q => q.eq(q.field("orgId"), orgId)).collect());
    const payment = paid.find(e => e.eventType === "PAYROLL_PAID" && e.status === "POSTED");
    if (!payment) throw new Error("Expected a posted payroll payment");
    await expect(asAdmin.mutation(internal.accountingLedger.reverse, {
      orgId, originalEventId: payment._id, reversalDate: Date.now(), reason: "test", idempotencyKey: "reverse-payroll",
    })).rejects.toThrow(/advance plan/);
    await expect(t.mutation(reverseWorkflowRef, {
      orgId, sourceType: payment.sourceType, sourceId: payment.sourceId, eventType: payment.eventType,
      eventVersion: payment.eventVersion, reversalDate: Date.UTC(2027,1,1), actorId: userId, key: "deferred-reversal",
    })).rejects.toThrow(/advance plan/);
    expect((await t.run(ctx => ctx.db.get(payment._id)))?.status).toBe("POSTED");
    expect(await list()).toEqual([a]);
    expect(paid.filter(e => e.eventType === "PAYROLL_PAID").map(e => e.payload.advanceRecoveredMinor)).toEqual([50000,0,100000,150000]);
  });

  test("a malformed date cannot replay an undated issue", async () => {
    const { orgId, userId, asAdmin, list } = await setup();
    const args = { orgId, userId, amount: 20, idempotencyKey: "undated" };
    await asAdmin.mutation(api.payroll.recordAdvance, args);
    for (const date of [NaN, Infinity, -Infinity]) {
      await expect(asAdmin.mutation(api.payroll.recordAdvance, { ...args, date })).rejects.toThrow(/date/);
    }
    expect(await list()).toHaveLength(2);
  });

  test("an employee without wages cannot be silently skipped when an installment is scheduled", async () => {
    const { orgId, roleId, t, plan, create, asAdmin } = await setup();
    const employee = await t.run(async ctx => {
      const userId = await ctx.db.insert("users", { clerkId:"noPay", email:"no@pay.test",name:"No Pay" });
      await ctx.db.insert("memberships", { orgId, roleId, userId });
      return userId;
    });
    const id = await asAdmin.mutation(api.payroll.recordAdvance, {
      orgId, userId:employee, date:Date.UTC(2025,11,12), amount:100, idempotencyKey:"noPay",
    });
    await plan([row(1, 50)], 0, id);
    await expect(create(1)).rejects.toThrow(/gross/);
    await plan([], 1, id);
    expect(await create(1)).toBeTruthy();
  });

  test("offboarding between approval and pay leaves scheduled balances untouched", async () => {
    const { t, orgId, roleId, asAdmin, create, approve, pay, list } = await setup();
    const employee = await t.run(async ctx => {
      const userId = await ctx.db.insert("users", { clerkId:"leaver", email:"leaver@pay.test", name:"Leaver" });
      const membership = await ctx.db.insert("memberships", { orgId, roleId, userId });
      return { userId, membership };
    });
    const userId = employee.userId;
    await asAdmin.mutation(api.payroll.setCompensation, { orgId, userId, monthlySalary: 300 });
    const advanceId = await asAdmin.mutation(api.payroll.recordAdvance, { orgId, userId, amount: 100, idempotencyKey:"leaver" });
    await asAdmin.mutation(api.payroll.setAdvancePlan, {
      orgId, advanceId, expectedRevision: 0, expectedRecoveredMinor: 0, installments: [row(5, 40, 15)],
    });
    const setPending = (pending: boolean) => t.run(ctx => ctx.db.patch(employee.membership, {
      offboardingStatus: pending ? "PENDING_EXTERNAL_REMOVAL" : undefined,
    }));
    await setPending(true);
    await expect(create(5)).rejects.toThrow(/inactive/);
    await setPending(false);
    const id = await create(5);
    await approve(id);
    await t.run(async ctx => {
      const slip = await ctx.db.query("payrollItems").withIndex("by_org_user_run",
        q=>q.eq("orgId",orgId).eq("userId",userId).eq("runId",id)).unique();
      if (!slip) throw new Error("Expected employee payslip");
      await ctx.db.patch(slip._id, {approvedGrossMinor:undefined});
    });
    await setPending(true);
    await expect(pay(id)).rejects.toThrow(/eligibility/);
    expect((await list()).find(a => a._id === advanceId)?.outstanding).toBe(100);
    expect((await t.run(ctx => ctx.db.get(id)))?.status).toBe("APPROVED");
    await t.run(ctx => ctx.db.delete(employee.membership));
    await asAdmin.mutation(api.payroll.setAdvancePlan, {
      orgId, advanceId, expectedRevision: 1, expectedRecoveredMinor: 0, installments: [],
    });
    expect((await pay(id)).status).toBe("NEEDS_REAPPROVAL");
    await approve(id);
    expect((await pay(id)).status).toBe("PAID");
    expect((await list()).find(a => a._id === advanceId)?.outstanding).toBe(100);
    expect((await t.run(ctx => ctx.db.get(id)))?.totalNetMinor).toBe(800000);
    await expect(pay(id)).rejects.toThrow(/approved/);
  });

  test("paid months stay closed and a new unscheduled advance leaves approval intact", async () => {
    const { plan, create, approve, pay, issue, list } = await setup();
    await plan([row(1, 50)]);
    const id = await create(1);
    await approve(id);
    const newId = await issue(100);
    expect((await pay(id)).status).toBe("PAID");
    await expect(plan([row(1, 50)], 0, newId)).rejects.toThrow(/already paid/);
    expect((await list()).find(a => a._id === newId)?.outstanding).toBe(100);
  });

  test("changed dates and same-total debt swaps cannot reuse a review or approval", async () => {
    const { plan, create, items, orgId, asAdmin, approve, pay, issue, list } = await setup();
    const second = await issue();
    await plan([row(1, 45)]);
    const runId = await create(1);
    const reviewed = (await items(runId)).map(i => i.reviewKey);
    await plan([row(1, 45, 11)], 1);
    await expect(asAdmin.mutation(api.payroll.approveRun, {orgId, runId, reviewed})).rejects.toThrow(/changed/);
    await expect(asAdmin.mutation(api.payroll.approveRun, {orgId, runId})).rejects.toThrow(/changed/);
    await approve(runId);
    await plan([], 2);
    await plan([row(1, 45)], 0, second);
    expect((await pay(runId)).status).toBe("NEEDS_REAPPROVAL");
    expect((await list()).every(a => a.outstanding === 300)).toBe(true);
    await approve(runId);
    await expect(asAdmin.mutation(api.payroll.payRun, {orgId, runId, method:"CASH", approvalRevision:1})).rejects.toThrow(/approval changed/);
    await expect(asAdmin.mutation(api.payroll.payRun, {orgId, runId, method:"CASH"})).rejects.toThrow(/approval changed/);
    expect((await list()).every(a => a.outstanding === 300)).toBe(true);
    await pay(runId);
    expect((await list()).find(a => a._id === second)?.outstanding).toBe(255);
    await expect(plan([row(1, 20)], 3)).rejects.toThrow(/paid/);
  });

  test("no early payroll, cancelled drafts leave plans intact and deferral never sweeps arrears", async () => {
    const { plan, create, items, orgId, asAdmin, approve, pay, list } = await setup();
    await plan([row(1, 10), row(5, 99, 16)]);
    const cancelled = await create(5);
    await asAdmin.mutation(api.payroll.cancelRun, {orgId, runId:cancelled});
    const id = await create(5);
    expect((await items(id))[0].advanceDeduction).toBe(99);
    await approve(id);
    await expect(pay(id)).rejects.toThrow(/scheduled/);
    expect((await list())[0].repayments).toHaveLength(0);
    await plan([row(1, 10), row(6, 99)], 1);
    expect((await pay(id)).status).toBe("NEEDS_REAPPROVAL");
    await approve(id);
    await pay(id);
    expect((await list())[0].outstanding).toBe(300);
    expect((await items(cancelled))[0].advanceDeduction).toBe(99);
  });

  test("a partial direct repayment protects scheduled money and stable replay", async () => {
    const { orgId, advanceId, asAdmin, list, plan } = await setup();
    const direct = { orgId, advanceId, amount: 10, method: "CASH" as const, idempotencyKey: "direct" };
    await expect(asAdmin.mutation(api.payroll.recoverAdvance, { ...direct, amount:10.0004 })).rejects.toThrow(/represented/);
    const id = await asAdmin.mutation(api.payroll.recoverAdvance, direct);
    // All completed commands retain the existing minor-unit identity, including rounded legacy input.
    expect(await asAdmin.mutation(api.payroll.recoverAdvance, {...direct,amount:10.0004})).toEqual(id);
    await expect(plan([row(1, 5)])).rejects.toThrow(/changed/);
    await plan([row(3, 290)], 0, advanceId, 10000);
    expect(await asAdmin.mutation(api.payroll.recoverAdvance, direct)).toEqual(id);
    await expect(asAdmin.mutation(api.payroll.recoverAdvance, {...direct, idempotencyKey:"second"})).rejects.toThrow(/scheduled/);
    expect((await list())[0].repayments).toMatchObject([{ source: "DIRECT", amount: 10 }]);
  });

  test("a reversed issuance cannot support a plan or queued direct collection", async () => {
    const {t, asAdmin, orgId, advanceId, plan, list} = await setup("chart");
    const issuance = await t.run(ctx=>ctx.db.query("accountingEvents").withIndex("by_org_idempotency",
      q=>q.eq("orgId",orgId).eq("idempotencyKey",`employee_advance_paid_${advanceId}`)).unique());
    if (!issuance) throw new Error("Expected issuance");
    await asAdmin.mutation(internal.accountingLedger.reverse, {
      orgId, originalEventId: issuance._id, reversalDate:Date.now(), reason:"test", idempotencyKey:"rev-issuance"
    });
    await expect(plan([row(1,50)])).rejects.toThrow(/issuance/);
    vi.setSystemTime(Date.UTC(2027,1,1));
    await expect(asAdmin.mutation(api.payroll.recoverAdvance, {
      orgId, advanceId, amount:10, method:"CASH", idempotencyKey:"queued",
    })).rejects.toThrow(/issuance/);
    expect((await list())[0].outstanding).toBe(300);
  });

  test("an oversized history never authorizes a deduction from partial evidence", async () => {
    const {t, orgId, userId, advanceId, plan} = await setup("chart");
    await t.run(async ctx => {
      await ctx.db.patch(advanceId, { recoveredMinor: 501 });
      for (let index = 0; index < 501; index++) {
        await ctx.db.insert("employeeAdvanceRecoveries", {
          orgId, advanceId, userId, currency: "JOD", source: "DIRECT",
          recoveredAt: Date.now(), recoveredBy: userId, amountMinor: 1,
        });
      }
    });
    await expect(plan([row(2, 20)], 0, advanceId, 501)).rejects.toThrow(/extended repayment history/);
    const saved = await t.run(ctx => ctx.db.get(advanceId));
    expect(saved?.repaymentPlan).toBeUndefined();
    expect(saved?.recoveredMinor).toBe(501);
  });

  test("a prior direct reversal cannot fund a planned payoff", async () => {
    const {t, asAdmin, orgId, advanceId, plan} = await setup("chart");
    const id = await asAdmin.mutation(api.payroll.recoverAdvance,{
      orgId, advanceId, amount:10, method:"CASH", idempotencyKey:"partial",
    });
    const original = await t.run(ctx=>ctx.db.query("accountingEvents").withIndex("by_org_idempotency",
      q=>q.eq("orgId",orgId).eq("idempotencyKey",`employee_advance_recovered_${id}`)).unique());
    if (!original) throw new Error("Expected repayment");
    await asAdmin.mutation(internal.accountingLedger.reverse, {
      orgId, originalEventId:original._id, reversalDate:Date.now(), reason:"test", idempotencyKey:"rev-direct"
    });
    await expect(plan([row(2,290)],0,advanceId,10000)).rejects.toThrow(/previous/);
  });

  test("a planned payoff protects earlier payroll recoveries without allocation fields", async () => {
    const { t, orgId, advanceId, plan, create, items, approve, pay, asAdmin, list } = await setup("chart");
    await plan([row(1,50)]);
    const january=await create(1);
    await approve(january);
    await pay(january);
    const slip=(await items(january))[0];
    const original=await t.run(async ctx=>{
      const receipt=await ctx.db.query("employeeAdvanceRecoveries").withIndex("by_advance", q=>q.eq("advanceId",advanceId)).unique();
      if(!receipt) throw new Error("Expected repayment");
      await ctx.db.patch(receipt._id,{plannedDate:undefined});
      await ctx.db.patch(slip._id,{advanceAllocations:undefined});
      await ctx.db.patch(advanceId,{planRevision:undefined,repaymentPlan:undefined});
      return ctx.db.query("accountingEvents").withIndex("by_org_idempotency",
        q=>q.eq("orgId",orgId).eq("idempotencyKey",`payroll_paid_${slip._id}`)).unique();
    });
    if (!original) throw new Error("Expected payroll payment");
    await plan([row(2,250)],0,advanceId,50000);
    const february=await create(2);
    await approve(february);
    await pay(february);
    await expect(asAdmin.mutation(internal.accountingLedger.reverse, {
      orgId,originalEventId:original._id,reversalDate:Date.now(),reason:"test",idempotencyKey:"rev-legacy"
    })).rejects.toThrow(/advance plan/);
    expect((await list())[0].outstanding).toBe(0);
  });

  test("invalid and stale plans cannot displace the last reviewed instructions", async () => {
    const { plan, list, create, issue } = await setup();
    for (const invalid of [[row(1, 301)], [row(1, 1),row(1, 10, 31)], [row(1, 0)], [row(1, NaN)], [row(1,0.0001)],
      [row(1, 151), row(2, 150)], [row(1, -20)], [row(0, 1, 1)], [{date: Date.now(), amount: 1}]]) {
      await expect(plan(invalid)).rejects.toThrow();
    }
    await plan([row(1, 290)]);
    await expect(plan([])).rejects.toThrow(/changed/);
    expect((await list())[0].installments).toEqual([row(1, 290)]);
    await plan([row(1, 300)], 0, await issue());
    await expect(create(1)).rejects.toThrow(/gross/);
  });

  test("self-benefit, unauthorized edits and cross-tenant plan changes are refused", async () => {
    const { t, plan, roleId, advanceId, orgId, asAdmin, create, items, approve } = await setup();
    const other = await t.run(ctx => ctx.db.insert("organizations", {name:"other", createdAt:Date.now()}));
    const foreign = await t.run(async ctx => {
      const original = await ctx.db.get(advanceId);
      if (!original) throw new Error("missing fixture");
      return ctx.db.insert("employeeAdvances", { orgId:other, userId:original.userId, currency:"JOD", amountMinor:100000,
        recoveredMinor:0, status:"OUTSTANDING", date:1, updatedAt:1, createdAt:1 });
    });
    const runId = await create(1);
    await approve(runId);
    const item = (await items(runId))[0];
    await t.run(ctx => ctx.db.patch(item._id, { advanceAllocations: [{advanceId:foreign,date:row(1,1).date,amountMinor:5000}] }));
    for (const status of ["APPROVED","PAID","CANCELLED"] as const) {
      await t.run(ctx => ctx.db.patch(runId, {status}));
      await expect(items(runId)).rejects.toThrow(/verified/);
    }
    await expect(plan([row(1, 5)], 0, foreign)).rejects.toThrow(/organization/);
    await t.run(ctx => ctx.db.patch(roleId, {isSystemOwnerRole:false}));
    await expect(plan([row(1,5)])).rejects.toThrow(/owner/);
    await t.run(ctx => ctx.db.patch(roleId, {permissions:["view:payroll"]}));
    await expect(plan([row(1,5)])).rejects.toThrow(/manage:payroll/);
    expect((await asAdmin.query(api.payroll.listAdvances, { orgId }))[0].installments).toEqual([]);
  });

  test("compensation does not disclose a former member's profile", async () => {
    const { asAdmin, t, orgId, userId, roleId } = await setup();
    const foreignId = await t.run(async ctx => {
      const other = await ctx.db.insert("organizations", { name:"Other", createdAt:Date.now() });
      const foreign = await ctx.db.insert("users", { clerkId:"gone", email:"gone@pay.test", name:"Private" });
      const member = await ctx.db.insert("memberships", {orgId, userId:foreign, roleId});
      await ctx.db.insert("memberships", {orgId:other, userId:foreign, roleId:await ctx.db.insert("roles",{orgId:other,name:"Other",permissions:[]})});
      return {member, foreign};
    });
    await asAdmin.mutation(api.payroll.setCompensation, { orgId, userId:foreignId.foreign, monthlySalary:100 });
    expect(await asAdmin.query(api.payroll.listCompensation, {orgId})).toHaveLength(2);
    await t.run(ctx => ctx.db.delete(foreignId.member));
    expect(await asAdmin.query(api.payroll.listCompensation, {orgId})).toMatchObject([{ userId }]);
  });

  test("historical approval without line proof needs fresh approval even for the same amount", async () => {
    const { plan, create, items, approve, pay, t, list } = await setup();
    await plan([row(1, 50)]);
    const id = await create(1);
    await approve(id);
    const item = (await items(id))[0];
    await t.run(ctx => ctx.db.patch(item._id, {advanceAllocations: undefined}));
    expect((await pay(id)).status).toBe("NEEDS_REAPPROVAL");
    expect((await list())[0].repayments).toEqual([]);
  });
});
