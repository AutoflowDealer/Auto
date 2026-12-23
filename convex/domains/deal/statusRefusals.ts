/**
 * Every refusal `updateStatus` makes from recorded state, in the order it makes them (SCRUM-1206). The command takes the
 * first entry and throws its error; a generator stops there, so a refused command reads nothing further.
 *
 * The three groups are separate because the command checks permissions between them. The rejection and approval groups
 * are meaningful only when the transition group is empty. Evidence that cannot be read is thrown, not listed.
 */
import { ConvexError } from "convex/values";
import { type QueryCtx } from "../../_generated/server";
import { type Doc } from "../../_generated/dataModel";
import { readActiveApplicationDocuments } from "../../utils/activeApplicationDocuments";
import { assertCashDealIsNotRejected, documentRuleAppliesToDeal, isCashDealApplication } from "../../utils/cashDealApplication";
import { COMMITMENT_MESSAGES } from "../../utils/commitments/messages";
import { resolveOwnership } from "../../utils/commitments/ownership";
import { assertNoPendingDepositRequest } from "../../utils/depositRequestGuards";
import { IN_FLIGHT_FINANCE_STATUSES } from "../../utils/financeStatuses";
import { dealModeOf } from "../../utils/financedSaleRecognition";
import { isSystemOwnerRole } from "../../utils/permissions";
import { type TenantAuthContext } from "../../utils/tenancy";
import { requireCommercialVehicle } from "../../utils/vehicleLiveness";
import { refusalError, type Refusal } from "./refusals";

export type FinanceApplicationStatus =
  | "DRAFT"
  | "PENDING_DOCS"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "CLOSED"
  | "CANCELLED";

export const VALID_STATUS_TRANSITIONS: Record<
  FinanceApplicationStatus,
  readonly FinanceApplicationStatus[]
> = {
  DRAFT: ["PENDING_DOCS"],
  PENDING_DOCS: ["UNDER_REVIEW", "REJECTED"],
  UNDER_REVIEW: ["APPROVED", "REJECTED", "PENDING_DOCS"],
  // APPROVED is terminal for this mutation on purpose. The only legitimate way
  // out of it is finalizeDeal, which patches CLOSED itself after creating the
  // sale — see the guard in updateStatus.
  APPROVED: [],
  REJECTED: ["PENDING_DOCS"],
  CLOSED: [],
  CANCELLED: [],
};

/** The deal page query's own vocabulary; a code need not equal the thrown error's `data.code`. */
export type StatusRefusalCode =
  | "CLOSED_BY_FINALIZING_ONLY"
  | "TRANSITION_NOT_ALLOWED"
  | "LEFT_THE_PIPELINE"
  | "CASH_DEAL_CANNOT_BE_REJECTED"
  | "DEPOSIT_REQUEST_WAITING"
  | "VEHICLE_COMMITMENT_AMBIGUOUS"
  | "OWN_APPLICATION"
  | "VEHICLE_MISSING_OR_DELETED"
  | "REQUIRED_DOCUMENTS_INCOMPLETE";

export type StatusRefusal = Refusal<StatusRefusalCode>;

/**
 * The required papers that are neither verified nor waived, in rule order. A rule with no row counts, with no `doc`.
 * Rows are read only when a required rule applies.
 */
export async function outstandingRequiredDocuments(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
  quote: Doc<"quotes"> | null,
) {
  const rules = await ctx.db
    .query("companyDocumentRules")
    .withIndex("by_org", (q) => q.eq("orgId", app.orgId))
    .collect();
  // SCRUM-455 c26716: a cash buyer owes no documents; the same predicate the intake rows and the cockpit checklist use.
  const cashDeal = isCashDealApplication(app, await dealModeOf(ctx, app));
  const requiredRules = rules.filter(
    (rule) => rule.isRequired && documentRuleAppliesToDeal(rule, quote, cashDeal),
  );
  if (requiredRules.length === 0) return [];

  const docs = await readActiveApplicationDocuments(ctx, app);
  const docsByRule = new Map(docs.map((doc) => [doc.ruleId, doc]));

  return requiredRules
    .map((rule) => ({ rule, doc: docsByRule.get(rule._id) }))
    .filter(({ doc }) => !doc || (doc.status !== "VERIFIED" && doc.status !== "WAIVED"));
}

export async function assertRequiredApplicationDocumentsComplete(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
  quote: Doc<"quotes">,
) {
  const missing = (await outstandingRequiredDocuments(ctx, app, quote)).map(({ rule }) => rule.documentName);

  if (missing.length > 0) {
    throw new ConvexError(
      `Required finance documents must be verified or waived before approval: ${missing.join(", ")}`,
    );
  }
}

/** Whether the deal may move to `status` at all. Reads nothing beyond the application. */
export async function* transitionRefusals(
  app: Doc<"financeApplications">,
  status: FinanceApplicationStatus,
): AsyncGenerator<StatusRefusal> {
  // CLOSED is not a status you set; it is what finalizeDeal leaves behind
  // once it has created the sale, marked the vehicle sold, resolved deposits
  // and posted the accounting — and it always writes finalizedSaleId with it.
  // Setting it here skipped every one of those preconditions and produced a
  // CLOSED application with no sale, which finalizeDeal then rejects forever
  // because it requires APPROVED. The deal could never be completed.
  if (status === "CLOSED") {
    yield {
      code: "CLOSED_BY_FINALIZING_ONLY",
      error: new ConvexError(
        "An application is closed by finalizing the deal, not by setting its status. Use finalizeDeal.",
      ),
    };
    return;
  }

  const allowedNextStatuses = VALID_STATUS_TRANSITIONS[app.status];
  if (!allowedNextStatuses.includes(status)) {
    yield {
      code: "TRANSITION_NOT_ALLOWED",
      error: new ConvexError(`Invalid finance application status transition: ${app.status} -> ${status}.`),
    };
    return;
  }

  // SCRUM-195 PHASE-3 DEMOLITION MARKER — THIS DOOR FAILS CLOSED ON PURPOSE.
  //
  // Re-entering the in-flight set means the application is finance-LIVE again
  // while nothing holds its car: `hasLiveCommitmentBasis` reads the status and
  // says held, `resolveOwnership` reads the root and says FREE. The damage is
  // not the theft case — a rival is independently refused at completion. It is
  // the case with NO rival: the car really is free, the completion barrier
  // correctly passes, and `consumeRootForSale` finds no OPEN root and returns
  // silently BY DESIGN, so the financed sale completes carrying no
  // `consumedBySaleId` — the one stamp Phase 3 uses to walk a cancelled sale
  // back to the deal that made it.
  //
  // ⚠️ THE FIX IS NOT REACQUISITION HERE. Reacquiring the car at this door was
  // implemented and rejected on a phase boundary, not on its correctness:
  // restoring a commitment is Phase-3 work, and Phase 3 defines the canonical
  // restoration and provenance semantics (which episode comes back, what its
  // predecessor is, how a sale-consumed episode is restored exactly). A
  // Phase-2 reacquisition would have to guess all of that, and a guess that
  // writes roots is how the distributed inference this program exists to
  // delete got built in the first place.
  //
  // ⚠️ SO THE CAPABILITY IS DEFERRED, NOT DELETED. `REJECTED -> PENDING_DOCS`
  // remains a real product requirement and stays in `VALID_STATUS_TRANSITIONS`
  // as the record of it; it is Phase 3 that restores it, over canonical
  // restoration rather than a fresh acquisition. Until then this branch
  // refuses rather than shipping a live application that owns nothing.
  //
  // Derived from the status list rather than from `VALID_STATUS_TRANSITIONS`,
  // so a future edit to the transition map cannot open a second door this
  // refusal does not cover. Today only REJECTED -> PENDING_DOCS re-enters the
  // set, but that is an outcome of the data, not an assumption in here.
  //
  // ⚠️ AND IT REFUSES **BEFORE** ANY DURABLE MUTATION. Convex would roll the
  // whole mutation back from anywhere, but "the rollback saves us" is a
  // property of the runtime, not of this handler. Refusing above the patch and
  // the status-log insert means the application, its audit trail, its roots
  // and claims, the vehicle and every money/accounting/outbox consequence are
  // untouched by construction rather than by recovery.
  const wasInFlight = IN_FLIGHT_FINANCE_STATUSES.includes(app.status);
  const isInFlight = IN_FLIGHT_FINANCE_STATUSES.includes(status);
  if (!wasInFlight && isInFlight) {
    yield {
      code: "LEFT_THE_PIPELINE",
      error: new ConvexError(
        "This application has already left the finance pipeline and cannot be reopened yet. Start a new application for this deal.",
      ),
    };
  }
}

/**
 * Whether any car of the deal's quote has more than one OPEN commitment root. Rejecting releases each car's root, and
 * that refuses when nobody can say who holds it. The same cars as the release, `releaseRootsForApplicationQuote`.
 */
async function hasUnclearCommitment(ctx: QueryCtx, app: Doc<"financeApplications">): Promise<boolean> {
  const quote = await ctx.db.get(app.quoteId);
  if (!quote || quote.orgId !== app.orgId) return false;
  for (const item of quote.vehicleItems ?? [{ vehicleId: quote.vehicleId }]) {
    if ((await resolveOwnership(ctx, app.orgId, item.vehicleId)).kind === "AMBIGUOUS") return true;
  }
  return false;
}

/** Whether the deal may be rejected. */
export async function* rejectionRefusals(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
): AsyncGenerator<StatusRefusal> {
  // SCRUM-455: rejecting is a lender's decision, and a cash deal has no lender: it is cancelled instead.
  const cashRefusal = await refusalError(() => assertCashDealIsNotRejected(ctx, app));
  if (cashRefusal) yield { code: "CASH_DEAL_CANNOT_BE_REJECTED", error: cashRefusal };

  // SCRUM-444 DA-03: rejecting ends the deal like cancelling does.
  const depositRefusal = await refusalError(() =>
    assertNoPendingDepositRequest(ctx, { orgId: app.orgId, quoteId: app.quoteId, action: "reject this application" }),
  );
  if (depositRefusal) yield { code: "DEPOSIT_REQUEST_WAITING", error: depositRefusal };

  if (await hasUnclearCommitment(ctx, app)) {
    yield { code: "VEHICLE_COMMITMENT_AMBIGUOUS", error: new ConvexError(COMMITMENT_MESSAGES.ambiguousOwnership) };
  }
}

type Approval = { app: Doc<"financeApplications">; actor: TenantAuthContext };

/**
 * Whether this is the person's own deal, which they may not approve. The one exception is allowed and recorded (owner
 * ruling c26609): the system OWNER, not impersonated, on a CASH deal. Reads nothing unless the actor is the salesperson.
 */
async function isRefusedOwnDeal(ctx: QueryCtx, { app, actor }: Approval): Promise<boolean> {
  if (actor.user._id !== app.salespersonId) return false;
  const ownerOnCashDeal =
    !actor.membership.impersonationGrantId &&
    isSystemOwnerRole(actor.role) &&
    (await dealModeOf(ctx, app)) === "CASH";
  return !ownerOnCashDeal;
}

/** Whether this person may approve this deal as it is recorded. */
export async function* approvalRefusals(ctx: QueryCtx, { app, actor }: Approval): AsyncGenerator<StatusRefusal> {
  if (await isRefusedOwnDeal(ctx, { app, actor })) {
    yield { code: "OWN_APPLICATION", error: new ConvexError("You cannot approve your own application") };
  }

  const quote = await ctx.db.get(app.quoteId);
  if (!quote || quote.orgId !== app.orgId) {
    throw new ConvexError("Application quote not found.");
  }

  // SCRUM-641 (D-35): approval is new authority over the car; see convex/utils/vehicleLiveness.ts.
  const vehicleRefusal = await refusalError(async () =>
    requireCommercialVehicle(await ctx.db.get(app.vehicleId), app.orgId),
  );
  if (vehicleRefusal) yield { code: "VEHICLE_MISSING_OR_DELETED", error: vehicleRefusal };

  const documentsRefusal = await refusalError(() => assertRequiredApplicationDocumentsComplete(ctx, app, quote));
  if (documentsRefusal) yield { code: "REQUIRED_DOCUMENTS_INCOMPLETE", error: documentsRefusal };
}
