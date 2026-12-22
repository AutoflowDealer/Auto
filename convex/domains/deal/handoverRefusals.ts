/**
 * Every refusal `registerVehicleHandover` makes from recorded state, in the order it makes them (SCRUM-1206). The
 * command takes the first entry and throws its error; a generator stops there, so a refused command reads nothing
 * further. A reader that keeps going gets the later entries, but a check that only makes sense once an earlier one
 * has passed is not run when that one refused.
 *
 * Only refusals are yielded. A first-payment balance that the command itself refuses by name is one of them, including
 * too many deposits to count and a held amount that cannot be worked out: it is listed as FIRST_PAYMENT_CAPACITY,
 * because its message tells the person to verify the balance. Every other check that cannot read its evidence is
 * thrown, so the command fails there as it always did and a reader knows the check was not answered.
 *
 * The two groups are separate because the command checks the economics stamp between them, and the second is
 * meaningful only when the first is empty.
 */
import { ConvexError, type Value } from "convex/values";
import { type QueryCtx } from "../../_generated/server";
import { type Doc, type Id } from "../../_generated/dataModel";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { approvalExcessRefusal } from "../../utils/approvalExcessLeg";
import { applicationCashTerms, approvalVerdict, findApprovedApproval } from "../../utils/cashBalanceApproval";
import { refuseCashBalanceApproval } from "../../utils/cashBalanceApprovalMessages";
import {
  assertNoPendingDepositRequest,
  assertQuoteFirstPaymentCapacity,
  hasApprovedQuoteFirstPaymentTerms,
  quoteUsesFinanceProofBudget,
  readQuoteDepositHistoryForIntake,
} from "../../utils/depositRequestGuards";
import { AppErrorCode, type AppErrorData } from "../../utils/errors";
import { closingRefusalError } from "../../utils/financedSaleRecognition";
import { firstPaymentRefusal, readFirstPaymentEvidence, type FirstPaymentEvidence } from "../../utils/firstPaymentEvidence";
import { assertSupportedDenomination, denominationOf } from "../../utils/money";
import { getOrgTimeZone } from "../../utils/orgBusinessDay";
import { CASH_SALE_FULL_PAYMENT_PILOT_REQUIRED, isCashBalanceApprovalDisabled } from "../../utils/saleDebtContainment";
import { requireOwnedRow } from "../../utils/tenancy";
import { assertDealerEconomicsReady, settlesDirectToSupplier } from "./settlementRouting";

/** The deal page query's own vocabulary; a code need not equal the thrown error's `data.code`. */
export type HandoverRefusalCode =
  | "NOT_APPROVED"
  | "ALREADY_HANDED_OVER"
  | "DEALER_ECONOMICS_NOT_READY"
  | "UNSUPPORTED_CURRENCY"
  | "APPROVED_AMOUNT_CURRENCY_UNKNOWN"
  | "DEPOSIT_REQUEST_WAITING"
  | "FIRST_PAYMENT_CAPACITY"
  | "FIRST_PAYMENT_PROOF_MISSING"
  | "FIRST_PAYMENT_PROOF_UNAVAILABLE"
  | "CASH_HANDOVER_BALANCE_UNAPPROVED"
  | "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE";

export type HandoverRefusal = { code: HandoverRefusalCode; error: ConvexError<Value> };

/** The refusal a throwing check makes, or `null` when it passes. Anything that is not a refusal propagates. */
async function refusalError(check: () => unknown): Promise<ConvexError<Value> | null> {
  try {
    await check();
    return null;
  } catch (error) {
    if (error instanceof ConvexError) return error;
    throw error;
  }
}

/** Whether the deal can be handed over at all. Reads nothing beyond the application. */
export async function* handoverFitnessRefusals(app: Doc<"financeApplications">): AsyncGenerator<HandoverRefusal> {
  if (app.status !== "APPROVED") {
    yield { code: "NOT_APPROVED", error: new ConvexError("Application must be APPROVED before registering handover.") };
    return;
  }
  if (app.vehicleHandoverAt) {
    yield { code: "ALREADY_HANDED_OVER", error: new ConvexError("Vehicle handover has already been registered.") };
    return;
  }
  // Deal fitness first. A deal that cannot be handed over at all is not
  // improved by being asked to confirm a figure — and the refusal that names
  // the missing funding split is the more useful one to reach the operator.
  const economics = await refusalError(() => assertDealerEconomicsReady(app, { phase: "HANDOVER" }));
  if (economics) yield { code: "DEALER_ECONOMICS_NOT_READY", error: economics };
  // Reject unsupported currencies at the handover write boundary.
  const currency = await refusalError(() =>
    assertSupportedDenomination(app.economicsCurrency, "handing the vehicle over"),
  );
  if (currency) {
    yield { code: "UNSUPPORTED_CURRENCY", error: currency };
    return;
  }
  // A missing currency blocks approved amounts. Preserve SCRUM-61 recovery before approval.
  if (app.approvedDealerPurchaseAmountMinor !== undefined && denominationOf(app.economicsCurrency) === null) {
    yield {
      code: "APPROVED_AMOUNT_CURRENCY_UNKNOWN",
      error: new ConvexError(
        "AutoFlow cannot confirm which currency this deal's approved amount is recorded in, so the vehicle cannot be handed over yet. Record the deal's economics again to restate them in a supported currency.",
      ),
    };
  }
}

/**
 * The first payment's refusal, or `null`. There is never more than one: capacity is checked only when no lender evidence
 * applies (`NOT_APPLICABLE`), and the proof refuses only when that evidence does apply and is unmet or unreadable.
 */
async function firstPaymentHandoverRefusal(
  ctx: QueryCtx,
  { orgId, app, currency, firstPayment }: {
    orgId: Id<"organizations">;
    app: Doc<"financeApplications">;
    currency: string;
    firstPayment: FirstPaymentEvidence;
  },
): Promise<HandoverRefusal | null> {
  const proof = firstPaymentRefusal(firstPayment.status);
  if (proof) {
    return {
      code: firstPayment.status === "BLOCKED" ? "FIRST_PAYMENT_PROOF_MISSING" : "FIRST_PAYMENT_PROOF_UNAVAILABLE",
      error: closingRefusalError(proof),
    };
  }
  if (firstPayment.status !== "NOT_APPLICABLE" || !hasApprovedQuoteFirstPaymentTerms(app) ||
    app.customerFirstPaymentMinor === 0) return null;

  const quote = await requireOwnedRow(ctx, orgId, "quotes", app.quoteId);
  const capacity = await refusalError(async () => {
    const depositRows = await readQuoteDepositHistoryForIntake(ctx, {
      quoteId: app.quoteId,
      newReceiptCount: 0,
      usesFinanceProofBudget: quoteUsesFinanceProofBudget(quote),
    });
    await assertQuoteFirstPaymentCapacity(ctx, {
      application: app, currency, additionalMinor: 0, depositRows, knownProof: firstPayment,
    });
  });
  if (!capacity) return null;
  // The same two calls also fail when they cannot read their evidence, which is not a refusal to hand over.
  const { data } = capacity;
  const isBalanceRefusal = typeof data === "object" && data !== null && "code" in data &&
    data.code === AppErrorCode.DEPOSIT_HANDOVER_BALANCE;
  if (!isBalanceRefusal) throw capacity;
  return { code: "FIRST_PAYMENT_CAPACITY", error: capacity };
}

/**
 * The refusal of an unpaid cash balance nobody approved, or `null`.
 *
 * SCRUM-968, LIVE (not behind the approved-balance switch): a car must not leave on a cash deal that still owes money no
 * one approved, because that leaves a handed-over car with no way to finish the sale. Containment only; the approval
 * itself stays dark while the switch is on, so until then this refuses every cash handover with a balance.
 */
async function cashBalanceHandoverRefusal(
  ctx: QueryCtx,
  { orgId, app, now }: { orgId: Id<"organizations">; app: Doc<"financeApplications">; now: number },
): Promise<HandoverRefusal | null> {
  const cashTerms = await applicationCashTerms(ctx, app);
  // Off with the pay-first rule itself (the same stand-down as the completion gate and the readiness check).
  const owesCash =
    CASH_SALE_FULL_PAYMENT_PILOT_REQUIRED && cashTerms.kind === "CASH" && cashTerms.balanceMinor > 0;
  if (!owesCash) return null;
  const live = await findApprovedApproval(ctx, orgId, app._id);
  // While the balance switch is disabled an approval row covers nothing (the same rule as readiness and completion).
  const covered =
    !isCashBalanceApprovalDisabled() &&
    live.kind === "ONE" &&
    approvalVerdict(live.approval, app, cashTerms, now, await getOrgTimeZone(ctx, orgId)).valid;
  if (covered) return null;
  const unapproved = await refusalError(() => refuseCashBalanceApproval("CASH_HANDOVER_BALANCE_UNAPPROVED"));
  return unapproved ? { code: "CASH_HANDOVER_BALANCE_UNAPPROVED", error: unapproved } : null;
}

/** Whether the money allows the car to leave. `now` is the same instant the command stamps on the handover. */
export async function* handoverMoneyRefusals(
  ctx: QueryCtx,
  { orgId, app, now }: { orgId: Id<"organizations">; app: Doc<"financeApplications">; now: number },
): AsyncGenerator<HandoverRefusal> {
  const pending = await refusalError(() =>
    assertNoPendingDepositRequest(ctx, {
      orgId, quoteId: app.quoteId, action: "record vehicle handover", localized: true,
    }),
  );
  if (pending) yield { code: "DEPOSIT_REQUEST_WAITING", error: pending };

  const settlesDirect = await settlesDirectToSupplier(ctx, app);
  const currency = app.economicsCurrency ?? (await getOrgCurrency(ctx, orgId));
  const firstPayment = await readFirstPaymentEvidence(ctx, app, { settlesDirect, currency, now });
  const paymentRefusal = await firstPaymentHandoverRefusal(ctx, { orgId, app, currency, firstPayment });
  if (paymentRefusal) yield paymentRefusal;

  const cashRefusal = await cashBalanceHandoverRefusal(ctx, { orgId, app, now });
  if (cashRefusal) yield cashRefusal;

  // The excess is judged against the first payment, so a refused one leaves nothing valid to judge it with.
  if (paymentRefusal) return;
  // SCRUM-1202: the car does not leave on an approval excess that the close would refuse to post. One message for
  // every caller: the reason and the figure are finance facts, served by closing readiness.
  if (await approvalExcessRefusal(ctx, app, { settlesDirect, currency, firstPayment })) {
    yield {
      code: "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE",
      error: new ConvexError<AppErrorData<"HANDOVER_APPROVAL_FIGURES_UNPOSTABLE">>({
        code: "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE",
        message:
          "The approved figures on this deal need the accountant's review before the car can be handed over. Nothing has been changed.",
      }),
    };
  }
}
