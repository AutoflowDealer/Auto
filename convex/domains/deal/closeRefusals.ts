/**
 * The first refusals `finalizeDeal` makes from recorded state, in the order it makes them (SCRUM-1206). The command
 * takes the first entry and throws its error; a generator stops there, so a refused command reads nothing further. A
 * reader that keeps going gets the later entries.
 *
 * The two groups are the checks before the closing plan. The close's later refusals are still made in
 * `finalizeDeal.ts`.
 * Only refusals are yielded: evidence that cannot be read is thrown, so the command fails there as it always did.
 */
import { ConvexError } from "convex/values";
import { type QueryCtx } from "../../_generated/server";
import { type Doc } from "../../_generated/dataModel";
import { redactClosingReason } from "../../../lib/closingReadinessReasonCodes";
import { assertOperatedDealMode } from "../../utils/dealModes";
import { assertNoPendingDepositRequest } from "../../utils/depositRequestGuards";
import { liveChequesForApplication } from "../../utils/fcCheque";
import { closingRefusalError, dealModeOf } from "../../utils/financedSaleRecognition";
import { assertQuoteEconomicsMatchFrozen } from "../../utils/quoteEconomicsAnchor";
import { isConsignedAgentSale } from "../../utils/vehicleOwnership";
import { closingReadinessInputsOrRefusal } from "./closingReadiness";
import { refusalError, type Refusal } from "./refusals";
import { assertDealerEconomicsReady, settlementPayerForApplication } from "./settlementRouting";
import { assertRequiredApplicationDocumentsComplete } from "./statusRefusals";

/** The deal page query's own vocabulary; a code need not equal the thrown error's `data.code`. */
export type CloseRefusalCode =
  | "NOT_APPROVED"
  | "DEAL_MODE_RETIRED"
  | "DEPOSIT_REQUEST_WAITING"
  | "HANDOVER_NOT_REGISTERED"
  | "EXPECTED_PAYMENT_NOT_REGISTERED"
  | "CHEQUE_NOT_LIVE"
  | "CHEQUE_DUPLICATED"
  | "DEALER_ECONOMICS_NOT_READY"
  | "CLOSING_INPUTS_UNAVAILABLE"
  | "SETTLEMENT_ROUTE_MISSING"
  | "DIRECT_ROUTE_AMOUNT_MISSING"
  | "QUOTE_PARTY_MISMATCH"
  | "QUOTE_COMPANY_MISMATCH"
  | "QUOTE_ECONOMICS_DRIFTED"
  | "DOCUMENTS_OUTSTANDING";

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

/** What the close reads while judging the deal and goes on to use. */
export type CloseDealFacts = {
  readinessInputs: { settlesDirect: boolean; currency: string };
  quote: Doc<"quotes">;
};

/**
 * On a consigned car financed by an external company, the route decides
 * opposite balance sheets from the same sale — a payable to the supplier
 * for his whole entitlement, or a claim on him for the margin. An absent
 * route reads as THROUGH_DEALERSHIP, which is the right reading for
 * history but a dangerous default for a NEW deal: forgetting to choose
 * posts one of the two silently.
 *
 * Scoped to the population where the question is both meaningful and
 * new — consigned vehicle, external financier. Dealer-owned stock has no
 * supplier, and a deal with no finance company cannot take the direct
 * route at all. Nothing already CLOSED is touched, so no history is
 * restated; an in-flight deal is asked the question once.
 *
 * "External financier" is the quote MODE, not `companyId`. A
 * MANUAL_FINANCE_COMPANY deal structurally cannot carry a `companyId`
 * (`convex/quotes.ts` rejects one on every mode but CONFIGURED), so
 * gating on it meant an ordinary "other finance option" deal was never
 * asked the question and defaulted through the dealership — booking a
 * customer receivable and a supplier payable on a deal where the
 * financier paid the supplier directly.
 *
 * LEASE is asked too, even though it cannot answer DIRECT: being unable
 * to record the right answer is not a reason to silently post the wrong
 * one, and the refusal names why.
 */
async function supplierRouteRefusal(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
): Promise<CloseRefusal | null> {
  const vehicle = await ctx.db.get(app.vehicleId);
  const payer = await settlementPayerForApplication(ctx, app);
  if (
    vehicle &&
    isConsignedAgentSale(vehicle) &&
    payer.external &&
    app.supplierSettlementRoute === undefined
  ) {
    return {
      code: "SETTLEMENT_ROUTE_MISSING",
      error: new ConvexError(
        `This car belongs to ${vehicle.sourcedFromName ?? "the supplier"} and the deal is financed, so who the finance company pays decides whether the dealership owes him his entitlement or holds a claim on him for its margin. Record the settlement route before finalizing.`,
      ),
    };
  }

  // On the direct route the approved amount IS the settlement, so it is
  // not optional here.
  //
  // `assertDealerEconomicsReady` lets a deal with no recorded
  // quotation through untouched, which is right for a legacy deal
  // settling through the dealership and wrong for this one: the direct
  // route is only ever reachable with an external financier paying the
  // supplier (`setSupplierSettlementRoute` refuses otherwise), and the
  // amount they pay him is the approval. Without it `completeSale` would
  // fall back to the sale price and open a supplier debt for money that
  // never reached him — the exact defect this redesign closes, reached
  // through a legacy door. A guard whose evidence is missing refuses.
  if (
    app.supplierSettlementRoute === "DIRECT_TO_SUPPLIER" &&
    app.approvedDealerPurchaseAmountMinor === undefined
  ) {
    return {
      code: "DIRECT_ROUTE_AMOUNT_MISSING",
      error: new ConvexError(
        `On this deal the finance company pays ${vehicle?.sourcedFromName ?? "the supplier"} directly, so what it approved is the amount he actually receives — and the dealership's claim on him is measured from it. That approved purchase amount is not recorded on this deal. Record it before finalizing.`,
      ),
    };
  }
  return null;
}

/** Whether the quote is still this application's. */
function quotePartyRefusal(app: Doc<"financeApplications">, quote: Doc<"quotes">): CloseRefusal | null {
  if (quote.customerId !== app.customerId || quote.vehicleId !== app.vehicleId) {
    return {
      code: "QUOTE_PARTY_MISMATCH",
      error: new ConvexError("Application quote does not match the application customer and vehicle."),
    };
  }
  if (quote.companyId && quote.companyId !== app.companyId) {
    return {
      code: "QUOTE_COMPANY_MISMATCH",
      error: new ConvexError("Application finance company does not match the quote."),
    };
  }
  return null;
}

/**
 * Whether the deal's money, quote and papers allow the close. Returns what it read for the command to go on with, or
 * `null` when a refusal it listed leaves the currency or the quote unusable.
 */
export async function* closeDealRefusals(
  ctx: QueryCtx,
  { app, mayReadMoney }: { app: Doc<"financeApplications">; mayReadMoney: boolean },
): AsyncGenerator<CloseRefusal, CloseDealFacts | null> {
  // The last step in the ordering Codex traced, and the one that creates
  // a SALE. A deal whose denomination cannot be established must not be
  // turned into money here either — otherwise every guard upstream is
  // just a longer road to the same wrong figure.
  //
  // The same derivation the deal screen's readiness query uses, so the two
  // cannot disagree about the denomination: an unsupported one, or a pin
  // that has drifted from the org's current currency, is refused here,
  // before the sale exists (SCRUM-241).
  const inputs = await closingReadinessInputsOrRefusal(ctx, app, "finalizing this deal");
  if (!inputs.ok) {
    yield {
      code: "CLOSING_INPUTS_UNAVAILABLE",
      error: closingRefusalError(redactClosingReason(inputs.refusal, mayReadMoney, "WITHHELD_UNAVAILABLE")),
    };
  }

  const route = await supplierRouteRefusal(ctx, app);
  if (route) yield route;

  const quote = await ctx.db.get(app.quoteId);
  if (!quote || quote.orgId !== app.orgId) throw new ConvexError("Quote not found");
  const party = quotePartyRefusal(app, quote);
  if (party) {
    yield party;
    // Nothing further can be judged from a quote that is not this application's.
    return null;
  }
  // SCRUM-528. The sale is built from the quote's economics, so they must still agree
  // with the pricing frozen on this application (before any write).
  const drifted = await refusalError(() =>
    assertQuoteEconomicsMatchFrozen(app, quote, app.quoteModeAtSubmission ?? quote.mode),
  );
  if (drifted) yield { code: "QUOTE_ECONOMICS_DRIFTED", error: drifted };
  // Which documents are owed does not depend on the quote's figures, so a drifted quote still answers this.
  const documents = await refusalError(() => assertRequiredApplicationDocumentsComplete(ctx, app, quote));
  if (documents) yield { code: "DOCUMENTS_OUTSTANDING", error: documents };
  return inputs.ok ? { readinessInputs: inputs.inputs, quote } : null;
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
