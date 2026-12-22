/**
 * Shared setup for the convex/openingClosureReaders.scrum858.*.test.ts suites (SCRUM-858; split for
 * CI time in SCRUM-1149). Every balance and name here is synthetic.
 */
import { expect } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "./convexTest";
import { settleScheduledOnly } from "./outboxWork";
import { supplierIdFor } from "./supplierFixture";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import type { Id } from "../convex/_generated/dataModel";
import { getCumulativeBalancesAsOf } from "../convex/accounting/accountSnapshots";

export const LABEL_EN = "Unexplained opening-balance reconciliation difference";

// Synthetic balances. Debits 170_000 = advance 100_000 + recoverable 50_000 + custom recoverable 20_000;
// credits 170_000 = capital 80_000 + custom payable 30_000 + retained-earnings offset 60_000.
export async function fixture(openingDate?: number, unallocatedLiability = false, limited = false) {
  await import("../convex/accountingOutbox");
  const t = convexTestWithComponents(schema, import.meta.glob("../convex/**/*.*s"), limited ? { transactionLimits: true } : {});
  registerRateLimiter(t);
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "QA TEST closure readers", createdAt: Date.now() });
    const ownerId = await ctx.db.insert("users", { clerkId: "closure-owner", email: "owner@example.test" });
    const employeeId = await ctx.db.insert("users", { clerkId: "closure-employee", email: "employee@example.test" });
    const ownerRole = await ctx.db.insert("roles", { orgId, name: "OWNER", isSystemOwnerRole: true, permissions: [] });
    const staffRole = await ctx.db.insert("roles", { orgId, name: "ACCOUNTANT", permissions: ["view:finance"] });
    await ctx.db.insert("memberships", { orgId, userId: ownerId, roleId: ownerRole });
    await ctx.db.insert("memberships", { orgId, userId: employeeId, roleId: staffRole });
    await ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now() });
    await ctx.db.insert("orgSettings", { orgId, currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: ["CASH"] });
    return { orgId, employeeId };
  });
  const owner = t.withIdentity({ subject: "closure-owner" });
  const { orgId, employeeId } = ids;
  await owner.mutation(api.chartOfAccounts.initialize, { orgId });
  const year = new Date().getUTCFullYear();
  const asOfDate = Date.UTC(year, 0, 1);
  await owner.mutation(api.accountingPeriods.create, { orgId, startDate: asOfDate,
    endDate: Date.UTC(year, 11, 31, 23, 59, 59, 999), fiscalYear: year, periodNumber: 1 });
  const [period] = await owner.query(api.accountingPeriods.list, { orgId });
  if (!period) throw new Error("Missing synthetic period");
  await owner.mutation(api.accountingPeriods.open, { orgId, periodId: period._id });
  const partnerA = await owner.mutation(api.partnerEquity.add, { orgId, partnerName: "Synthetic A", idempotencyKey: "closure-partner-a" });
  const partnerB = await owner.mutation(api.partnerEquity.add, { orgId, partnerName: "Synthetic B", idempotencyKey: "closure-partner-b" });
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const bySystemKey = (key: string) => {
    const row = accounts.find((account) => account.systemKey === key);
    if (!row) throw new Error(`Missing synthetic account ${key}`);
    return row;
  };
  const advances = bySystemKey("EMPLOYEE_ADVANCES");
  const receivable = bySystemKey("RECEIVABLE_FROM_SUPPLIERS");
  const capital = bySystemKey("PARTNER_CAPITAL");
  const retained = bySystemKey("RETAINED_EARNINGS");
  const customAsset = await owner.mutation(api.chartOfAccounts.create, { orgId, code: "1998",
    name: "Synthetic declared recoverable control", type: "ASSET", normalBalance: "DEBIT",
    currencyRestriction: "JOD", isControlAccount: true, allowManualPosting: false });
  const customEquity = await owner.mutation(api.chartOfAccounts.create, { orgId, code: "3998",
    name: "Synthetic explicit capital", type: "EQUITY", normalBalance: "CREDIT" });
  const customLiability = await owner.mutation(api.chartOfAccounts.create, { orgId, code: "1999",
    name: "Synthetic declared payable control", type: "LIABILITY", normalBalance: "CREDIT",
    currencyRestriction: "JOD", isControlAccount: true, allowManualPosting: false });
  const liabilityAllocation = unallocatedLiability
    ? { kind: "UNALLOCATED_LIABILITY" as const, rowKey: "pay-custom", accountId: customLiability, amountMinor: 30_000,
      purpose: "UNIDENTIFIED_RECEIPT" as const, title: "Synthetic unidentified receipt" }
    : { kind: "OTHER_PAYABLE" as const, rowKey: "pay-custom", accountId: customLiability, amountMinor: 30_000,
      counterpartyName: "Synthetic creditor", title: "Synthetic custom-control obligation" };
  const supplierId = await supplierIdFor(t, orgId, "Synthetic supplier");
  const payload = { orgId, expectedCurrency: "JOD", asOfDate: openingDate ?? asOfDate,
    lines: [
      { accountId: advances._id, debitMinor: 100_000, creditMinor: 0 },
      { accountId: receivable._id, debitMinor: 50_000, creditMinor: 0 },
      { accountId: customAsset, debitMinor: 20_000, creditMinor: 0 },
      { accountId: capital._id, debitMinor: 0, creditMinor: 50_000 },
      { accountId: customEquity, debitMinor: 0, creditMinor: 30_000 },
      { accountId: customLiability, debitMinor: 0, creditMinor: 30_000 },
      { accountId: retained._id, debitMinor: 0, creditMinor: 60_000 },
    ],
    allocations: [
      { kind: "EMPLOYEE_ADVANCE" as const, rowKey: "adv-1", accountId: advances._id, userId: employeeId,
        amountMinor: 100_000, note: "Synthetic historical remaining debt" },
      { kind: "SUPPLIER_RECOVERABLE" as const, rowKey: "rec-system", accountId: receivable._id, amountMinor: 50_000,
        counterpartyName: "Synthetic supplier", supplierId, title: "Synthetic system-control claim", purpose: "CLAIM" as const },
      { kind: "SUPPLIER_RECOVERABLE" as const, rowKey: "rec-custom", accountId: customAsset, amountMinor: 20_000,
        counterpartyName: "Synthetic supplier", supplierId, title: "Synthetic custom-control claim", purpose: "CLAIM" as const },
      { kind: "PARTNER_CAPITAL" as const, rowKey: "cap-a", accountId: capital._id, partnerId: partnerA, amountMinor: 50_000 },
      { kind: "PARTNER_CAPITAL" as const, rowKey: "cap-b", accountId: customEquity, partnerId: partnerB, amountMinor: 30_000 },
      liabilityAllocation,
    ] };
  await settleScheduledOnly(t, orgId);
  await owner.mutation(api.accountingCutover.postOpeningBalanceDirect, payload);
  return { t, owner, orgId, employeeId, partnerA, partnerB, periodId: period._id };
}

export type Seed = Awaited<ReturnType<typeof fixture>>;

export async function ledger(seed: Seed) {
  return seed.t.run(async (ctx) => ({
    journals: await ctx.db.query("journalEntries").collect(),
    lines: await ctx.db.query("journalLines").collect(),
    snapshots: await ctx.db.query("accountBalanceSnapshots").collect(),
    events: await ctx.db.query("accountingEvents").collect(),
    pending: await ctx.db.query("pendingAccountingEvents").collect(),
    accounts: await ctx.db.query("chartOfAccounts").collect(),
  }));
}

export async function readers(seed: Seed) {
  const { owner, orgId } = seed;
  return {
    advances: await owner.query(api.accountingReports.employeeAdvancesReconciliation, { orgId }),
    recoverables: await owner.query(api.accountingReports.supplierRecoverablesReconciliation, { orgId }),
    partners: await owner.query(api.accountingReports.partnerCapitalReconciliation, { orgId }),
    payables: await owner.query(api.accountingReports.supplierPayablesReconciliation, { orgId }),
  };
}

export type SeededFamily = {
  sourceType: string;
  eventType: "EMPLOYEE_ADVANCE_PAID" | "SUPPLIER_COST_RECOVERY_RECEIVED";
  advanceRow: boolean;
};

export const ADVANCE_FAMILY: SeededFamily = { sourceType: "employeeAdvances", eventType: "EMPLOYEE_ADVANCE_PAID", advanceRow: true };

export const RECOVERY_FAMILY: SeededFamily = {
  sourceType: "supplierCostRecoveryReceipts", eventType: "SUPPLIER_COST_RECOVERY_RECEIVED", advanceRow: false,
};

/** Seeds pairs native advances, each issued once and reversed once, so 2 * pairs journals sit on the advances account. */
export async function seedReversedAdvancePairs(
  t: Seed["t"],
  orgId: Seed["orgId"],
  employeeId: Seed["employeeId"],
  advancesAccountId: Id<"chartOfAccounts">,
  actorId: Id<"users">,
  pairs: number,
  tag: string,
  family: SeededFamily = ADVANCE_FAMILY,
  balancingAccountId?: Id<"chartOfAccounts">,
  eventPayloadBytes = 0,
  ledgerOptions: { periodId?: Id<"accountingPeriods">; lineDescriptionBytes?: number } = {},
) {
  // Seed in chunks: under `transactionLimits` each insert's triggers also count against one function's read ceilings.
  const chunk = ledgerOptions.lineDescriptionBytes ? 4 : SEED_CHUNK;
  for (let from = 0; from < pairs; from += chunk) {
  await t.run(async (ctx) => {
    const now = Date.now();
    for (let i = from; i < Math.min(pairs, from + chunk); i++) {
      const advId = family.advanceRow
        ? String(await ctx.db.insert("employeeAdvances", {
            orgId,
            userId: employeeId,
            amountMinor: 1000,
            recoveredMinor: 1000,
            currency: "JOD",
            date: now,
            status: "RECOVERED",
            isDeleted: true,
            createdAt: now,
            updatedAt: now,
          }))
        : `${tag}-src-${i}`;

      const forwardEventId = await ctx.db.insert("accountingEvents", {
        orgId,
        eventType: family.eventType,
        sourceType: family.sourceType,
        sourceId: advId,
        eventVersion: 1,
        idempotencyKey: `${tag}-fwd-event-${i}`,
        occurredAt: now,
        accountingDate: now,
        currency: "JOD",
        payload: eventPayloadBytes > 0 ? { note: "x".repeat(eventPayloadBytes) } : {},
        status: "REVERSED",
        createdBy: actorId,
        createdAt: now,
      });

      const forwardJournalId = await ctx.db.insert("journalEntries", {
        orgId,
        accountingEventId: forwardEventId,
        journalNumber: `JE-${tag}-F${i}`,
        accountingDate: now,
        sourceType: family.sourceType,
        sourceId: advId,
        category: "SYSTEM",
        memo: `Pilot advance ${i}`,
        periodId: ledgerOptions.periodId,
        status: "REVERSED",
        currency: "JOD",
        postedBy: actorId,
        postedAt: now,
        createdAt: now,
      });

      await ctx.db.patch(forwardEventId, { journalEntryId: forwardJournalId });

      await ctx.db.insert("journalLines", {
        orgId,
        journalEntryId: forwardJournalId,
        lineNumber: 1,
        description: "x".repeat(ledgerOptions.lineDescriptionBytes ?? 0),
        accountId: advancesAccountId,
        debitMinor: 1000,
        creditMinor: 0,
        currency: "JOD",
        scale: 2,
        accountingDate: now,
      });
      if (balancingAccountId) {
        await ctx.db.insert("journalLines", { orgId, journalEntryId: forwardJournalId, lineNumber: 2, accountId: balancingAccountId,
          debitMinor: 0, creditMinor: 1000, currency: "JOD", scale: 2, accountingDate: now,
          description: "x".repeat(ledgerOptions.lineDescriptionBytes ?? 0) });
      }

      // Reversal
      const revEventId = await ctx.db.insert("accountingEvents", {
        orgId,
        eventType: family.eventType,
        sourceType: family.sourceType,
        sourceId: advId,
        eventVersion: 1,
        idempotencyKey: `${tag}-rev-event-${i}`,
        occurredAt: now,
        accountingDate: now,
        currency: "JOD",
        payload: eventPayloadBytes > 0 ? { note: "x".repeat(eventPayloadBytes) } : {},
        status: "POSTED",
        reversalOfEventId: forwardEventId,
        createdBy: actorId,
        createdAt: now,
      });

      const revJournalId = await ctx.db.insert("journalEntries", {
        orgId,
        accountingEventId: revEventId,
        journalNumber: `JE-${tag}-R${i}`,
        accountingDate: now,
        sourceType: family.sourceType,
        sourceId: advId,
        category: "REVERSAL",
        memo: `Pilot reversal ${i}`,
        periodId: ledgerOptions.periodId,
        status: "POSTED",
        currency: "JOD",
        reversalOfJournalEntryId: forwardJournalId,
        postedBy: actorId,
        postedAt: now,
        createdAt: now,
      });

      await ctx.db.patch(revEventId, { journalEntryId: revJournalId });

      await ctx.db.insert("journalLines", {
        orgId,
        journalEntryId: revJournalId,
        lineNumber: 1,
        description: "x".repeat(ledgerOptions.lineDescriptionBytes ?? 0),
        accountId: advancesAccountId,
        debitMinor: 0,
        creditMinor: 1000,
        currency: "JOD",
        scale: 2,
        accountingDate: now,
      });
      if (balancingAccountId) {
        await ctx.db.insert("journalLines", { orgId, journalEntryId: revJournalId, lineNumber: 2, accountId: balancingAccountId,
          debitMinor: 1000, creditMinor: 0, currency: "JOD", scale: 2, accountingDate: now,
          description: "x".repeat(ledgerOptions.lineDescriptionBytes ?? 0) });
      }
    }
  });
  }
}

export const SEED_CHUNK = 32;

/** Counts the reads one Convex function makes: every take/first/unique/get/collect is one index range, and each
 * returned document is one document scanned. Convex allows 4,096 ranges and 32,000 documents per function
 * (https://docs.convex.dev/production/state/limits). Harness evidence only: convex-test enforces neither limit. */
export const makeObserver = () => {
  const reads = { documents: 0, ranges: 0 };
  const observed = <T extends object>(target: T): T =>
    new Proxy(target, {
      get(object, key, receiver) {
        const member: unknown = Reflect.get(object, key, receiver);
        if (typeof member !== "function") return member;
        return (...args: unknown[]) => {
          const value: unknown = Reflect.apply(member, object, args);
          if (["take", "first", "unique", "get", "collect"].includes(String(key))) {
            reads.ranges += 1;
            return Promise.resolve(value).then((result) => {
              reads.documents += Array.isArray(result) ? result.length : 1;
              return result;
            });
          }
          return value !== null && typeof value === "object" ? observed(value) : value;
        };
      },
    });
  return { reads, observed };
};

// SCRUM-858 round 5 (Seat 2 MEDIUM): the provenance scan must keep reading only what it needs. Organization-wide
// history of other families must never make a small control history unavailable, and the scan must stay inside
// an explicit, stated read budget whichever strategy it picks. Observed counts are harness evidence only.
export async function cumulativeLimitSeed(descriptionBytes: number, unrelatedJournals: number, historyDebitKey = "CASH_ON_HAND") {
  const seed = await fixture(undefined, false, true);
  const { t, owner, orgId, employeeId, periodId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const recovery = accounts.find((row) => row.systemKey === "RECEIVABLE_FROM_SUPPLIERS");
  const cash = accounts.find((row) => row.systemKey === "CASH_ON_HAND");
  const retained = accounts.find((row) => row.systemKey === "RETAINED_EARNINGS");
  const historyDebit = accounts.find((row) => row.systemKey === historyDebitKey);
  const actor = await t.run((ctx) => ctx.db.query("users").first());
  if (!recovery || !cash || !retained || !historyDebit || !actor) throw new Error("Missing cumulative limit fixture accounts/actor");
  await t.run((ctx) => ctx.db.patch(periodId, { snapshotFastPathEligible: undefined }));
  await seedReversedAdvancePairs(t, orgId, employeeId, recovery._id, actor._id, 20, "cumulative", RECOVERY_FAMILY, cash._id, 0,
    { periodId, lineDescriptionBytes: descriptionBytes });
  for (let from = 0; from < unrelatedJournals; from += SEED_CHUNK) {
    await t.run(async (ctx) => {
      for (let i = from; i < Math.min(unrelatedJournals, from + SEED_CHUNK); i++) {
        const journalEntryId = await ctx.db.insert("journalEntries", {
          orgId, periodId, journalNumber: `JE-CUMULATIVE-${i}`, accountingDate: Date.now(), sourceType: "expenses",
          sourceId: `cumulative-${i}`, category: "SYSTEM", memo: "Synthetic unrelated balanced journal",
          status: "POSTED", currency: "JOD", postedBy: actor._id, postedAt: Date.now(), createdAt: Date.now(),
        });
        await ctx.db.insert("journalLines", { orgId, journalEntryId, lineNumber: 1, accountId: historyDebit._id,
          debitMinor: 1000, creditMinor: 0, currency: "JOD", scale: 2, accountingDate: Date.now() });
        await ctx.db.insert("journalLines", { orgId, journalEntryId, lineNumber: 2, accountId: retained._id,
          debitMinor: 0, creditMinor: 1000, currency: "JOD", scale: 2, accountingDate: Date.now() });
      }
    });
  }
  // Causal control: the cumulative GL read alone fits. The failure needs the preceding provenance work.
  const balances = await t.run((ctx) => getCumulativeBalancesAsOf(ctx, orgId, Date.now()));
  expect(balances.find((row) => row.accountId === recovery._id && row.currency === "JOD"))
    .toMatchObject({ debitMinor: 70_000, creditMinor: 20_000 });
  return seed;
}
