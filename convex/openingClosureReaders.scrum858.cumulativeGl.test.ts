// @vitest-environment node
// SCRUM-858 slice 1, cumulative GL after provenance: OVER_LIMIT instead of a partial balance or a platform error.
// One of four files split from openingClosureReaders.scrum858.test.ts for CI time (SCRUM-1149).
//
// Owner ruling 2026-10-28 (binding): a difference is REPORTED under the fixed label and NEVER
// "resolved" by posting a journal, plug, clearing line or equity entry. Every tamper test therefore
// asserts that the ledger is byte-for-byte unchanged after the reader ran.
import { expect, test } from "vitest";
import { withFrozenScheduler } from "../test-utils/outboxWork";
import {
  fixture,
  ADVANCE_FAMILY,
  seedReversedAdvancePairs,
  cumulativeLimitSeed,
} from "../test-utils/openingClosureReadersFixture";
import { api } from "./_generated/api";
import { computeEmployeeAdvancesReconciliation } from "./accountingReports";

// SCRUM-858 round 13 (Seat 2 MEDIUM): admission by an assumed 2 KiB per document is an estimate, not a bound. 300 reversed
// pairs (600 control journals, so the batch strategy) whose events each keep a 40,000-byte payload read about 24 MiB of
// events, and the reader threw Convex's 16 MiB read error (https://docs.convex.dev/production/state/limits) instead of
// answering. The reader must measure the real bytes as it reads and refuse with OVER_LIMIT before the limit is reached.
test("events with large payloads make the provenance reader answer OVER_LIMIT, never a platform read-limit error", () => withFrozenScheduler(async () => {
  const seed = await fixture(undefined, false, true);
  const { t, owner, orgId, employeeId } = seed;
  const accounts = await owner.query(api.chartOfAccounts.list, { orgId, activeOnly: true });
  const advances = accounts.find((a) => a.systemKey === "EMPLOYEE_ADVANCES");
  const cash = accounts.find((a) => a.systemKey === "CASH_ON_HAND");
  if (!advances || !cash) throw new Error("Missing system accounts");
  const actor = await t.run(async (ctx) => ctx.db.query("users").first());
  if (!actor) throw new Error("Missing actor");
  await seedReversedAdvancePairs(t, orgId, employeeId, advances._id, actor._id, 300, "fat", ADVANCE_FAMILY, cash._id, 40_000);
  const result = await t.run((ctx) => computeEmployeeAdvancesReconciliation(ctx, orgId, undefined));
  expect(result).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OVER_LIMIT" });
}), 300_000);

function expectCumulativeGlOverLimit(descriptionBytes: number, unrelatedJournals: number) {
  return withFrozenScheduler(async () => {
    const { owner, orgId } = await cumulativeLimitSeed(descriptionBytes, unrelatedJournals);
    const result = await owner.query(api.accountingReports.supplierRecoverablesReconciliation, { orgId });
    expect(result).toMatchObject({ status: "UNAVAILABLE", unavailableReason: "OVER_LIMIT", isReconciled: false,
      currencies: [], byCurrency: {}, unexplainedOpeningDifference: null });
  });
}

test("cumulative GL after provenance returns OVER_LIMIT without a partial balance ('bytes')", () => expectCumulativeGlOverLimit(160_000, 0), 300_000);
test("cumulative GL after provenance returns OVER_LIMIT without a partial balance ('ranges')", () => expectCumulativeGlOverLimit(0, 4_000), 300_000);

test("cumulative GL small-description control preserves complete balances and snapshot close", () => withFrozenScheduler(async () => {
  const { owner, orgId, periodId } = await cumulativeLimitSeed(64, 0);
  const result = await owner.query(api.accountingReports.supplierRecoverablesReconciliation, { orgId });
  expect(result).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  expect(result.byCurrency.JOD).toMatchObject({ glBalanceMinor: 70_000, subledgerBalanceMinor: 70_000, discrepancyMinor: 0 });
  const checklist = await owner.query(api.accountingPeriods.closeChecklist, { orgId, periodId });
  expect(checklist.supplierRecoverablesReconciliation).toMatchObject({ status: "AVAILABLE", isReconciled: true });
  expect(checklist.supplierRecoverablesReconciliation.byCurrency.JOD).toMatchObject({ glBalanceMinor: 70_000, subledgerBalanceMinor: 70_000 });
}), 300_000);
