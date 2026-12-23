/**
 * SCRUM-1206: the deals the close suites judge. `modules` is the calling suite's own `import.meta.glob("./**\/*.ts")`,
 * and the suite mocks the rate limiter.
 */
import { api } from "../convex/_generated/api";
import { seedCashApplicationDeal } from "./cashApplicationDealFixture";
import { registerRateLimiter } from "./convexTest";
import type { Deal } from "./dealPageDecisionFixture";
import { payForwardAsOwner, readyDeal, seedFinancedDealership } from "./financedDealFixture";

type Modules = Record<string, () => Promise<unknown>>;

const PERMS = ["view:sales", "create:sales", "view:finance_applications", "view:vehicles"];
/** May close; reads no finance figure and no vehicle cost. */
export const CLOSER = ["view:sales", "view:finance_applications", "confirm:finance_disbursement"];
export const DAY = 86_400_000;

/** A financed deal that closes unless the forward is left unpaid. */
export async function financedCloseDeal(modules: Modules, tag: string, forward: "PAID" | "UNPAID" = "PAID") {
  const s = await seedFinancedDealership(tag.replaceAll(" ", "_"), {
    modules, ownerPerms: PERMS, label: "S1206p", vinPrefix: "VIN1206P",
    actors: { closer: CLOSER, accountant: [...CLOSER, "view:finance"], viewer: ["view:sales"] },
  });
  registerRateLimiter(s.t);
  const { applicationId, quoteId } = await readyDeal(s);
  if (forward === "PAID") await payForwardAsOwner(s, applicationId);
  return {
    t: s.t as unknown as Deal["t"], orgId: s.orgId, applicationId, quoteId, vehicleId: s.vehicleId,
    companyId: s.companyId,
    owner: s.owner.as as unknown as Deal["owner"],
    closer: s.actors.closer.as as unknown as Deal["owner"],
    accountant: s.actors.accountant.as as unknown as Deal["owner"],
    viewer: s.actors.viewer.as as unknown as Deal["owner"],
  };
}
export type FinancedCloseDeal = Awaited<ReturnType<typeof financedCloseDeal>>;

/**
 * A cash deal ready to close whose invoice the opening deposits can pay, so its held quote deposit can also be refunded
 * or forfeited. The handover is in an earlier open period; today's period is as given.
 */
export async function cashCloseDeal(modules: Modules, tag: string, today: "OPEN" | "CLOSED" = "OPEN", mode?: "UNRECORDED") {
  const s = await seedCashApplicationDeal(tag, modules);
  const handoverAt = Date.now() - 30 * DAY;
  const ids = { orgId: s.orgId, applicationId: s.applicationId };
  await s.t.run(async (ctx) => {
    for (const amount of [15_000, 5_000]) {
      await ctx.db.insert("deposits", {
        orgId: s.orgId, customerId: s.customerId, amount, amountMinor: amount * 1000, currency: "JOD", status: "HELD",
        holdActive: false, usesVehicleHoldRows: false, origin: "OPENING", openingDepositKind: "RESERVATION",
        createdBy: s.owner.userId, createdAt: Date.now(),
      });
    }
    await ctx.db.patch(s.depositId!, { createdBy: s.salesperson.userId });
    await ctx.db.patch(s.applicationId, {
      expectedPaymentDate: Date.now() + DAY, expectedPaymentMethod: "CASH", vehicleHandoverAt: Date.now(),
    });
    // An old deal. Before the costs are confirmed, because a later change of the mode withdraws the confirmation.
    if (mode === "UNRECORDED") {
      await ctx.db.patch(s.applicationId, { quoteModeAtSubmission: undefined });
      await ctx.db.patch(s.quoteId, { mode: undefined });
    }
  });
  const expectedVersion = await s.salesperson.as.mutation(api.cashDealCloseout.declareNoCosts, ids);
  await s.approver.as.mutation(api.cashDealCloseout.confirmNoCosts, { ...ids, expectedVersion });
  await s.t.run(async (ctx) => {
    await ctx.db.patch(s.applicationId, { vehicleHandoverAt: handoverAt });
    const later = (await ctx.db.query("accountingPeriods").first())!;
    await ctx.db.patch(later._id, { startDate: handoverAt + DAY, periodNumber: 2, status: today });
    await ctx.db.insert("accountingPeriods", {
      orgId: s.orgId, startDate: handoverAt - 10 * DAY, endDate: handoverAt + DAY - 1, fiscalYear: later.fiscalYear,
      periodNumber: 1, status: "OPEN", createdAt: Date.now(),
    });
  });
  return { t: s.t, ...ids, owner: s.owner.as, quoteId: s.quoteId, depositId: s.depositId!, handoverAt };
}
