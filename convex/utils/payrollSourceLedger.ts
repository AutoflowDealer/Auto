import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { Id } from "../_generated/dataModel";
import { MutationCtx } from "../_generated/server";
import { commissionPrereqUnpostedReason, recognizedCommissionForSale } from "./commissionSourceLedger";
import { openingAdvanceBasis } from "./openingAdvanceBasis";

/**
 * Outbox posting guard for payroll/advance settlement events, mirroring
 * prepaidPostingBlockedReason. It stops a queued settlement from crediting an
 * asset/payable whose debit is still queued — the negative-balance window that
 * opens when the two events belong to different accounting periods and drain
 * out of order (e.g. the current period is opened before the closed one that
 * holds the prerequisite).
 *
 * - PAYROLL_PAID must not clear Salaries/Commission Payable before those
 *   accruals post.
 * - EMPLOYEE_ADVANCE_RECOVERED must not credit Employee Advances before the
 *   issuance that debited it posts.
 *
 * Held (not failed) entries stay PENDING and retry once the prerequisite posts.
 */
const PAYROLL_SETTLEMENT_EVENT_TYPES = new Set(["PAYROLL_PAID", "EMPLOYEE_ADVANCE_RECOVERED"]);

/**
 * Whether a domain event with this idempotency key is actually on the books.
 *
 * Requires POSTED rather than merely "not REVERSED": `accountingEvents.status`
 * also admits PENDING and FAILED, and treating those as posted would let a
 * settlement clear a payable whose accrual has not landed — the exact condition
 * this module exists to prevent.
 */
async function prereqPosted(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  idempotencyKey: string
): Promise<boolean> {
  const event = await ctx.db
    .query("accountingEvents")
    .withIndex("by_org_idempotency", (q) => q.eq("orgId", orgId).eq("idempotencyKey", idempotencyKey))
    .filter((q) => q.eq(q.field("status"), "POSTED"))
    .first();
  return event !== null;
}

/** EMPLOYEE_ADVANCE_RECOVERED: its advance issuance must be posted first. */
async function advanceRecoveryBlockedReason(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  payload: Record<string, unknown>
): Promise<string | null> {
  const advanceId = typeof payload.advanceId === "string" ? payload.advanceId : null;
  if (!advanceId) {
    return "it carries no advance reference, so the Employee Advances balance it credits cannot be traced to an issuance";
  }
  const normalized = ctx.db.normalizeId("employeeAdvances", advanceId);
  if (!normalized) return "the advance reference cannot be verified in this organization";
  const basis = await openingAdvanceBasis(ctx, orgId, normalized);
  if (basis.kind === "INVALID") return basis.reason;
  if (basis.kind === "OPENING") return null;
  if (!(await prereqPosted(ctx, orgId, `employee_advance_paid_${advanceId}`))) {
    return "the advance issuance behind it has not posted to the ledger yet, so this would credit an Employee Advances balance that was never debited";
  }
  return null;
}

/** PAYROLL_PAID: salary + commission accruals AND recovered advance issuances must be posted first. */
async function payrollPaidBlockedReason(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  payload: Record<string, unknown>
): Promise<string | null> {
  const rawItemId = typeof payload.itemId === "string" ? payload.itemId : null;
  if (!rawItemId) {
    return "it carries no payslip reference, so the payables it clears cannot be traced to their accruals";
  }
  // Resolve the payslip FIRST, and fail closed if it cannot be — exactly as
  // advanceRecoveryBlockedReason does above. If the reference does not
  // normalize, or the row is missing or belongs to another org, none of the
  // prerequisite accruals below can be checked at all, and skipping a check is
  // an ALLOW: the credits post against payables nothing ever accrued.
  const itemId = ctx.db.normalizeId("payrollItems", rawItemId);
  const loaded = itemId ? await ctx.db.get(itemId) : null;
  const item = loaded && loaded.orgId === orgId ? loaded : null;

  const salaryMinor = typeof payload.salaryMinor === "number" ? payload.salaryMinor : 0;
  if (salaryMinor > 0) {
    if (!item) {
      return "its payslip could not be resolved in this organization, so the Salaries Payable it clears cannot be traced to an accrual";
    }
    if (!(await prereqPosted(ctx, orgId, `payroll_accrued_${item._id}`))) {
      return "the salary accrual behind it has not posted to the ledger yet, so this would clear a Salaries Payable that was never accrued";
    }
  }

  const commissionMinor = typeof payload.commissionMinor === "number" ? payload.commissionMinor : 0;
  let recognizedTotal = 0;
  if (commissionMinor > 0) {
    if (!item) {
      return "its payslip could not be resolved in this organization, so the commission accruals behind the Commission Payable it clears cannot be verified";
    }
    const runCurrency = item.currency;
    for (const saleId of item.commissionSaleIds) {
      // The accrual alone is not the whole prerequisite: payment debits the
      // CORRECTED amount (settleItemCommissions re-derives it from the live
      // sale), so a correction still sitting in the outbox means the GL carries
      // only the original and the difference comes straight out of the payable.
      // Shared with the direct-payment path so the two cannot drift.
      const sale = await ctx.db.get(saleId);
      if (!sale || sale.orgId !== orgId) {
        return "a sale behind its commission payment could not be resolved in this organization, so the Commission Payable it clears cannot be verified";
      }
      const unposted = await commissionPrereqUnpostedReason(
        ctx,
        orgId,
        saleId,
        sale.commissionAdjustmentSeq ?? 0
      );
      if (unposted) return unposted;
      const perCurrency = await recognizedCommissionForSale(
        ctx,
        orgId,
        saleId,
        sale.commissionAdjustmentSeq ?? 0
      );
      // The run's own currency, not a sum across currencies: minor units only
      // mean anything alongside their scale, so folding a scale-3 JOD figure in
      // with a scale-2 USD one compares numbers that are not the same unit.
      if (perCurrency === null) {
        // Same two causes as the commission ledger's own message: an unusable
        // correction count, or a posted entry with an unreadable amount.
        return "a sale on it has a recognized total that cannot be reconstructed — either an unusable correction count, or a posted entry with an unreadable amount — so the Commission Payable it clears cannot be verified";
      }
      const inRunCurrency = perCurrency.get(runCurrency);
      if (perCurrency.size > 0 && inRunCurrency === undefined) {
        return "a commission on it was recognized in a different currency than the run pays, so accounting must reconcile it before this can settle";
      }
      recognizedTotal += inRunCurrency ?? 0;
    }
    // Extra deal commission lines: each accrual must be posted, and what it
    // recognized joins the total the payment is compared with.
    for (const lineId of item.commissionLineIds ?? []) {
      const event = await ctx.db
        .query("accountingEvents")
        .withIndex("by_org_idempotency", (q) =>
          q.eq("orgId", orgId).eq("idempotencyKey", `commission_line_accrued_${lineId}`)
        )
        .filter((q) => q.eq(q.field("status"), "POSTED"))
        .first();
      if (!event) {
        return "a commission line behind it has not posted to the ledger yet, so this would clear a Commission Payable that was never accrued";
      }
      const amount = event.payload?.amountMinor;
      if (typeof amount !== "number" || !Number.isFinite(amount)) {
        return "a commission line behind it has an unreadable recognized amount, so the Commission Payable it clears cannot be verified";
      }
      if (event.currency !== runCurrency) {
        return "a commission line on it was recognized in a different currency than the run pays, so accounting must reconcile it before this can settle";
      }
      recognizedTotal += amount;
    }
    // The mutation-side check is skipped whenever the payment would queue, so a
    // run frozen at a divergent commission total replays unchecked and clears
    // more Commission Payable than was ever recognized. Compared against the
    // payload as queued, which is what will actually post.
    if (commissionMinor !== recognizedTotal) {
      return "the commission it clears does not match what the ledger recognized for those sales, so it would leave Commission Payable wrong";
    }
  }
  // Advance recovery: the payment credits Employee Advances for every advance
  // this payslip recovered, so each of those issuances must be posted first —
  // otherwise the asset is credited below a debit that hasn't landed. The
  // recovery allocation rows record exactly which advances.
  const advanceRecoveredMinor =
    typeof payload.advanceRecoveredMinor === "number" ? payload.advanceRecoveredMinor : 0;
  if (advanceRecoveredMinor > 0 || item?.advanceAllocations !== undefined) {
    if (!item) {
      return "its payslip could not be resolved in this organization, so the advance issuances behind the Employee Advances it credits cannot be verified";
    }
    const recoveries = await ctx.db
      .query("employeeAdvanceRecoveries")
      .withIndex("by_payroll_item", (q) => q.eq("payrollItemId", item._id))
      .collect();
    if (item.advanceAllocations !== undefined) {
      const rows = item.advanceAllocations;
      if (rows.length !== recoveries.length || new Set(rows.map(row => row.advanceId)).size !== rows.length ||
          rows.reduce((sum, row) => sum + row.amountMinor, 0) !== advanceRecoveredMinor ||
          item.advanceDeductionMinor !== advanceRecoveredMinor ||
          rows.some(row => !recoveries.some(r => r.source === "PAYROLL" && r.orgId === orgId &&
            r.advanceId === row.advanceId && r.userId === item.userId && r.currency === item.currency &&
            r.amountMinor === row.amountMinor && r.plannedDate === row.date && r.recoveredAt >= row.date))) {
        return "the payroll recovery rows disagree with the approved advance deductions";
      }
    }
    for (const rec of recoveries) {
      // A cross-org recovery row means the payslip and its allocations disagree
      // about tenancy. Skipping it would be an ALLOW on unverifiable evidence —
      // every other branch in this file blocks in that situation.
      if (rec.orgId !== orgId) {
        return "one of its advance-recovery rows belongs to another organization, so the Employee Advances it credits cannot be verified";
      }
      const basis = await openingAdvanceBasis(ctx, orgId, rec.advanceId);
      if (basis.kind === "INVALID") return basis.reason;
      if (basis.kind === "OPENING") continue;
      if (!(await prereqPosted(ctx, orgId, `employee_advance_paid_${rec.advanceId}`))) {
        return "an advance issuance behind it has not posted to the ledger yet, so this would credit an Employee Advances balance that was never debited";
      }
    }
  }
  return null;
}

/** Flat dispatcher: routes each settlement event type to its prerequisite check. */
export async function payrollPostingBlockedReason(
  ctx: MutationCtx,
  entry: {
    orgId: Id<"organizations">;
    eventType?: string;
    payload?: unknown;
  }
): Promise<string | null> {
  if (!entry.eventType || !PAYROLL_SETTLEMENT_EVENT_TYPES.has(entry.eventType)) return null;
  const payload = (entry.payload ?? {}) as Record<string, unknown>;
  if (entry.eventType === "EMPLOYEE_ADVANCE_RECOVERED") {
    return advanceRecoveryBlockedReason(ctx, entry.orgId, payload);
  }
  return payrollPaidBlockedReason(ctx, entry.orgId, payload);
}

// Each receipt may also need its own journal or outbox lookup. Probe one
// extra indexed row so a partial history can never authorize a write.
const MAX_SOURCE_RECEIPTS = 500;

/** A journal reversal cannot restore the consumed plan or reopen a paid run. */
export async function assertNoPlannedAdvanceReversal(ctx: MutationCtx, event: Pick<Doc<"accountingEvents">, "orgId" | "sourceType" | "sourceId"> & {eventType?:string}) {
  const refuse = () => { throw new ConvexError("This entry belongs to an advance plan. A journal reversal cannot undo the repayment."); };
  if (event.sourceType === "payrollItems" && ["PAYROLL_PAID", "PAYROLL_ACCRUED"].includes(event.eventType ?? "")) {
    const raw = event.sourceId.replace(/^(paid|accrued)_/, "");
    const id = ctx.db.normalizeId("payrollItems", raw);
    const item = id && await ctx.db.get(id);
    if (!item || item.orgId !== event.orgId) return;
    if (item.advanceAllocations?.length) refuse();
    if (item.advanceDeductionMinor > 0) {
      const history = await ctx.db.query("employeeAdvanceRecoveries")
        .withIndex("by_payroll_item",q=>q.eq("payrollItemId",item._id)).take(MAX_SOURCE_RECEIPTS + 1);
      if (history.length > MAX_SOURCE_RECEIPTS) refuse();
      for (const row of history) {
        const source = await ctx.db.get(row.advanceId);
        if (!source || row.orgId !== event.orgId || source.orgId !== event.orgId || source.planRevision) refuse();
      }
    }
  }
  if (event.sourceType !== "employeeAdvances") return;
  let id = ctx.db.normalizeId("employeeAdvances", event.sourceId);
  if (event.eventType === "EMPLOYEE_ADVANCE_RECOVERED") {
    const ref = ctx.db.normalizeId("employeeAdvanceRecoveries", event.sourceId.replace(/^recovery_/, ""));
    const recovery = ref && await ctx.db.get(ref);
    if (recovery && recovery.orgId === event.orgId) id = recovery.advanceId;
  }
  if (!id) return;
  const advance = await ctx.db.get(id);
  if (!advance || advance.orgId !== event.orgId || !advance.planRevision) return;
  const consumed = await ctx.db.query("employeeAdvanceRecoveries").withIndex("by_advance", q => q.eq("advanceId", id))
    .filter(q => q.and(q.eq(q.field("orgId"), event.orgId), q.neq(q.field("plannedDate"), undefined))).first();
  if (advance.repaymentPlan?.length || consumed) refuse();
}

/** Queued settlement may depend on a real pending debit, never a reversed or lost one. */
export async function requireAdvanceSource(
  ctx: MutationCtx, orgId: Id<"organizations">, advanceId: Id<"employeeAdvances">, allowPending: boolean,
) {
  const key = `employee_advance_paid_${advanceId}`;
  const event = await ctx.db.query("accountingEvents").withIndex("by_org_idempotency",
    q => q.eq("orgId", orgId).eq("idempotencyKey", key)).unique();
  if (event?.status === "POSTED" && event.eventType === "EMPLOYEE_ADVANCE_PAID" &&
      event.sourceType === "employeeAdvances" && event.sourceId === advanceId) return;
  if (!event && allowPending) {
    const queued = await ctx.db.query("pendingAccountingEvents").withIndex("by_org_idempotency",
      q => q.eq("orgId", orgId).eq("idempotencyKey", key)).unique();
    if (queued?.kind === "POST" && queued.status === "PENDING" && queued.sourceType === "employeeAdvances" &&
        queued.sourceId === advanceId && queued.eventType === "EMPLOYEE_ADVANCE_PAID") return;
  }
  throw new ConvexError("This advance's issuance hasn't posted to the ledger yet. Check the accounting period and issuance before repayment.");
}

/** A reversed receipt cannot support a new plan even if the old operational balance survived it. */
export async function requireRepaymentSources(ctx: MutationCtx, advance: Doc<"employeeAdvances">) {
  if (advance.recoveredMinor === 0) return;
  const rows = await ctx.db.query("employeeAdvanceRecoveries")
    .withIndex("by_advance", q => q.eq("advanceId",advance._id)).take(MAX_SOURCE_RECEIPTS + 1);
  if (rows.length > MAX_SOURCE_RECEIPTS) {
    throw new ConvexError("Ask finance to review the extended repayment history before scheduling this advance.");
  }
  let recovered = 0;
  for (const row of rows) {
    const payroll = row.source === "PAYROLL";
    const key = payroll ? `payroll_paid_${row.payrollItemId}` : `employee_advance_recovered_${row._id}`;
    const event = await ctx.db.query("accountingEvents").withIndex("by_org_idempotency",
      q => q.eq("orgId",advance.orgId).eq("idempotencyKey",key)).unique();
    const queued = !event && await ctx.db.query("pendingAccountingEvents").withIndex("by_org_idempotency",
      q => q.eq("orgId",advance.orgId).eq("idempotencyKey",key)).unique();
    const source = event ?? (queued && queued.kind === "POST" && queued.status === "PENDING" ? queued : null);
    if (row.orgId !== advance.orgId || row.userId !== advance.userId || row.currency !== advance.currency ||
        !source || (event && event.status !== "POSTED") ||
        source.eventType !== (payroll ? "PAYROLL_PAID" : "EMPLOYEE_ADVANCE_RECOVERED") ||
        source.sourceId !== (payroll ? `paid_${row.payrollItemId}` : `recovery_${row._id}`)) {
      throw new ConvexError("Verify the previous advance repayments in accounting before continuing.");
    }
    recovered += row.amountMinor;
  }
  if (recovered !== advance.recoveredMinor) throw new ConvexError("Check the advance balance against its repayment history.");
}
