/**
 * The first refusals `finalizeDeal` makes from recorded state, in the order it makes them (SCRUM-1206). The command
 * takes the first entry and throws its error; a generator stops there, so a refused command reads nothing further. A
 * reader that keeps going gets the later entries.
 *
 * The three lists are every refusal the command makes after its door and before its first business write; `completeSale`
 * makes its own after that. Only refusals are yielded: evidence that cannot be read is thrown, so the command fails
 * there as it always did (the closing plan is the exception, noted on `closePlanRefusals`).
 */
import { ConvexError, type Value } from "convex/values";
import { type QueryCtx } from "../../_generated/server";
import { type Doc, type Id } from "../../_generated/dataModel";
import {
  closingReadinessRefusalOf,
  redactClosingReason,
  type ClosingReadinessReasonCode,
} from "../../../lib/closingReadinessReasonCodes";
import { isCashCompletion } from "../../utils/cashCompletionTerms";
import { assertCashMovementPeriodOpen, cashSaleRecognitionDate } from "../../utils/cashSaleRecognition";
import { applicationCashTerms } from "../../utils/cashBalanceApproval";
import { assertOperatedDealMode } from "../../utils/dealModes";
import { allocatedDepositForVehicle } from "../../utils/depositAllocation";
import { assertNoPendingDepositRequest } from "../../utils/depositRequestGuards";
import { throwAppError } from "../../utils/errors";
import { liveChequesForApplication } from "../../utils/fcCheque";
import { deriveForwardState, forwardFinalizeRefusal } from "../../utils/financeCompanyForward";
import {
  closingRefusalError,
  dealModeOf,
  financedSaleRecognitionDate,
  resolveFinancedSalePlan,
} from "../../utils/financedSaleRecognition";
import { isForwardPlan } from "../../utils/financedSalePostingPlan";
import { toMinorUnits } from "../../utils/money";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { PERMISSIONS, isSystemOwnerRole } from "../../utils/permissions";
import { assertQuoteEconomicsMatchFrozen } from "../../utils/quoteEconomicsAnchor";
import { assertActorMayCompleteConsignedSale, UNAPPLIED_DEPOSIT_MESSAGE } from "../../utils/saleCompletion";
import { isConsignedAgentSale } from "../../utils/vehicleOwnership";
import { closingReadinessInputsOrRefusal } from "./closingReadiness";
import { type QuoteMode } from "./quoteIntake";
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
  | "DOCUMENTS_OUTSTANDING"
  | "CLOSING_PLAN_REFUSED"
  | "FORWARD_NOT_SETTLED"
  | "RECOGNITION_DATE_REFUSED"
  | "DEPOSIT_PERIOD_CLOSED"
  // A refusal of closing readiness keeps the evaluator's own code, `WITHHELD_*` included.
  | ClosingReadinessReasonCode;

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

/** The sale's kind as the close records it: what the plan is judged under and the sale row is written with. */
export function closeSaleKind(app: Doc<"financeApplications">, quote: Doc<"quotes">) {
  const quoteMode: QuoteMode | undefined = app.quoteModeAtSubmission ?? quote.mode;
  const financingType =
    quoteMode === "LEASE"
      ? ("LEASE" as const)
      : quoteMode === "CONFIGURED_FINANCE_COMPANY" ||
          quoteMode === "MANUAL_FINANCE_COMPANY" ||
          quoteMode === "INTERNAL_INSTALLMENT"
        ? ("FINANCED" as const)
        : ("CASH" as const);
  // The sale row's financingType; the settlementStatus keys on it too.
  const saleFinancingType = quoteMode === undefined && app.companyId ? ("FINANCED" as const) : financingType;
  return { quoteMode, saleFinancingType };
}

/** What the close derives while judging the plan and goes on to write with. */
export type ClosePlanFacts = {
  financedSalePlan: Awaited<ReturnType<typeof resolveFinancedSalePlan>>;
  cashSale: boolean;
  saleDate: number;
};

/** Runs a step that returns a value and may refuse. Anything that is not a refusal propagates. */
async function judged<T>(run: () => T | Promise<T>): Promise<{ value: T } | { error: ConvexError<Value> }> {
  try {
    return { value: await run() };
  } catch (error) {
    if (error instanceof ConvexError) return { error };
    throw error;
  }
}

/**
 * SCRUM-411 P2-01. The deposit and the contribution are paid to the finance
 * company BEFORE the sale, so the CURRENT amount must already be on the books
 * against the exact plan about to be frozen. A payment recorded against other
 * figures (the contribution, the deposit or the approved amount moved since)
 * does not count. Refused here, before the first write.
 */
async function unsettledForwardRefusal(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
  plan: ClosePlanFacts["financedSalePlan"],
): Promise<CloseRefusal | null> {
  if (plan === undefined || !isForwardPlan(plan)) return null;
  const forward = forwardFinalizeRefusal(
    await deriveForwardState(ctx, app, { dueMinor: plan.forwardDueMinor, fingerprint: plan.fingerprint }),
  );
  if (forward === null) return null;
  const error = await refusalError(() => throwAppError(forward.code, forward.message));
  return error && { code: "FORWARD_NOT_SETTLED", error };
}

/**
 * The closing plan and what is judged with it: the last refusals before the close's first business write. Returns what
 * the command writes with, or `null` when it listed a refusal.
 *
 * `resolveFinancedSalePlan` throws the same kind of error for an unmet condition and for some evidence it cannot read.
 * The command shows both to the person, so both are listed. Nothing further is judged without a plan.
 *
 * `now` is the one finalize instant: the command dates its writes with the value it passes here.
 */
export async function* closePlanRefusals(
  ctx: QueryCtx,
  {
    app,
    facts: { readinessInputs, quote },
    depositTreatment,
    mayReadMoney,
    now,
  }: {
    app: Doc<"financeApplications">;
    facts: CloseDealFacts;
    depositTreatment: string | undefined;
    mayReadMoney: boolean;
    now: number;
  },
): AsyncGenerator<CloseRefusal, ClosePlanFacts | null> {
  // The last refusals before the first write. Everything above has had its
  // say, and nothing below can be undone by throwing: no sale row, no
  // application patch, no receivable, no journal, no outbox entry.
  //
  // `resolveFinancedSalePlan` first re-runs the automatic closing-readiness
  // evaluator (`evaluateClosingReadiness`, SCRUM-407) — the same one the
  // deal screen shows — and refuses on the first unmet accounting
  // condition: a known remittance, configured fees recorded, the custody
  // family on the books and settled, reconciled costs, the legal invoice,
  // and a financing reconciliation flag that has been reviewed
  // (FINANCING_RECONCILED, SCRUM-420).
  // The retired `CLASSIFIED` stamp is never read.
  //
  // How this financed sale will be recognised, frozen before anything is
  // written and derived entirely from the record: the legal invoice the car
  // was sold under, what the company will actually remit, and each cost it
  // withholds at the account that cost's own treatment names.
  //
  // `undefined` for every deal this model does not cover — a cash sale, a
  // deal with no named financier — and those post exactly as they always
  // have. The direct route IS covered, by plan v3 only (no finance
  // receivable opens: the company pays the supplier). When it DOES cover a deal and the plan cannot be
  // derived, it throws here rather than returning nothing, so there is no
  // path where a missing plan quietly falls back to the old posting.
  const planned = await judged(() =>
    resolveFinancedSalePlan(ctx, app, {
      ...readinessInputs,
      // The same disposition completion will act on, so the plan and the
      // deposits it consumes cannot disagree about whether the money was
      // applied to this purchase at all.
      depositTreatment,
      mayReadMoney,
    }),
  );
  if ("error" in planned) {
    const code = closingReadinessRefusalOf(planned.error.data)?.code ?? "CLOSING_PLAN_REFUSED";
    yield { code, error: planned.error };
    return null;
  }
  const financedSalePlan = planned.value;

  const forward = await unsettledForwardRefusal(ctx, app, financedSalePlan);
  if (forward) yield forward;

  // SCRUM-455: a cash application is recognised on its vehicle handover, judged
  // (with the period that handover falls in) before the first write. Cash is
  // decided by the predicate `completeSale` itself uses for the same question.
  const cashSale = isCashCompletion({
    financingType: closeSaleKind(app, quote).saleFinancingType,
    financedSalePlan,
  });
  const dated = await judged(() =>
    cashSale
      ? cashSaleRecognitionDate(ctx, app, now)
      : financedSaleRecognitionDate(app, now, financedSalePlan?.version ?? 2),
  );
  if ("error" in dated) yield { code: "RECOGNITION_DATE_REFUSED", error: dated.error };

  // A deposit this finalize refunds or forfeits is dated now, so now must be in an open period: judged before the first write.
  let closedPeriod: ConvexError<Value> | null = null;
  if (cashSale && (depositTreatment === "REFUND_TO_CUSTOMER" || depositTreatment === "FORFEITED")) {
    closedPeriod = await refusalError(() => assertCashMovementPeriodOpen(ctx, app.orgId, now));
  }
  if (closedPeriod) yield { code: "DEPOSIT_PERIOD_CLOSED", error: closedPeriod };

  if (forward || closedPeriod || "error" in dated) return null;
  return { financedSalePlan, cashSale, saleDate: dated.value };
}

/** Whether the command's door lets this person close this deal: the permission, and cost access on a sourced car. */
export async function mayCloseDeal(
  ctx: QueryCtx,
  { app, role, userId }: { app: Doc<"financeApplications">; role: Doc<"roles">; userId: Id<"users"> },
): Promise<boolean> {
  if (!isSystemOwnerRole(role) && !role.permissions.includes(PERMISSIONS.CONFIRM_FINANCE_DISBURSEMENT)) return false;
  const refused = await refusalError(() =>
    assertActorMayCompleteConsignedSale(ctx, { orgId: app.orgId, actorId: userId, vehicleIds: [app.vehicleId] }),
  );
  return refused === null;
}

export type CloseBlocker = { code: CloseRefusalCode | "DEPOSIT_TREATMENT_REQUIRED"; error: ConvexError<Value> };

/** Every entry of one list, and what it hands back. */
async function readAll<Facts>(refusals: AsyncGenerator<CloseRefusal, Facts>) {
  const entries: CloseRefusal[] = [];
  let step = await refusals.next();
  for (; !step.done; step = await refusals.next()) entries.push(step.value);
  return { entries, facts: step.value };
}

/**
 * With no treatment stated, `completeSale` asks for one when a cash deal holds more deposit on the car than it bills.
 * `null`: cash terms that cannot be worked out for another reason, so nothing can be said.
 */
async function treatmentBlockers(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
  quote: Doc<"quotes">,
): Promise<CloseBlocker[] | null> {
  const currency = await getOrgCurrency(ctx, app.orgId);
  const held = await allocatedDepositForVehicle(ctx, { quoteId: quote._id, vehicleId: app.vehicleId, currency });
  if (held.kind === "NOT_ALLOCATED") return null;
  // Before the cash terms: they call an old deal with no recorded mode "not cash", and the completion bills it as cash.
  if (held.allocatedMinor > toMinorUnits(quote.vehiclePrice, currency)) {
    return [{ code: "DEPOSIT_TREATMENT_REQUIRED", error: new ConvexError(UNAPPLIED_DEPOSIT_MESSAGE) }];
  }
  return (await applicationCashTerms(ctx, app)).kind === "UNDECIDABLE" ? null : [];
}

/**
 * What the close would refuse for this deal, as the page asks it: no deposit treatment stated. The lists run in the
 * command's order, each only when the one before it is clear. `[]` means only `completeSale` is left to refuse;
 * `null` means it cannot be said. Evidence that cannot be read is thrown.
 */
export async function closeBlockers(
  ctx: QueryCtx,
  { app, mayReadMoney, now }: { app: Doc<"financeApplications">; mayReadMoney: boolean; now: number },
): Promise<CloseBlocker[] | null> {
  const workflow = await readAll(closeWorkflowRefusals(ctx, app));
  if (workflow.entries.length > 0) return workflow.entries;
  const deal = await readAll(closeDealRefusals(ctx, { app, mayReadMoney }));
  if (!deal.facts || deal.entries.length > 0) return deal.entries;
  const plan = await readAll(
    closePlanRefusals(ctx, { app, facts: deal.facts, depositTreatment: undefined, mayReadMoney, now }),
  );
  if (!plan.facts || plan.entries.length > 0) return plan.entries;
  return plan.facts.cashSale ? await treatmentBlockers(ctx, app, deal.facts.quote) : [];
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
