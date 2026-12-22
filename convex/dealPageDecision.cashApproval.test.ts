// NON-PILOT-CERTIFYING: turns the balance switch off through test-utils/pilotSwitchMock.ts to exercise the post-pilot path; every other switch keeps its shipped value.
/**
 * SCRUM-1206: with balance approvals available, an unpaid cash balance with a request on file waits on the approver.
 * Evidence boundary: convex-test only.
 */
import { expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { refusalDataOf } from "../test-utils/financedDealFixture";
import { api } from "./_generated/api";
import { endOfPromisedDayMs } from "./utils/cashBalanceApproval";
import { getOrgTimeZone } from "./utils/orgBusinessDay";

const pilot = vi.hoisted(() => ({ balanceDisabled: false }));
vi.mock("./utils/saleDebtContainment", async (importOriginal) =>
  (await import("../test-utils/pilotSwitchMock")).saleDebtSwitchModule(await importOriginal(), pilot));
vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.*s");
const DAY = 86_400_000;

test("an unpaid balance waits on the customer until approval is requested, then on the approver", async () => {
  const s = await seedCashApplicationDeal("s1206approval", MODULES);
  const decide = async () =>
    (await s.salesperson.as.query(api.dealPage.decision, {
      orgId: s.orgId, applicationId: s.applicationId, asOfDay: "2026-12-22",
    }))!.now;
  expect(await decide()).toEqual({ kind: "WAIT", action: "HAND_OVER", waitingOn: "CUSTOMER", since: null });
  await s.t.run((ctx) => ctx.db.patch(s.applicationId, { expectedPaymentDate: Date.now() + 14 * 86_400_000 }));
  await s.salesperson.as.mutation(api.cashSaleBalanceApprovals.requestBalanceApproval, {
    orgId: s.orgId, applicationId: s.applicationId, reason: "Pays on delivery", idempotencyKey: "s1206-approval",
  });
  const request = await s.t.run((ctx) => ctx.db.query("cashSaleBalanceApprovals").first());
  expect(await decide()).toEqual(
    { kind: "WAIT", action: "HAND_OVER", waitingOn: "APPROVER", since: request!.requestedAt });
}, 30_000); // The first call imports the whole backend, which can pass the 5 second default on a slow machine.

async function approvedBalance(tag: string) {
  const s = await seedCashApplicationDeal(tag, MODULES);
  const ids = { orgId: s.orgId, applicationId: s.applicationId };
  const promised = Date.now() + 14 * DAY;
  await s.t.run((ctx) => ctx.db.patch(s.applicationId, { expectedPaymentDate: promised }));
  const approvalId = await s.salesperson.as.mutation(api.cashSaleBalanceApprovals.requestBalanceApproval, {
    ...ids, reason: "Pays on delivery", idempotencyKey: `${tag}-request`,
  });
  await s.approver.as.mutation(api.cashSaleBalanceApprovals.decideBalanceApproval, {
    orgId: s.orgId, approvalId, status: "APPROVED", idempotencyKey: `${tag}-decide`,
  });
  const decide = async () =>
    (await s.salesperson.as.query(api.dealPage.decision, { ...ids, asOfDay: "2026-12-22" }))!;
  const handOver = () =>
    s.salesperson.as.mutation(api.applications.registerVehicleHandover, { ...ids, economicsStamp: "v2|0" });
  const promisedDayEnds = endOfPromisedDayMs(promised, await s.t.run((ctx) => getOrgTimeZone(ctx, s.orgId)));
  return { decide, handOver, promisedDayEnds };
}

test("an approved balance is offered and the command accepts it", async () => {
  const d = await approvedBalance("s1206approved");
  expect(await d.decide()).toMatchObject({ now: { kind: "DO", action: "HAND_OVER" }, blockers: [] });
  await expect(d.handOver()).resolves.not.toThrow();
}, 30_000);

test("after the promised day ends the approval covers nothing, for the page and the command alike", async () => {
  const d = await approvedBalance("s1206expired");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(d.promisedDayEnds + 1);
    expect(await d.decide()).toMatchObject({
      now: { kind: "WAIT", waitingOn: "CUSTOMER" }, blockers: ["CASH_HANDOVER_BALANCE_UNAPPROVED"],
    });
    expect(await refusalDataOf(d.handOver())).toMatchObject({ code: "CASH_HANDOVER_BALANCE_UNAPPROVED" });
  } finally {
    vi.useRealTimers();
  }
}, 30_000);
