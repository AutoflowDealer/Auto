/**
 * SCRUM-1198 (ADR 2026-12-22) - a set-off request is never pending on a deal that is cancelled or being unwound.
 *
 * Evidence boundary: convex-test only - repository behaviour, not the Convex runtime (no OCC) and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { FINANCE_SET_OFF_MESSAGES } from "./utils/financeSetOffMessages";
import { financeSetOffMessages } from "../lib/i18n/domains/sales/financeSetOff";
import { dbSnapshot } from "../test-utils/dbSnapshot";
import { insertReceiptBank, refusalDataOf } from "../test-utils/financedDealFixture";
import {
  FORWARD, G, approveSetOff, cancelSetOffRequest, dueSetOffDeal, receiveFromFinanceCompany, requestSetOff,
} from "../test-utils/financeSetOffFixture";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
const PENDING = "DEAL_EXIT_SET_OFF_PENDING";

type Deal = Awaited<ReturnType<typeof dueSetOffDeal>>;
type Viewer = Deal["s"]["owner"]["as"];

const refusalCode = async (promise: Promise<unknown>) => (await refusalDataOf(promise))?.code ?? null;

const WRITES = [
  "financeApplications", "sales", "vehicles", "commitmentRoots", "deposits", "receivableDocuments", "dealUnwinds",
  "financeCompanyForwards", "financeCompanyForwardSetOffRequests", "canonicalPayments", "paymentAllocations",
  "accountingEvents", "journalEntries", "journalLines", "pendingAccountingEvents", "financialAuditLog", "auditLogs",
  "commandExecutions", "notifications",
] as const;

const cancelDeal = (d: Deal, as: Viewer = d.s.owner.as) =>
  as.mutation(api.applications.cancelApplication, {
    orgId: d.s.orgId, applicationId: d.applicationId, reason: "Customer withdrew.", idempotencyKey: crypto.randomUUID(),
  });
const startUnwind = (d: Deal) =>
  d.s.owner.as.mutation(api.dealUnwind.startDealUnwind, {
    orgId: d.s.orgId, applicationId: d.applicationId, reason: "Customer returned the car", idempotencyKey: crypto.randomUUID(),
  });
const unwindStatus = (d: Deal) =>
  d.s.owner.as.query(api.dealUnwind.unwindStatus, { orgId: d.s.orgId, applicationId: d.applicationId });
const finishUnwind = (d: Deal, unwindId: Awaited<ReturnType<typeof startUnwind>>) =>
  d.s.owner.as.mutation(api.dealUnwind.finishDealUnwind, {
    orgId: d.s.orgId, unwindId, method: "BANK_TRANSFER", refundedAt: Date.now(), bankReference: "REF-1198",
    creditNoteReference: "CN-1198", vehicleReturnedAt: Date.now(), vehicleReturnNote: "Returned", customerPaymentDisposition: "RETAIN_CREDIT",
    idempotencyKey: crypto.randomUUID(),
  });
const cockpit = (d: Deal, as: Viewer = d.s.owner.as) =>
  as.query(api.applications.dealCockpit, { orgId: d.s.orgId, applicationId: d.applicationId });
const requestRow = (d: Deal, id: Awaited<ReturnType<typeof requestSetOff>>) => d.s.t.run((ctx) => ctx.db.get(id));

/** A member of the deal's org holding exactly `permissions`. */
async function memberWith(d: Deal, tag: string, permissions: string[]): Promise<Viewer> {
  const clerkId = `x1198_${tag}`;
  await d.s.t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { clerkId, email: `${clerkId}@example.com`, name: tag });
    const roleId = await ctx.db.insert("roles", { orgId: d.s.orgId, name: `X_${tag}`, permissions });
    await ctx.db.insert("memberships", { orgId: d.s.orgId, userId, roleId });
  });
  return d.s.t.withIdentity({ subject: clerkId, clerkId });
}

/** Request, then the cash payment is recorded anyway and the company pays G: a paid deal with the request still waiting. */
async function paidDealWithPendingRequest(tag: string) {
  const d = await dueSetOffDeal(tag, MODULES);
  const requestId = await requestSetOff(d.s, d.applicationId);
  await d.s.owner.as.mutation(api.financeCompanyForward.recordFinanceCompanyForward, {
    orgId: d.s.orgId, applicationId: d.applicationId, method: "BANK_TRANSFER", bankAccountId: await insertReceiptBank(d.s),
    paidAt: Date.now(), expectedAmountMinor: FORWARD, idempotencyKey: crypto.randomUUID(),
  });
  await receiveFromFinanceCompany(d.s, d.applicationId, G);
  return { ...d, requestId };
}

describe("SCRUM-1198: the refusal the deal page shows", () => {
  test("the dictionary carries the server's sentence and an Arabic one under the code", () => {
    const key = `ServerError_${PENDING}` as const;
    expect(financeSetOffMessages.en[key]).toBe(FINANCE_SET_OFF_MESSAGES.DEAL_EXIT_SET_OFF_PENDING);
    expect(financeSetOffMessages.ar[key]).toMatch(/[\u0600-\u06FF]/);
  });
});

describe("SCRUM-1198: cancelling a closed deal", () => {
  test("is refused while a set-off request is pending, writes nothing, and works once the request is withdrawn", async () => {
    const d = await dueSetOffDeal("c1", MODULES);
    const requestId = await requestSetOff(d.s, d.applicationId);
    const before = await dbSnapshot(d.s.t, WRITES);
    expect(await refusalCode(cancelDeal(d))).toBe(PENDING);
    expect(await dbSnapshot(d.s.t, WRITES)).toEqual(before);

    await cancelSetOffRequest(d.s, requestId);
    await cancelDeal(d);
    expect((await d.s.t.run((ctx) => ctx.db.get(d.applicationId)))?.status).toBe("CANCELLED");
  });

  test("a caller without the cancel authority gets the permission refusal, not the pending-request one", async () => {
    const d = await dueSetOffDeal("c2", MODULES);
    await requestSetOff(d.s, d.applicationId);
    expect(await refusalCode(cancelDeal(d, d.s.second.as))).toBe("FORBIDDEN");
    const noMoney = await memberWith(d, "nomoney", ["view:sales", "cancel:closed_deal"]);
    await expect(cancelDeal(d, noMoney)).rejects.toThrow("A manager cancels a finalized deal.");
  });

  test("the cockpit does not offer the cancel while the request is pending, including to a viewer who cannot see the request", async () => {
    const d = await dueSetOffDeal("c3", MODULES);
    const blind = await memberWith(d, "blind", ["view:sales", "view:finance_applications", "cancel:closed_deal", "confirm:finance_disbursement"]);
    expect((await cockpit(d, blind))?.forward.mayCancelFinalized).toBe(true);
    const requestId = await requestSetOff(d.s, d.applicationId);
    expect((await cockpit(d))?.forward.mayCancelFinalized).toBe(false);
    expect((await cockpit(d, blind))?.forward.mayCancelFinalized).toBe(false);
    expect((await cockpit(d, blind))?.pendingForwardSetOff).toBeNull();
    await cancelSetOffRequest(d.s, requestId);
    expect((await cockpit(d, blind))?.forward.mayCancelFinalized).toBe(true);
  });
});

describe("SCRUM-1198: a request already stranded on a cancelled deal", () => {
  test("cannot be approved, and can still be withdrawn", async () => {
    const d = await dueSetOffDeal("s1", MODULES);
    // The stranded row the old cancel left behind: withdrawn, cancelled, then put back to PENDING.
    const requestId = await requestSetOff(d.s, d.applicationId);
    await cancelSetOffRequest(d.s, requestId);
    await cancelDeal(d);
    await d.s.t.run((ctx) => ctx.db.patch(requestId, { status: "PENDING", decidedBy: undefined, decidedAt: undefined }));

    const before = await dbSnapshot(d.s.t, WRITES);
    expect(await refusalCode(approveSetOff(d.s, requestId))).toBe("FORWARD_SET_OFF_NOT_CLOSED");
    expect(await dbSnapshot(d.s.t, WRITES)).toEqual(before);
    await cancelSetOffRequest(d.s, requestId);
    expect((await requestRow(d, requestId))?.status).toBe("CANCELLED");
  });
});

describe("SCRUM-1198: unwinding a paid deal", () => {
  test("cannot start while a set-off request is pending, writes nothing, and starts once it is withdrawn", async () => {
    const d = await paidDealWithPendingRequest("u1");
    const status = await unwindStatus(d);
    expect(status?.eligibility.canStart).toBe(false);
    expect(status?.refusals.start?.code).toBe(PENDING);
    const before = await dbSnapshot(d.s.t, WRITES);
    expect(await refusalCode(startUnwind(d))).toBe(PENDING);
    expect(await dbSnapshot(d.s.t, WRITES)).toEqual(before);

    await cancelSetOffRequest(d.s, d.requestId);
    await startUnwind(d);
    expect((await unwindStatus(d))?.status).toBe("ACTIVE");
  });

  test("an unwind already active with a stranded request cannot finish; approval is refused and withdrawal stays open", async () => {
    const d = await paidDealWithPendingRequest("u2");
    await cancelSetOffRequest(d.s, d.requestId);
    const unwindId = await startUnwind(d);
    await d.s.t.run((ctx) => ctx.db.patch(d.requestId, { status: "PENDING", decidedBy: undefined, decidedAt: undefined }));

    expect((await unwindStatus(d))?.refusals.finish?.code).toBe(PENDING);
    const before = await dbSnapshot(d.s.t, WRITES);
    expect(await refusalCode(finishUnwind(d, unwindId))).toBe(PENDING);
    expect(await refusalCode(approveSetOff(d.s, d.requestId))).toBe("DEAL_UNWIND_ACTIVE");
    expect(await dbSnapshot(d.s.t, WRITES)).toEqual(before);

    await cancelSetOffRequest(d.s, d.requestId);
    expect((await requestRow(d, d.requestId))?.status).toBe("CANCELLED");
    expect((await unwindStatus(d))?.refusals.finish?.code).not.toBe(PENDING);
  });
});
