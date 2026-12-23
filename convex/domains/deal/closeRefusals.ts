/**
 * The first refusals `finalizeDeal` makes from recorded state, in the order it makes them (SCRUM-1206). The command
 * takes the first entry and throws its error; a generator stops there, so a refused command reads nothing further. A
 * reader that keeps going gets the later entries.
 *
 * These are the checks before closing readiness. The close's later refusals are still made in `finalizeDeal.ts`.
 * Only refusals are yielded: evidence that cannot be read is thrown, so the command fails there as it always did.
 */
import { ConvexError } from "convex/values";
import { type QueryCtx } from "../../_generated/server";
import { type Doc } from "../../_generated/dataModel";
import { assertOperatedDealMode } from "../../utils/dealModes";
import { assertNoPendingDepositRequest } from "../../utils/depositRequestGuards";
import { liveChequesForApplication } from "../../utils/fcCheque";
import { dealModeOf } from "../../utils/financedSaleRecognition";
import { refusalError, type Refusal } from "./refusals";
import { assertDealerEconomicsReady } from "./settlementRouting";

/** The deal page query's own vocabulary; a code need not equal the thrown error's `data.code`. */
export type CloseRefusalCode =
  | "NOT_APPROVED"
  | "DEAL_MODE_RETIRED"
  | "DEPOSIT_REQUEST_WAITING"
  | "HANDOVER_NOT_REGISTERED"
  | "EXPECTED_PAYMENT_NOT_REGISTERED"
  | "CHEQUE_NOT_LIVE"
  | "CHEQUE_DUPLICATED"
  | "DEALER_ECONOMICS_NOT_READY";

export type CloseRefusal = Refusal<CloseRefusalCode>;

/**
 * SCRUM-447 D3e: a registered CHEQUE method needs exactly one LIVE finance-company cheque behind it — a retired
 * (returned / cancelled / replaced) row does not count, and two live rows are ambiguous.
 */
async function registeredChequeRefusal(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
): Promise<CloseRefusal | null> {
  if (app.expectedPaymentMethod !== "CHEQUE") return null;
  const liveCheques = await liveChequesForApplication(ctx, app.orgId, app._id);
  if (liveCheques.length === 1) return null;
  if (liveCheques.length === 0) {
    return {
      code: "CHEQUE_NOT_LIVE",
      error: new ConvexError(
        "The registered cheque is no longer live. Correct the expected payment and register the cheque again before finalizing the deal.",
      ),
    };
  }
  return {
    code: "CHEQUE_DUPLICATED",
    error: new ConvexError(
      "This deal has more than one live finance-company cheque. Resolve the duplicate before finalizing the deal.",
    ),
  };
}

/** Whether the deal's own workflow allows the close. */
export async function* closeWorkflowRefusals(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
): AsyncGenerator<CloseRefusal> {
  if (app.status !== "APPROVED") {
    yield { code: "NOT_APPROVED", error: new ConvexError("Application must be APPROVED before finalizing") };
    return;
  }
  // SCRUM-495: readiness mirrors this for the screen.
  const retired = await refusalError(async () =>
    assertOperatedDealMode(app.quoteModeAtSubmission ?? (await dealModeOf(ctx, app))),
  );
  if (retired) yield { code: "DEAL_MODE_RETIRED", error: retired };
  // SCRUM-444 DA-03: a waiting deposit request would be orphaned by the
  // deal closing. Refused up front so the message is this one, not a
  // later readiness refusal.
  const pending = await refusalError(() =>
    assertNoPendingDepositRequest(ctx, { orgId: app.orgId, quoteId: app.quoteId, action: "finalize the deal" }),
  );
  if (pending) yield { code: "DEPOSIT_REQUEST_WAITING", error: pending };
  if (!app.vehicleHandoverAt) {
    yield {
      code: "HANDOVER_NOT_REGISTERED",
      error: new ConvexError("Register the vehicle handover to the customer before finalizing the deal."),
    };
  }
  if (!app.expectedPaymentMethod || !app.expectedPaymentDate) {
    yield {
      code: "EXPECTED_PAYMENT_NOT_REGISTERED",
      error: new ConvexError("Register how and when the payment is expected before finalizing the deal."),
    };
  }
  const cheque = await registeredChequeRefusal(ctx, app);
  if (cheque) yield cheque;
  // Same guard as registerVehicleHandover: an approval cleared by a
  // reappraisal leaves status APPROVED, so this is the only thing
  // stopping a sale being completed on economics nothing supports.
  const economics = await refusalError(() => assertDealerEconomicsReady(app, { phase: "FINALIZATION" }));
  if (economics) yield { code: "DEALER_ECONOMICS_NOT_READY", error: economics };
}
