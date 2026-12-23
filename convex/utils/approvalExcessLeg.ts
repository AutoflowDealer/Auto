import { type Doc } from "../_generated/dataModel";
import { type MutationCtx, type QueryCtx } from "../_generated/server";
import { reasonOf, type ClosingReadinessReason } from "../../lib/closingReadinessReasonCodes";
import {
  isCurrentAgreementPayment,
  loadCustomerFinanceCompanyPayments,
  MAX_CUSTOMER_FINANCE_COMPANY_PAYMENT_ROWS,
} from "./customerFinanceCompanyPayments";
import {
  firstPaymentAttribution,
  MAX_QUOTE_DEPOSITS,
  readDeliveredFirstPaymentEvidence,
  readPostedQuoteDepositMinor,
  type FirstPaymentEvidence,
} from "./firstPaymentEvidence";
import { isManualFinanceApplication } from "./manualFinancePayer";
import { toMinorUnits } from "./money";
import { heldDepositRowsForVehicle } from "./saleCompletion";

/**
 * SCRUM-613 / SCRUM-1229, the approval excess posting leg.
 *
 * When the finance company's approved financing F plus the customer's first payment P exceeds the approved
 * value A, the part above A is the excess E = F + P - A. Owner rulings (SCRUM-613 comments 25968 and 25987,
 * SCRUM-1229 comment 27606): the finance company transfers A, the excess is dealer income, on an owned or a
 * consigned car, and a deal has a contribution D or an excess E, never both. The finance company is then owed
 * what the dealership still holds for it:
 *
 *     forward = A - F - direct = H - E       (H = held deposit rows, direct = P - H paid to the company)
 *
 * The sale credits E on its own "Approval excess" line: revenue 4100 on an owned car, commission revenue 4170
 * on a consigned one (ADR 2026-12-23). This module is the one place that decides whether a deal with an excess
 * is a shape the posting plan supports; the plan builder stays the arithmetic backstop.
 *
 * Every refusal here is a coded closing-readiness reason, returned (never thrown) so the readiness read can
 * serve the specific code, and `finalizeDeal` and the payment to the finance company can throw the same one
 * through `closingRefusalError` before any write.
 */

const SHAPE_UNSUPPORTED = reasonOf(
  "EXCESS_SHAPE_UNSUPPORTED",
  "This approval pays the dealership more than the approved purchase amount. Posting that excess is supported only for a deal financed by a configured finance company with the approved figures recorded; this deal is outside that, so it cannot be finalized or paid forward until accounting reviews it.",
);

const FIRST_PAYMENT_UNPROVEN = reasonOf(
  "EXCESS_FIRST_PAYMENT_UNPROVEN",
  "On an approval with an excess, the deposit the dealership holds and the payment confirmed to the finance company must together equal the customer's agreed first payment, and they do not. A deal paid directly to the supplier needs the whole first payment held as a receipted deposit. Correct the deposit or the confirmed payment before handing over, finalizing or paying the finance company.",
);

const EXCEEDS_HELD_DEPOSIT = reasonOf(
  "EXCESS_EXCEEDS_HELD_DEPOSIT",
  "The excess on this approval is larger than the deposit the dealership holds, so it cannot be kept out of what the dealership owes the finance company. Correct the approved financing amount or the first payment before finalizing.",
);

const DIRECT_EXCEEDS_UNFUNDED = reasonOf(
  "EXCESS_DIRECT_EXCEEDS_UNFUNDED",
  "The customer's payment to the finance company is more than the part of the approved value the company does not fund, so the company would owe money back. Correct the approved financing amount or the confirmed payment before finalizing.",
);

interface ExcessOptions {
  settlesDirect: boolean;
  currency: string;
  // The handover has read the evidence before the deal counts as delivered.
  firstPayment?: FirstPaymentEvidence;
}

/**
 * The part of the first payment proven as paid to the finance company, given the held deposit: `null` when the
 * two do not come to exactly P. A deal that records payment evidence (every deal handed over since the evidence
 * rule) states it; an older row states none, so for it P must be wholly held.
 */
async function provenDirectThroughDealership(
  ctx: QueryCtx | MutationCtx,
  app: Doc<"financeApplications">,
  opts: ExcessOptions,
  heldMinor: number,
  firstPaymentMinor: number,
): Promise<number | null> {
  const proof = opts.firstPayment ?? (await readDeliveredFirstPaymentEvidence(ctx, app, opts));
  if (proof !== undefined && proof.status !== "READY") return null;
  const directMinor = proof?.status === "READY" ? proof.directMinor : 0;
  return heldMinor + directMinor === firstPaymentMinor ? directMinor : null;
}

/**
 * The general evidence rule does not apply to a deal paid directly to the supplier, so the excess asks for the
 * proof itself: posted deposit receipts of this deal equal to both P and the held rows the sale consumes.
 */
async function isWhollyReceipted(
  ctx: QueryCtx | MutationCtx,
  app: Doc<"financeApplications">,
  currency: string,
  heldMinor: number,
  firstPaymentMinor: number,
): Promise<boolean> {
  const deposits = await ctx.db
    .query("deposits")
    .withIndex("by_quote", (q) => q.eq("quoteId", app.quoteId))
    .take(MAX_QUOTE_DEPOSITS + 1);
  if (deposits.length > MAX_QUOTE_DEPOSITS) return false;
  const postedMinor = await readPostedQuoteDepositMinor(ctx, {
    app,
    deposits,
    currency,
    cutoff: app.vehicleHandoverAt ?? Date.now(),
  });
  return postedMinor === firstPaymentMinor && heldMinor === firstPaymentMinor;
}

/**
 * A route switched to direct keeps what was already confirmed as paid to the finance company, so held = P alone
 * would let more than P be proven. Counts every confirmed payment that is not superseded: a first payment of the
 * quote, customer and company the deal holds now, or a gap payment of its current agreement. A list over its
 * limit counts as one.
 */
async function hasConfirmedCompanyPayment(
  ctx: QueryCtx | MutationCtx,
  app: Doc<"financeApplications">,
): Promise<boolean> {
  const rows = await loadCustomerFinanceCompanyPayments(ctx, app.orgId, app._id);
  if (rows.length > MAX_CUSTOMER_FINANCE_COMPANY_PAYMENT_ROWS) return true;
  const attribution = firstPaymentAttribution(app);
  return rows.some(
    (row) =>
      row.status === "CONFIRMED" &&
      (row.firstPayment ? row.firstPayment.attribution === attribution : isCurrentAgreementPayment(row, app)),
  );
}

/**
 * Why a deal whose approval carries an excess cannot be posted or paid forward, or `null` when it can (and
 * always `null` for a deal with no excess, so every other deal is untouched). Reads only; call it before any
 * write. The held rows and the first-payment proof are read the way `resolveFinancedSalePlan` reads them.
 */
export async function approvalExcessRefusal(
  ctx: QueryCtx | MutationCtx,
  app: Doc<"financeApplications">,
  opts: ExcessOptions,
): Promise<ClosingReadinessReason | null> {
  const excessMinor = app.approvalExcessMinor ?? 0;
  if (excessMinor <= 0) return null;
  const approvedMinor = app.approvedDealerPurchaseAmountMinor;
  const financingMinor = app.approvedFinancingAmountMinor;
  const firstPaymentMinor = app.customerFirstPaymentMinor;
  if (
    isManualFinanceApplication(app) ||
    app.companyId === undefined ||
    approvedMinor === undefined ||
    financingMinor === undefined ||
    firstPaymentMinor === undefined ||
    (await ctx.db.get(app.vehicleId)) === null
  ) {
    return SHAPE_UNSUPPORTED;
  }

  const rows = await heldDepositRowsForVehicle(ctx as MutationCtx, app.quoteId, app.vehicleId);
  const heldMajor = rows.reduce((total, row) => total + row.amount, 0);
  const heldMinor = heldMajor > 0 ? toMinorUnits(heldMajor, opts.currency) : 0;

  let directMinor = 0;
  if (opts.settlesDirect) {
    if (
      !(await isWhollyReceipted(ctx, app, opts.currency, heldMinor, firstPaymentMinor)) ||
      (await hasConfirmedCompanyPayment(ctx, app))
    ) {
      return FIRST_PAYMENT_UNPROVEN;
    }
  } else {
    const proven = await provenDirectThroughDealership(ctx, app, opts, heldMinor, firstPaymentMinor);
    if (proven === null) return FIRST_PAYMENT_UNPROVEN;
    directMinor = proven;
  }

  if (heldMinor < excessMinor) return EXCEEDS_HELD_DEPOSIT;
  // The company is owed A - F in all, so what it still gets from the dealership is A - F - direct, which must
  // not be negative. `direct` is the proven receipt, not P - H.
  if (directMinor > approvedMinor - financingMinor) return DIRECT_EXCEEDS_UNFUNDED;
  return null;
}
