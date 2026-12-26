// @vitest-environment node
// SCRUM-858 slice 1, source provenance refusals and large native advance and recovery histories.
// One of four files split from openingClosureReaders.scrum858.test.ts for CI time (SCRUM-1149).
//
// Owner ruling 2026-10-28 (binding): a difference is REPORTED under the fixed label and NEVER
// "resolved" by posting a journal, plug, clearing line or equity entry. Every tamper test therefore
// asserts that the ledger is byte-for-byte unchanged after the reader ran.
import { expect, test, vi } from "vitest";
import { settleScheduledOnly, withFrozenScheduler } from "../test-utils/outboxWork";
import {
  LABEL_EN,
  fixture,
  type Seed,
  ledger,
  readers,
  ADVANCE_FAMILY,
  RECOVERY_FAMILY,
  seedReversedAdvancePairs,
  makeObserver,
} from "../test-utils/openingClosureReadersFixture";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { SUPPLIER_PAYABLES_RECON_OPENING_SOURCE_WARNING } from "./utils/closeWarnings";
import { computeCloseChecklist } from "./accountingPeriods";
import { computeEmployeeAdvancesReconciliation, computeSupplierRecoverablesReconciliation } from "./accountingReports";

type Allocation = NonNullable<Doc<"openingBalanceDrafts">["allocations"]>[number];

function expectRetaggedAllocationRefusal(family: "partners" | "recoverables" | "payables", retagResult = false) {
  return withFrozenScheduler(async () => {
  const seed = await fixture();
  expect((await readers(seed))[family]).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  await seed.t.run(async ctx => {
    const draft = await ctx.db.query("openingBalanceDrafts").first();
    const employee = (await ctx.db.query("users").collect()).find(row => row.clerkId === "closure-employee");
    if (!draft?.allocations || !employee) throw new Error("Missing retag fixture");
    const rowKey = { partners: "cap-b", recoverables: "rec-custom", payables: "pay-custom" }[family];
    await ctx.db.patch(draft._id, { allocations: draft.allocations.map((row): Allocation => {
      if (row.rowKey !== rowKey) return row;
      const base = { rowKey, accountId: row.accountId, amountMinor: row.amountMinor };
      if (family === "partners") return { ...base, kind: "OTHER_PAYABLE", counterpartyName: "Synthetic", title: "Synthetic" };
      if (family === "recoverables") return { ...base, kind: "EMPLOYEE_ADVANCE", userId: employee._id };
      return { ...base, kind: "UNALLOCATED_LIABILITY", purpose: "UNIDENTIFIED_RECEIPT", title: "Synthetic" };
    }) });
    if (retagResult) {
      const advance = await ctx.db.query("employeeAdvances").first();
      const payable = await ctx.db.query("vehicleSupplierPayables").first();
      if (!advance || !payable) throw new Error("Missing result retag targets");
      await ctx.db.patch(draft._id, { allocationResults: draft.allocationResults?.map(result => {
        if (result.rowKey !== rowKey) return result;
        return family === "partners" ? { kind: "OTHER_PAYABLE" as const, rowKey, payableId: payable._id }
          : { kind: "EMPLOYEE_ADVANCE" as const, rowKey, advanceId: advance._id };
      }) });
    }
    if (family === "partners") await ctx.db.delete(seed.partnerB);
    else if (family === "recoverables") {
      const row = (await ctx.db.query("supplierCostRecoveries").collect()).find(row => row.origin === "OPENING" && row.openingRowKey === rowKey);
      if (!row) throw new Error("Missing recovery");
      await ctx.db.delete(row._id);
    } else {
      const row = await ctx.db.query("vehicleSupplierPayables").first();
      if (!row) throw new Error("Missing payable");
      await ctx.db.delete(row._id);
    }
  });
  const before = await ledger(seed);
  expect((await readers(seed))[family]).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OPENING_SOURCE_UNAVAILABLE", isReconciled: false, currencies: [], byCurrency: {} });
  expect(await ledger(seed)).toEqual(before);
  });
}

test("retagged capital allocation cannot hide a deleted partner", () => expectRetaggedAllocationRefusal("partners"));
test("retagged recoverable allocation cannot hide a deleted recovery", () => expectRetaggedAllocationRefusal("recoverables"));
test("retagged payable allocation contradicting its result refuses", () => expectRetaggedAllocationRefusal("payables"));
test("retagged capital allocation and result still violate account policy", () => expectRetaggedAllocationRefusal("partners", true));
test("retagged recoverable allocation and result still violate account policy", () => expectRetaggedAllocationRefusal("recoverables", true));

test("a public unallocated custom liability is permitted and stays outside supplier payables", () => withFrozenScheduler(async () => {
  const seed = await fixture(undefined, true);
  const before = await ledger(seed);
  const result = (await readers(seed)).payables;
  expect(result).toMatchObject({ status: "AVAILABLE", isReconciled: true, currencies: [], byCurrency: {} });
  expect(await ledger(seed)).toEqual(before);
}));

function expectMixedLiabilityRefusal(variant: "families" | "purposes") {
  return withFrozenScheduler(async () => {
  const seed = await fixture(undefined, variant === "purposes");
  await seed.t.run(async ctx => {
    const draft = await ctx.db.query("openingBalanceDrafts").first();
    const row = draft?.allocations?.find(row => row.rowKey === "pay-custom");
    if (!draft?.allocations || !row) throw new Error("Missing declared liability");
    const extra: Allocation = { kind: "UNALLOCATED_LIABILITY", rowKey: "pool-extra", accountId: row.accountId,
      amountMinor: 15_000, purpose: "CUSTOMER_DEPOSIT", title: "Synthetic second pool" };
    await ctx.db.patch(draft._id, {
      allocations: [...draft.allocations.map(row => row.rowKey === "pay-custom" ? { ...row, amountMinor: 15_000 } : row), extra],
      allocationResults: [...(draft.allocationResults ?? []), { kind: "UNALLOCATED_LIABILITY", rowKey: "pool-extra", purpose: "CUSTOMER_DEPOSIT" }],
    });
  });
  const before = await ledger(seed);
  expect((await readers(seed)).payables).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OPENING_SOURCE_UNAVAILABLE", isReconciled: false });
  expect(await ledger(seed)).toEqual(before);
  });
}

test("mixed declared liability families cannot certify an opening control", () => expectMixedLiabilityRefusal("families"));
test("mixed declared liability purposes cannot certify an opening control", () => expectMixedLiabilityRefusal("purposes"));

test("an unallocated liability purpose retag contradicting its posted result refuses", () => withFrozenScheduler(async () => {
  const seed = await fixture(undefined, true);
  await seed.t.run(async ctx => {
    const draft = await ctx.db.query("openingBalanceDrafts").first();
    if (!draft?.allocations) throw new Error("Missing opening pool");
    await ctx.db.patch(draft._id, { allocations: draft.allocations.map(row => row.kind === "UNALLOCATED_LIABILITY"
      ? { ...row, purpose: "CUSTOMER_DEPOSIT" as const } : row) });
  });
  const before = await ledger(seed);
  expect((await readers(seed)).payables).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OPENING_SOURCE_UNAVAILABLE", isReconciled: false });
  expect(await ledger(seed)).toEqual(before);
}));

test("native advance issuance, cash repayment and payroll deduction retain supported provenance", () => withFrozenScheduler(async () => {
  const year = new Date().getUTCFullYear();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(year, 0, 15));
  try {
  const seed = await fixture();
  const { owner, orgId, employeeId } = seed;
  await owner.mutation(api.payroll.recordAdvance, { orgId, userId: employeeId, amount: 25, method: "CASH", idempotencyKey: "supported-advance" });
  await settleScheduledOnly(seed.t, orgId);
  expect((await readers(seed)).advances).toMatchObject({ status: "AVAILABLE", isReconciled: true,
    byCurrency: { JOD: { glBalanceMinor: 125_000, subledgerBalanceMinor: 125_000 } } });
  const advance = await seed.t.run(ctx => ctx.db.query("employeeAdvances").first());
  if (!advance) throw new Error("Missing opening advance");
  await owner.mutation(api.payroll.recoverAdvance, { orgId, advanceId: advance._id, amount: 5, method: "CASH", idempotencyKey: "supported-recovery" });
  await settleScheduledOnly(seed.t, orgId);
  expect((await readers(seed)).advances).toMatchObject({ status: "AVAILABLE", isReconciled: true,
    byCurrency: { JOD: { glBalanceMinor: 120_000, subledgerBalanceMinor: 120_000 } } });
  await owner.mutation(api.payroll.setCompensation, { orgId, userId: employeeId, monthlySalary: 40 });
  await owner.mutation(api.payroll.setAdvancePlan, { orgId, advanceId: advance._id, expectedRevision: 0, expectedRecoveredMinor: 5000, installments: [{ date: Date.UTC(year, 0, 15), amount: 40 }] });
  clock.mockReturnValue(Date.UTC(year, 5, 15));
  const runId = await owner.mutation(api.payroll.createRun, { orgId, periodYear: year, periodMonth: 1 });
  await owner.mutation(api.payroll.approveRun, { orgId, runId, reviewed: (await owner.query(api.payroll.listRunItems, { orgId, runId })).map(i => i.reviewKey) });
  await owner.mutation(api.payroll.payRun, { orgId, runId, approvalRevision: 1, method: "CASH" });
  await settleScheduledOnly(seed.t, orgId);
  const before = await ledger(seed);
  expect((await readers(seed)).advances).toMatchObject({ status: "AVAILABLE", isReconciled: true,
    byCurrency: { JOD: { glBalanceMinor: 80_000, subledgerBalanceMinor: 80_000 } }, unexplainedOpeningDifference: null });
  expect(await ledger(seed)).toEqual(before);
  } finally { clock.mockRestore(); }
}));

async function postLegacyEmployeeFee(seed: Seed, currency: string) {
  const { buildFinancedSalePostingPlan } = await import("./utils/financedSalePostingPlan");
  const { postAccountingEvent } = await import("./accounting/postingEngine");
  const built = buildFinancedSalePostingPlan({ currency, legalInvoiceConsiderationMinor: 10_000,
    legalInvoiceIssuedTo: "FINANCE_COMPANY", financierIsConfiguredExternal: true, grossDealerSettlementMinor: 10_000,
    storedExpectedDealerRemittanceMinor: 9_300, components: [{ sourceKind: "FEE", sourceId: "legacy-fee",
      label: "Synthetic employee fee", amountMinor: 700, treatment: "EMPLOYEE_RECEIVABLE" }],
    customerReceivableMinor: 0, depositLiabilityAppliedMinor: 0 });
  if (!built.ok) throw new Error(built.refusal.code);
  return seed.t.run(async ctx => {
    const actor = await ctx.db.query("users").first();
    if (!actor) throw new Error("Missing actor");
    const customerId = await ctx.db.insert("customers", { orgId: seed.orgId, firstName: "Synthetic", lastName: "Buyer" });
    const vehicleId = await ctx.db.insert("vehicles", { orgId: seed.orgId, vin: "LEGACYEMPLOYEE", make: "Toyota", model: "Camry",
      year: 2024, mileage: 10, color: "White", fuelType: "Gas", transmission: "Auto", sellingPrice: 10, status: "AVAILABLE", sourceType: "STOCK" });
    const posted = await postAccountingEvent(ctx, { orgId: seed.orgId, eventType: "SALE_COMPLETED", sourceType: "sales",
      sourceId: "synthetic-legacy-financed-sale", eventVersion: 1, occurredAt: Date.now(), accountingDate: Date.now(), currency,
      idempotencyKey: "legacy-employee-fee", actorId: actor._id,
      payload: { saleId: "synthetic-legacy-financed-sale", saleAmountMinor: 10_000, costMinor: 0, currency, customerId, vehicleId,
        isSourced: false, taxConventionExclusive: true, financedSalePlan: { ...built.plan, payerNameSnapshot: "Synthetic financier" } } });
    if (!posted.eventId || !posted.journalEntryId) throw new Error("Legacy fee was not posted");
    return { ...posted, eventId: posted.eventId, journalEntryId: posted.journalEntryId, actorId: actor._id };
  });
}

function expectEmployeeFeeRefusal(state: "legitimate" | "offset" | "deleted" | "reversed" | "USD") {
  return withFrozenScheduler(async () => {
  const seed = await fixture();
  expect((await readers(seed)).advances).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  const posted = await postLegacyEmployeeFee(seed, state === "USD" ? "USD" : "JOD");
  if (state === "offset" || state === "deleted") await seed.t.run(async ctx => {
    const advance = await ctx.db.query("employeeAdvances").first();
    if (!advance) throw new Error("Missing advance");
    if (state === "offset") await ctx.db.patch(advance._id, { amountMinor: 100_700 });
    else await ctx.db.delete(advance._id);
  });
  if (state === "reversed") {
    const { reverseAccountingEvent } = await import("./accounting/reversals");
    await seed.t.run(ctx => reverseAccountingEvent(ctx, { orgId: seed.orgId, originalEventId: posted.eventId,
      reversalDate: Date.now(), reason: "Synthetic legacy fee reversal", actorId: posted.actorId, idempotencyKey: "legacy-fee-reversal" }));
  }
  const before = await ledger(seed);
  expect(await seed.owner.query(api.accountingReports.employeeAdvancesReconciliation, { orgId: seed.orgId })).toMatchObject({
    status: "UNAVAILABLE", unavailableReason: "SOURCE_FAMILY_UNSUPPORTED", isReconciled: false,
    currencies: [], byCurrency: {}, unexplainedOpeningDifference: null,
  });
  if (state === "legitimate") {
    const checklist = await seed.owner.query(api.accountingPeriods.closeChecklist, { orgId: seed.orgId, periodId: seed.periodId });
    expect(checklist.warnings).toContain("Employee advances reconciliation could not be completed: the control account includes source families outside payroll advances. Reconcile the whole control account manually.");
    expect(checklist.warnings).not.toContain("Supplier recoverables reconciliation could not be completed: the control account includes source families outside supplier cost recoveries. Reconcile the whole control account manually.");
  }
  expect(await ledger(seed)).toEqual(before);
  });
}

test("employee fee provenance refuses legitimate legacy fees without posting", () => expectEmployeeFeeRefusal("legitimate"));
test("employee fee provenance refuses an offsetting advance tamper without posting", () => expectEmployeeFeeRefusal("offset"));
test("employee fee provenance refuses a deleted advance without posting", () => expectEmployeeFeeRefusal("deleted"));
test("employee fee provenance refuses reversed zero-net history without posting", () => expectEmployeeFeeRefusal("reversed"));
test("employee fee provenance refuses a second currency without posting", () => expectEmployeeFeeRefusal("USD"));

// PR #710 fix-round: classification metadata cannot select its own GL population.
function expectLostAllocationUnavailable(family: "payables" | "recoverables" | "partners", rowKey: string) {
  return withFrozenScheduler(async () => {
  const seed = await fixture();
  expect((await readers(seed))[family]).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  await seed.t.run(async (ctx) => {
    const draft = await ctx.db.query("openingBalanceDrafts").first();
    if (!draft) throw new Error("Missing opening metadata fixture");
    await ctx.db.patch(draft._id, { allocations: draft.allocations?.filter(row => row.rowKey !== rowKey) });
    if (family === "partners") await ctx.db.delete(seed.partnerB);
    else if (family === "payables") {
      const row = await ctx.db.query("vehicleSupplierPayables").first();
      if (!row) throw new Error("Missing custom payable");
      await ctx.db.delete(row._id);
    } else {
      const row = (await ctx.db.query("supplierCostRecoveries").collect()).find(row => row.origin === "OPENING" && row.openingRowKey === rowKey);
      if (!row) throw new Error("Missing custom recovery");
      await ctx.db.delete(row._id);
    }
  });
  const before = await ledger(seed);
  expect((await readers(seed))[family]).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OPENING_SOURCE_UNAVAILABLE", isReconciled: false });
  expect(await ledger(seed)).toEqual(before);
  });
}

test("lost allocation metadata cannot hide retained payables GL", () => expectLostAllocationUnavailable("payables", "pay-custom"));
test("lost allocation metadata cannot hide retained recoverables GL", () => expectLostAllocationUnavailable("recoverables", "rec-custom"));
test("lost allocation metadata cannot hide retained partners GL", () => expectLostAllocationUnavailable("partners", "cap-b"));

function expectFutureOpeningUnavailable(endpoint: ReconciliationEndpoint) {
  return withFrozenScheduler(async () => {
  const year = new Date().getUTCFullYear();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(year, 5, 15));
  try {
    const openingDate = Date.UTC(year, 5, 17);
    const seed = await fixture(openingDate);
    expect(await seed.owner.query(endpoint, { orgId: seed.orgId, toDate: openingDate })).toMatchObject({ status: "AVAILABLE", isReconciled: true });
    const before = await ledger(seed);
    for (const toDate of [undefined, Date.UTC(year, 5, 16)]) {
      expect(await seed.owner.query(endpoint, { orgId: seed.orgId, toDate })).toMatchObject({
        status: "UNAVAILABLE", unavailableReason: "AS_OF_DATE_UNSUPPORTED", isReconciled: false, currencies: [], byCurrency: {},
      });
    }
    expect(await ledger(seed)).toEqual(before);
  } finally { clock.mockRestore(); }
  });
}

test("future-dated opening refuses earlier advances populations", () => expectFutureOpeningUnavailable(api.accountingReports.employeeAdvancesReconciliation));
test("future-dated opening refuses earlier recoverables populations", () => expectFutureOpeningUnavailable(api.accountingReports.supplierRecoverablesReconciliation));
test("future-dated opening refuses earlier partners populations", () => expectFutureOpeningUnavailable(api.accountingReports.partnerCapitalReconciliation));

// Supplier payables is the one family whose subledger is rebuilt AS OF the cutoff (SCRUM-876, #739): an opening dated
// after the cutoff is then absent from BOTH sides, so an earlier cutoff reconciles at zero instead of refusing.
test("future-dated opening refuses earlier payables populations", () => withFrozenScheduler(async () => {
  const year = new Date().getUTCFullYear();
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(year, 5, 15));
  try {
    const openingDate = Date.UTC(year, 5, 17);
    const seed = await fixture(openingDate);
    expect(await seed.owner.query(api.accountingReports.supplierPayablesReconciliation, { orgId: seed.orgId, toDate: openingDate })).toMatchObject({ status: "AVAILABLE", isReconciled: true });
    const before = await ledger(seed);
    for (const toDate of [undefined, Date.UTC(year, 5, 16)]) {
      expect(await seed.owner.query(api.accountingReports.supplierPayablesReconciliation, { orgId: seed.orgId, toDate })).toMatchObject({
        status: "AVAILABLE", isReconciled: true, byCurrency: {},
      });
    }
    expect(await ledger(seed)).toEqual(before);
  } finally { clock.mockRestore(); }
}));

test("supplier payables refuses past cutoffs and non-finite dates", () => withFrozenScheduler(async () => {
  const seed = await fixture();
  // A finite past cutoff is supported (dated reconstruction, SCRUM-876); only a non-finite one is refused.
  expect(await seed.owner.query(api.accountingReports.supplierPayablesReconciliation, { orgId: seed.orgId, toDate: Date.now() - 60_000 })).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  for (const toDate of [Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(await seed.owner.query(api.accountingReports.supplierPayablesReconciliation, { orgId: seed.orgId, toDate })).toMatchObject({
      status: "UNAVAILABLE", unavailableReason: "INVALID_DATE", isReconciled: false, currencies: [], byCurrency: {},
    });
  }
}));

test("an opening supplier recovery receipt stays in the supported family", () => withFrozenScheduler(async () => {
  const seed = await fixture();
  const recovery = await seed.t.run(async ctx => (await ctx.db.query("supplierCostRecoveries").collect()).find(row => row.origin === "OPENING" && row.openingRowKey === "rec-custom"));
  if (!recovery) throw new Error("Missing opening recovery fixture");
  await seed.owner.mutation(api.supplierCostRecoveries.recordReceipt, { orgId: seed.orgId, recoveryId: recovery._id,
    amountMinor: 1_000, method: "CASH", receivedDate: Date.now(), idempotencyKey: "closure-recovery-receipt" });
  const before = await ledger(seed);
  expect(await seed.owner.query(api.accountingReports.supplierRecoverablesReconciliation, { orgId: seed.orgId })).toMatchObject({
    status: "AVAILABLE", isReconciled: true, byCurrency: { JOD: { glBalanceMinor: 69_000, subledgerBalanceMinor: 69_000, discrepancyMinor: 0 } }, unexplainedOpeningDifference: null,
  });
  expect(await ledger(seed)).toEqual(before);
}));

test("an orphan opening journal cannot hide a deleted custom payable", () => withFrozenScheduler(async () => {
  const seed = await fixture();
  await seed.t.run(async (ctx) => {
    const payable = await ctx.db.query("vehicleSupplierPayables").first();
    const draft = await ctx.db.query("openingBalanceDrafts").first();
    if (!payable || !draft) throw new Error("Missing opening provenance fixture");
    await ctx.db.delete(payable._id);
    await ctx.db.delete(draft._id);
  });
  const before = await ledger(seed);
  const result = await seed.owner.query(api.accountingReports.supplierPayablesReconciliation, { orgId: seed.orgId });
  expect(result).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OPENING_SOURCE_UNAVAILABLE", isReconciled: false, currencies: [], byCurrency: {} });
  expect(await ledger(seed)).toEqual(before);
}));

type ReconciliationEndpoint = typeof api.accountingReports.employeeAdvancesReconciliation;

test("missing payable provenance has a truthful close warning", () => withFrozenScheduler(async () => {
  const seed = await fixture();
  await seed.t.run(async (ctx) => {
    const draft = await ctx.db.query("openingBalanceDrafts").first();
    if (!draft) throw new Error("Missing opening fixture");
    await ctx.db.delete(draft._id);
  });
  const checklist = await seed.owner.query(api.accountingPeriods.closeChecklist, { orgId: seed.orgId, periodId: seed.periodId });
  expect(checklist.warnings).toContain(SUPPLIER_PAYABLES_RECON_OPENING_SOURCE_WARNING);
  expect(checklist.warnings).not.toContain("Supplier payables reconciliation could not be completed: there are too many records to verify in one pass. Review supplier payables manually.");
}));

async function expectHistoricalDatesUnavailable(endpoint: ReconciliationEndpoint) {
  return withFrozenScheduler(async () => {
    const seed = await fixture();
    for (const toDate of [Date.UTC(new Date().getUTCFullYear(), 0, 1) - 1, Date.now() - 60_000]) {
      const result = await seed.owner.query(endpoint, { orgId: seed.orgId, toDate });
      expect(result).toEqual({ status: "UNAVAILABLE", unavailableReason: "AS_OF_DATE_UNSUPPORTED", isReconciled: false, currencies: [], byCurrency: {}, unexplainedOpeningDifference: null });
    }
  });
}

test("employee advances refuses unsupported historical dates including before cutover and intraday", () => expectHistoricalDatesUnavailable(api.accountingReports.employeeAdvancesReconciliation));
test("supplier recoverables refuses unsupported historical dates including before cutover and intraday", () => expectHistoricalDatesUnavailable(api.accountingReports.supplierRecoverablesReconciliation));
test("partner capital refuses unsupported historical dates including before cutover and intraday", () => expectHistoricalDatesUnavailable(api.accountingReports.partnerCapitalReconciliation));

test("a later native draw and equal opening tamper cannot produce a historical match", () => withFrozenScheduler(async () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.UTC(new Date().getUTCFullYear(), 5, 15));
  try {
    const seed = await fixture();
    const toDate = Date.UTC(new Date().getUTCFullYear(), 0, 2);
    await seed.owner.mutation(api.partnerEquity.recordEquityMovement, {
      orgId: seed.orgId, partnerId: seed.partnerA, type: "DRAW", amountMinor: 700,
      paymentMethod: "CASH", idempotencyKey: "dated-reconciliation-draw", occurredAt: toDate + 86_400_000,
    });
    await settleScheduledOnly(seed.t, seed.orgId);
    await seed.t.run(async (ctx) => {
      await ctx.db.patch(seed.partnerA, { openingBalanceMinor: 50_700 });
    });
    const before = await ledger(seed);
    const current = await seed.owner.query(api.accountingReports.partnerCapitalReconciliation, { orgId: seed.orgId });
    expect(current.byCurrency.JOD?.discrepancyMinor).toBe(-700);
    expect(current.unexplainedOpeningDifference?.label.en).toBe(LABEL_EN);
    const historical = await seed.owner.query(api.accountingReports.partnerCapitalReconciliation, { orgId: seed.orgId, toDate });
    expect(historical).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "AS_OF_DATE_UNSUPPORTED", isReconciled: false, unexplainedOpeningDifference: null });
    expect(await ledger(seed)).toEqual(before);
  } finally {
    clock.mockRestore();
  }
}));

async function expectGenericBoundaryError(endpoint: ReconciliationEndpoint) {
  return withFrozenScheduler(async () => {
    const seed = await fixture();
    await seed.t.run(async (ctx) => {
      // Duplicate system controls force the real indexed unique() read to reject asynchronously.
      for (const systemKey of ["EMPLOYEE_ADVANCES", "RECEIVABLE_FROM_SUPPLIERS", "PARTNER_CAPITAL"]) {
        const account = await ctx.db.query("chartOfAccounts").withIndex("by_org_systemKey", q => q.eq("orgId", seed.orgId).eq("systemKey", systemKey)).unique();
        if (!account) throw new Error("Missing boundary fixture account");
        const { _id, _creationTime, ...fields } = account;
        void _id; void _creationTime;
        await ctx.db.insert("chartOfAccounts", fields);
      }
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(seed.owner.query(endpoint, { orgId: seed.orgId })).rejects.toThrow("An unexpected error occurred. Please try again later.");
      expect(log).toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
}

test("employee advances logs unexpected async failures and exposes a generic boundary error", () => expectGenericBoundaryError(api.accountingReports.employeeAdvancesReconciliation));
test("supplier recoverables logs unexpected async failures and exposes a generic boundary error", () => expectGenericBoundaryError(api.accountingReports.supplierRecoverablesReconciliation));
test("partner capital logs unexpected async failures and exposes a generic boundary error", () => expectGenericBoundaryError(api.accountingReports.partnerCapitalReconciliation));

test("pilot-scale native advance and recovery history with reversals fits within Convex read budget", () => withFrozenScheduler(async () => {
  const seed = await fixture();
  const { t, owner, orgId, employeeId, periodId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const advances = accounts.find((a) => a.systemKey === "EMPLOYEE_ADVANCES");
  const receivable = accounts.find((a) => a.systemKey === "RECEIVABLE_FROM_SUPPLIERS");
  if (!advances || !receivable) throw new Error("Missing system accounts");

  const actor = await t.run(async (ctx) => ctx.db.query("users").first());
  if (!actor) throw new Error("Missing actor");

  // Record a native supplier recovery receipt against the opening recovery
  const recovery = await t.run(async (ctx) =>
    (await ctx.db.query("supplierCostRecoveries").collect()).find((r) => r.origin === "OPENING" && r.openingRowKey === "rec-system")
  );
  if (!recovery) throw new Error("Missing opening recovery");
  await owner.mutation(api.supplierCostRecoveries.recordReceipt, {
    orgId,
    recoveryId: recovery._id,
    amountMinor: 1_000,
    method: "CASH",
    receivedDate: Date.now(),
    idempotencyKey: "pilot-scale-recovery-receipt",
  });
  await settleScheduledOnly(t, orgId);

  // Seed 1,024 pairs of (native advance + reversal) = 2,048 journals on advances
  await seedReversedAdvancePairs(t, orgId, employeeId, advances._id, actor._id, 1024, "pilot");

  // 1. Employee advances reader
  const obsAdv = makeObserver();
  const advResult = await t.run((ctx) =>
    computeEmployeeAdvancesReconciliation({ ...ctx, db: obsAdv.observed(ctx.db) }, orgId, undefined)
  );
  expect(advResult).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  expect(obsAdv.reads.ranges).toBeLessThan(4096);
  expect(obsAdv.reads.documents).toBeLessThan(32000);

  // 2. Supplier recoverables reader
  const obsRec = makeObserver();
  const recResult = await t.run((ctx) =>
    computeSupplierRecoverablesReconciliation({ ...ctx, db: obsRec.observed(ctx.db) }, orgId, undefined)
  );
  expect(recResult).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  expect(obsRec.reads.ranges).toBeLessThan(4096);
  expect(obsRec.reads.documents).toBeLessThan(32000);

  // 3. Combined close checklist
  const obsChecklist = makeObserver();
  const period = await t.run((ctx) => ctx.db.get(periodId));
  const checklistResult = await t.run((ctx) =>
    computeCloseChecklist({ ...ctx, db: obsChecklist.observed(ctx.db) }, orgId, period!)
  );
  expect(checklistResult.employeeAdvancesReconciliation).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  expect(checklistResult.supplierRecoverablesReconciliation).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  expect(obsChecklist.reads.ranges).toBeLessThan(4096);
  expect(obsChecklist.reads.documents).toBeLessThan(32000);
}), 60_000);

// SCRUM-858 R6 (Seat 2 MEDIUM): the three opening-family readers in one checklist transaction used to read the whole
// ledger once each (38,061 documents against 24,674 on main with 1,024 reversed pairs per control; the Convex limit is
// 32,000 per function, https://docs.convex.dev/production/state/limits). Every whole-ledger read starts with one read
// of the organization's accounting periods, so counting those reads counts the whole-ledger reads. Harness evidence only.
const countTableQueries = (table: string) => {
  const counter = { queries: 0 };
  const wrap = <T extends object>(db: T): T =>
    new Proxy(db, {
      get(object, key, receiver) {
        const member: unknown = Reflect.get(object, key, receiver);
        if (key !== "query" || typeof member !== "function") return member;
        return (name: string) => {
          if (name === table) counter.queries += 1;
          return Reflect.apply(member, object, [name]);
        };
      },
    });
  return { counter, wrap };
};

test("the close checklist reads the whole ledger once for the three opening-family readers",() => withFrozenScheduler(async () => {
  const seed = await fixture();
  const { t, owner, orgId, employeeId, periodId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const advances = accounts.find((a) => a.systemKey === "EMPLOYEE_ADVANCES");
  if (!advances) throw new Error("Missing system accounts");
  const actor = await t.run(async (ctx) => ctx.db.query("users").first());
  if (!actor) throw new Error("Missing actor");
  await seedReversedAdvancePairs(t, orgId, employeeId, advances._id, actor._id, 1024, "budget");
  const period = await t.run((ctx) => ctx.db.get(periodId));
  const periodReads = countTableQueries("accountingPeriods");
  const documents = makeObserver();
  const checklist = await t.run((ctx) =>
    computeCloseChecklist({ ...ctx, db: documents.observed(periodReads.wrap(ctx.db)) }, orgId, period!)
  );
  expect(checklist.employeeAdvancesReconciliation).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  // The literal is the checklist's own reads of the periods (measured with the three readers sharing one ledger read).
  // Before the fix it was this plus two: each of the other two opening readers read the whole ledger on its own.
  expect(periodReads.counter.queries).toBe(EXPECTED_PERIOD_READS);
  expect(documents.reads.documents).toBeLessThan(32_000);
  expect(documents.reads.ranges).toBeLessThan(4_096);
}), 120_000);

const EXPECTED_PERIOD_READS = 5;

// SCRUM-858 R11 (both seats, MEDIUM): sharing the whole-ledger read saved only 16 documents. With 1,024 reversed pairs
// on EACH of the advances and supplier-recoverables controls, each journal balanced against cash, the checklist read
// 38,045 documents in one function against Convex's 32,000 (https://docs.convex.dev/production/state/limits).
// `transactionLimits: true` makes convex-test enforce those ceilings, so this fixture throws without the headroom guard
// and must instead finish, with each opening reader truthfully AVAILABLE or UNAVAILABLE/OVER_LIMIT, never a platform throw.
test("two-control history inside one checklist transaction never exceeds the Convex read limits", () => withFrozenScheduler(async () => {
  const seed = await fixture(undefined, false, true);
  const { t, owner, orgId, employeeId, periodId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const advances = accounts.find((a) => a.systemKey === "EMPLOYEE_ADVANCES");
  const receivable = accounts.find((a) => a.systemKey === "RECEIVABLE_FROM_SUPPLIERS");
  const cash = accounts.find((a) => a.systemKey === "CASH_ON_HAND");
  if (!advances || !receivable || !cash) throw new Error("Missing system accounts");
  const actor = await t.run(async (ctx) => ctx.db.query("users").first());
  if (!actor) throw new Error("Missing actor");
  await seedReversedAdvancePairs(t, orgId, employeeId, advances._id, actor._id, 1024, "two-adv", ADVANCE_FAMILY, cash._id);
  await seedReversedAdvancePairs(t, orgId, employeeId, receivable._id, actor._id, 1024, "two-rec", RECOVERY_FAMILY, cash._id);
  const period = await t.run((ctx) => ctx.db.get(periodId));
  const documents = makeObserver();
  const checklist = await t.run((ctx) =>
    computeCloseChecklist({ ...ctx, db: documents.observed(ctx.db) }, orgId, period!)
  );
  for (const reader of [checklist.employeeAdvancesReconciliation, checklist.supplierRecoverablesReconciliation]) {
    if (reader.status === "UNAVAILABLE") expect(reader.unavailableReason).toBe("OVER_LIMIT");
    else expect(reader.isReconciled).toBe(true);
  }
  expect(documents.reads.documents).toBeLessThan(32_000);
  expect(documents.reads.ranges).toBeLessThan(4_096);
}), 300_000);
