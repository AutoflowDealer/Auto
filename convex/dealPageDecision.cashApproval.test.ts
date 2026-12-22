// NON-PILOT-CERTIFYING: turns the balance switch off through test-utils/pilotSwitchMock.ts to exercise the post-pilot path; every other switch keeps its shipped value.
/**
 * SCRUM-1206: with balance approvals available, an unpaid cash balance with a request on file waits on the approver.
 * Evidence boundary: convex-test only.
 */
import { expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { api } from "./_generated/api";

const pilot = vi.hoisted(() => ({ balanceDisabled: false }));
vi.mock("./utils/saleDebtContainment", async (importOriginal) =>
  (await import("../test-utils/pilotSwitchMock")).saleDebtSwitchModule(await importOriginal(), pilot));
vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.*s");

test("an unpaid balance waits on the customer until approval is requested, then on the approver", async () => {
  const s = await seedCashApplicationDeal("s1206approval", MODULES);
  const decide = async () =>
    (await s.salesperson.as.query(api.dealPage.decision, {
      orgId: s.orgId, applicationId: s.applicationId, asOfDay: "2026-12-22",
    }))!.now.waitingOn;
  expect(await decide()).toBe("CUSTOMER");
  await s.t.run((ctx) => ctx.db.patch(s.applicationId, { expectedPaymentDate: Date.now() + 14 * 86_400_000 }));
  await s.salesperson.as.mutation(api.cashSaleBalanceApprovals.requestBalanceApproval, {
    orgId: s.orgId, applicationId: s.applicationId, reason: "Pays on delivery", idempotencyKey: "s1206-approval",
  });
  expect(await decide()).toBe("APPROVER");
}, 30_000); // The first call imports the whole backend, which can pass the 5 second default on a slow machine.
