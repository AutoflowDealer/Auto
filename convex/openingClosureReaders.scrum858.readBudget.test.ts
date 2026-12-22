// @vitest-environment node
// SCRUM-858 slice 1, read budgets: retained history, snapshot close and provenance strategies.
// One of four files split from openingClosureReaders.scrum858.test.ts for CI time (SCRUM-1149).
//
// Owner ruling 2026-10-28 (binding): a difference is REPORTED under the fixed label and NEVER
// "resolved" by posting a journal, plug, clearing line or equity entry. Every tamper test therefore
// asserts that the ledger is byte-for-byte unchanged after the reader ran.
import { expect, test } from "vitest";
import { withFrozenScheduler } from "../test-utils/outboxWork";
import {
  fixture,
  type Seed,
  ADVANCE_FAMILY,
  seedReversedAdvancePairs,
  makeObserver,
  cumulativeLimitSeed,
} from "../test-utils/openingClosureReadersFixture";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  OPENING_DIFFERENCE_WARNING_BY_FAMILY,
  OPENING_RECON_UNAVAILABLE_WARNING_BY_FAMILY,
  SUPPLIER_PAYABLES_RECON_OVER_LIMIT_WARNING,
  OPENING_SUSPENSE_OPEN_WARNING,
} from "./utils/closeWarnings";
import { computeCloseChecklist } from "./accountingPeriods";
import {
  computeEmployeeAdvancesReconciliation,
  computeSupplierRecoverablesReconciliation,
  PROVENANCE_BATCH_DOC_BUDGET,
  PROVENANCE_RANGE_BUDGET,
} from "./accountingReports";

/** Seeds count journals of one source type that touch no account at all: organization-wide history of another family. */
async function seedUnrelatedJournals(t: Seed["t"], orgId: Seed["orgId"], actorId: Id<"users">, sourceType: string, count: number) {
  await t.run(async (ctx) => {
    const now = Date.now();
    for (let i = 0; i < count; i++) {
      await ctx.db.insert("journalEntries", {
        orgId, journalNumber: `JE-UNREL-${sourceType}-${i}`, accountingDate: now, sourceType, sourceId: `unrelated-${i}`,
        category: "SYSTEM", memo: "Unrelated history", status: "POSTED", currency: "JOD", postedBy: actorId, postedAt: now, createdAt: now,
      });
    }
  });
}

// R15f: zero suspense is not an open balance when a later verification read is refused.
test("R15f exhausted close headroom reports unverified suspense rather than an open balance", () => withFrozenScheduler(async () => {
  const seed = await cumulativeLimitSeed(160_000, 0);
  const { t, owner, orgId, employeeId, periodId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const advances = accounts.find(row => row.systemKey === "EMPLOYEE_ADVANCES");
  const cash = accounts.find(row => row.systemKey === "CASH_ON_HAND");
  const suspense = accounts.find(row => row.systemKey === "OPENING_SUSPENSE");
  const actor = await t.run(ctx => ctx.db.query("users").first());
  if (!advances || !cash || !suspense || !actor) throw new Error("Missing R15f synthetic accounts");
  expect(await t.run(ctx => ctx.db.query("journalLines").withIndex("by_org_account", q =>
    q.eq("orgId", orgId).eq("accountId", suspense._id)).collect())).toEqual([]);
  const small = await owner.query(api.accountingPeriods.closeChecklist, { orgId, periodId });
  expect(small.warnings).not.toContain(OPENING_SUSPENSE_OPEN_WARNING);
  await seedReversedAdvancePairs(t, orgId, employeeId, advances._id, actor._id, 20, "r15f-close", ADVANCE_FAMILY, cash._id, 0,
    { periodId, lineDescriptionBytes: 240_000 });
  const checklist = await owner.query(api.accountingPeriods.closeChecklist, { orgId, periodId });
  expect(checklist.warnings).not.toContain(OPENING_SUSPENSE_OPEN_WARNING);
  expect(checklist.warnings).toContain("[OPENING_SUSPENSE_UNAVAILABLE] The opening-balance suspense balance could not be verified. Review the opening source and ledger, then re-check.");
  await owner.mutation(api.accountingPeriods.close, { orgId, periodId, acknowledgedWarnings: checklist.warnings });
  expect((await t.run(ctx => ctx.db.get(periodId)))?.status).toBe("CLOSED");
}), 300_000);

async function retainedHeaderSeed(count = 11) {
  const seed = await fixture(undefined, false, true);
  const parent = await seed.t.run(ctx => ctx.db.query("openingBalanceDrafts").first());
  if (!parent) throw new Error("Missing R15f opening source");
  const { _id: _parentId, _creationTime: _created, ...header } = parent;
  for (let index = 0; index < count; index++) {
    await seed.t.run(async ctx => {
      const journal = await ctx.db.get(parent.journalEntryId!);
      if (!journal) throw new Error("Missing R15f current journal");
      const { _id: _journalId, _creationTime: _journalCreated, ...historical } = journal;
      const deletedJournal = await ctx.db.insert("journalEntries", { ...historical, status: "REVERSED", journalNumber: `R15f-${index}` });
      await ctx.db.delete(deletedJournal);
      await ctx.db.insert("openingBalanceDrafts", { ...header, journalEntryId: deletedJournal, memo: "x".repeat(800_000) });
    });
  }
  await seed.t.run(async ctx => {
    const recovery = await ctx.db.query("supplierCostRecoveries").first();
    if (!recovery) throw new Error("Missing R15f recovery");
    await ctx.db.patch(recovery._id, { amountDueMinor: recovery.amountDueMinor + 1 });
  });
  return seed;
}

test("R15f retained source history refuses without partial results or a generic reader exception", () => withFrozenScheduler(async () => {
  const { owner, orgId } = await retainedHeaderSeed(22);
  const result = await owner.query(api.accountingReports.supplierRecoverablesReconciliation, { orgId });
  expect(result).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OVER_LIMIT", currencies: [], byCurrency: {},
    isReconciled: false, unexplainedOpeningDifference: null });
}), 300_000);

test("R15f eleven retained headers reuse source proof and preserve the complete one-unit discrepancy", () => withFrozenScheduler(async () => {
  const { owner, orgId } = await retainedHeaderSeed();
  const result = await owner.query(api.accountingReports.supplierRecoverablesReconciliation, { orgId });
  expect(result).toMatchObject({ status: "AVAILABLE", isReconciled: false,
    byCurrency: { JOD: { glBalanceMinor: 70_000, subledgerBalanceMinor: 70_001, discrepancyMinor: -1 } },
    unexplainedOpeningDifference: { currencies: ["JOD"] } });
}), 300_000);

test("R15f retained source history becomes an acknowledgeable checklist unavailable warning", () => withFrozenScheduler(async () => {
  const { owner, orgId, periodId } = await retainedHeaderSeed();
  const checklist = await owner.query(api.accountingPeriods.closeChecklist, { orgId, periodId });
  expect(checklist.supplierRecoverablesReconciliation).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OVER_LIMIT",
    currencies: [], byCurrency: {}, unexplainedOpeningDifference: null });
  expect(checklist.warnings).toContain(OPENING_RECON_UNAVAILABLE_WARNING_BY_FAMILY.SUPPLIER_RECOVERABLES);
  expect(checklist.warnings).not.toContain(OPENING_DIFFERENCE_WARNING_BY_FAMILY.SUPPLIER_RECOVERABLES);
}), 300_000);

test("R15f checklist refuses truthfully after admission stage %s", () => withFrozenScheduler(async () => {
  const { t, orgId, periodId } = await fixture(undefined, false, true);
  const period = await t.run(ctx => ctx.db.get(periodId));
  if (!period) throw new Error("Missing R15f period");
  let completeAdmissions = 0;
  await t.run(ctx => computeCloseChecklist({ ...ctx, meta: {
    ...ctx.meta,
    getTransactionMetrics: async () => {
      completeAdmissions++;
      return ctx.meta.getTransactionMetrics();
    },
  } }, orgId, period));
  expect(completeAdmissions).toBeGreaterThan(128);
  console.info("R15f exhaustive admission stages", completeAdmissions);
  for (let stage = 0; stage < completeAdmissions; stage++) {
    let admissions = 0;
    let refused = false;
    const checklist = await t.run(ctx => computeCloseChecklist({ ...ctx, meta: {
      ...ctx.meta,
      getTransactionMetrics: async () => {
        const metrics = await ctx.meta.getTransactionMetrics();
        if (admissions++ < stage) return metrics;
        refused = true;
        return { ...metrics, bytesRead: { ...metrics.bytesRead, remaining: 0 } };
      },
    } }, orgId, period));
    expect(refused).toBe(true);
    expect(checklist.canClose).toBe(true);
    expect(checklist.warnings).not.toContain(OPENING_SUSPENSE_OPEN_WARNING);
    if (checklist.supplierPayablesReconciliation.status === "UNAVAILABLE") {
      expect(checklist.supplierPayablesReconciliation).toMatchObject({
        unavailableReason: "OVER_LIMIT", currencies: [], byCurrency: {}, isReconciled: false,
      });
      expect(checklist.warnings).toContain(SUPPLIER_PAYABLES_RECON_OVER_LIMIT_WARNING);
      expect(checklist.warnings).not.toContain(OPENING_DIFFERENCE_WARNING_BY_FAMILY.SUPPLIER_PAYABLES);
    }
    const families = [
      ["EMPLOYEE_ADVANCES", checklist.employeeAdvancesReconciliation],
      ["SUPPLIER_RECOVERABLES", checklist.supplierRecoverablesReconciliation],
      ["PARTNER_CAPITAL", checklist.partnerCapitalReconciliation],
    ] as const;
    for (const [family, result] of families) {
      if (result.status !== "UNAVAILABLE") continue;
      expect(result).toMatchObject({ unavailableReason: "OVER_LIMIT", currencies: [], byCurrency: {}, unexplainedOpeningDifference: null });
      expect(checklist.warnings).toContain(OPENING_RECON_UNAVAILABLE_WARNING_BY_FAMILY[family]);
      expect(checklist.warnings).not.toContain(OPENING_DIFFERENCE_WARNING_BY_FAMILY[family]);
    }
  }
}), 300_000);

function expectCumulativeSnapshotClose(descriptionBytes: number, unrelatedJournals: number) {
  return withFrozenScheduler(async () => {
    const { owner, orgId, periodId } = await cumulativeLimitSeed(descriptionBytes, unrelatedJournals);
    const checklist = await owner.query(api.accountingPeriods.closeChecklist, { orgId, periodId });
    expect(checklist.supplierRecoverablesReconciliation).toMatchObject({ status: "AVAILABLE", isReconciled: true });
    expect(checklist.supplierRecoverablesReconciliation.byCurrency.JOD).toMatchObject({
      glBalanceMinor: 70_000, subledgerBalanceMinor: 70_000, discrepancyMinor: 0,
    });
  });
}

test("cumulative GL closeChecklist uses elapsed snapshots for retained periods ('bytes')", () => expectCumulativeSnapshotClose(160_000, 0), 300_000);
test("cumulative GL closeChecklist uses elapsed snapshots for retained periods ('ranges')", () => expectCumulativeSnapshotClose(0, 4_000), 300_000);

test("cumulative GL close OVER_LIMIT remains an acknowledgeable warning", () => withFrozenScheduler(async () => {
  const seed = await cumulativeLimitSeed(160_000, 0);
  const { t, owner, orgId, employeeId, periodId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const advances = accounts.find((row) => row.systemKey === "EMPLOYEE_ADVANCES");
  const cash = accounts.find((row) => row.systemKey === "CASH_ON_HAND");
  const actor = await t.run((ctx) => ctx.db.query("users").first());
  if (!advances || !cash || !actor) throw new Error("Missing warning control accounts/actor");
  await seedReversedAdvancePairs(t, orgId, employeeId, advances._id, actor._id, 20, "close-fat", ADVANCE_FAMILY, cash._id, 0,
    { periodId, lineDescriptionBytes: 240_000 });
  const checklist = await owner.query(api.accountingPeriods.closeChecklist, { orgId, periodId });
  expect(checklist.supplierRecoverablesReconciliation).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OVER_LIMIT",
    isReconciled: false, currencies: [], byCurrency: {} });
  expect(checklist.warnings).toContain(OPENING_RECON_UNAVAILABLE_WARNING_BY_FAMILY.SUPPLIER_RECOVERABLES);
  await expect(owner.mutation(api.accountingPeriods.close, { orgId, periodId })).rejects.toThrow("Review and acknowledge every warning");
  await owner.mutation(api.accountingPeriods.close, { orgId, periodId, acknowledgedWarnings: checklist.warnings });
  expect((await t.run((ctx) => ctx.db.get(periodId)))?.status).toBe("CLOSED");
}), 300_000);

async function provenanceSeed() {
  const seed = await fixture();
  const accounts = await seed.owner.query(api.chartOfAccounts.list, { orgId: seed.orgId, activeOnly: true });
  const advances = accounts.find((a) => a.systemKey === "EMPLOYEE_ADVANCES");
  if (!advances) throw new Error("Missing system accounts");
  const actor = await seed.t.run(async (ctx) => ctx.db.query("users").first());
  if (!actor) throw new Error("Missing actor");
  return { ...seed, advancesId: advances._id, actor };
}

test("unrelated organization-wide expense history never makes the supplier recoverables reader unavailable", () => withFrozenScheduler(async () => {
  const { t, orgId, actor } = await provenanceSeed();
  await seedUnrelatedJournals(t, orgId, actor._id, "expenses", 4001);
  const result = await t.run((ctx) => computeSupplierRecoverablesReconciliation(ctx, orgId, undefined));
  expect(result).toMatchObject({ status: "AVAILABLE", isReconciled: true });
}), 120_000);

test("unrelated organization-wide payroll history never makes the employee advances reader unavailable", () => withFrozenScheduler(async () => {
  const { t, orgId, actor } = await provenanceSeed();
  await seedUnrelatedJournals(t, orgId, actor._id, "payrollItems", 4001);
  const result = await t.run((ctx) => computeEmployeeAdvancesReconciliation(ctx, orgId, undefined));
  expect(result).toMatchObject({ status: "AVAILABLE", isReconciled: true });
}), 120_000);

test("the per-id provenance strategy stays inside its stated range budget", () => withFrozenScheduler(async () => {
  const { t, orgId, employeeId, advancesId, actor } = await provenanceSeed();
  const pairs = Math.floor(PROVENANCE_RANGE_BUDGET / 3 / 2); // 2 journals per pair, 3 ranges per journal at worst
  await seedReversedAdvancePairs(t, orgId, employeeId, advancesId, actor._id, pairs, "perid");
  const obs = makeObserver();
  const result = await t.run((ctx) => computeEmployeeAdvancesReconciliation({ ...ctx, db: obs.observed(ctx.db) }, orgId, undefined));
  expect(result).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  // Provenance ranges <= budget; the rest of the reader (rows, accounts, queued-posting probe, balances) is a handful.
  expect(obs.reads.ranges).toBeLessThanOrEqual(PROVENANCE_RANGE_BUDGET + 25);
}), 120_000);

test("the batch provenance strategy reads at most its stated document budget and then refuses honestly", () => withFrozenScheduler(async () => {
  const { t, orgId, employeeId, advancesId, actor } = await provenanceSeed();
  await seedReversedAdvancePairs(t, orgId, employeeId, advancesId, actor._id, 600, "batch"); // 1,200 control journals: batch strategy
  await seedUnrelatedJournals(t, orgId, actor._id, "payrollItems", PROVENANCE_BATCH_DOC_BUDGET);
  const obs = makeObserver();
  const result = await t.run((ctx) => computeEmployeeAdvancesReconciliation({ ...ctx, db: obs.observed(ctx.db) }, orgId, undefined));
  expect(result).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OVER_LIMIT" });
  // control lines (1,200) + subledger rows (600) + the batch budget plus the one probe document; never the whole table.
  expect(obs.reads.documents).toBeLessThanOrEqual(1_200 + 600 + PROVENANCE_BATCH_DOC_BUDGET + 1 + 50);
  expect(obs.reads.ranges).toBeLessThan(100);
}), 120_000);

test.each([
  { strategy: "per-id", pairs: 2 },
  { strategy: "batch", pairs: 400 },
])("a net-zero foreign-family journal on the control account still refuses (%o)", ({ pairs }) => withFrozenScheduler(async () => {
  const { t, orgId, employeeId, advancesId, actor } = await provenanceSeed();
  await seedReversedAdvancePairs(t, orgId, employeeId, advancesId, actor._id, pairs, "foreign");
  await t.run(async (ctx) => {
    const now = Date.now();
    const journalEntryId = await ctx.db.insert("journalEntries", {
      orgId, journalNumber: "JE-FOREIGN-1", accountingDate: now, sourceType: "collectionPayments", sourceId: "foreign-1",
      category: "SYSTEM", memo: "Foreign family", status: "REVERSED", currency: "JOD", postedBy: actor._id, postedAt: now, createdAt: now,
    });
    for (const [lineNumber, debitMinor, creditMinor] of [[1, 500, 0], [2, 0, 500]] as const) {
      await ctx.db.insert("journalLines", {
        orgId, journalEntryId, lineNumber, accountId: advancesId, debitMinor, creditMinor, currency: "JOD", scale: 2, accountingDate: now,
      });
    }
  });
  const result = await t.run((ctx) => computeEmployeeAdvancesReconciliation(ctx, orgId, undefined));
  expect(result).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "SOURCE_FAMILY_UNSUPPORTED" });
}), 120_000);
