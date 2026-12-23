/**
 * What the deal page should offer next, decided on the server (SCRUM-1206,
 * `docs/adr/2026-12-22-scrum1206-server-decides-the-deal-step.md`). The steps before approval, the required papers,
 * the handover and the close are answered so far; every other situation is `NOT_COVERED` and the current page still
 * answers for it.
 *
 * Read only. It returns codes and states, and for the close the text the command itself would show this person.
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  closeBlockers,
  handoverFitnessRefusals,
  handoverMoneyRefusals,
  isBeforeApproval,
  mayCloseDeal,
  offersPapers,
  otherAction,
  papersStepAnswer,
  readCockpitWorkflow,
  statusStepAnswer,
  type CloseBlocker,
  type HandoverRefusalCode,
  type StatusViewer,
} from "./domains/deal";
import { applicationCashTerms, approvalVerdict } from "./utils/cashBalanceApproval";
import { isCashDeal } from "./utils/cashDealApplication";
import { activeDealUnwindFor } from "./utils/dealUnwindGuard";
import { pendingDepositRequestsForQuote } from "./utils/depositRequestGuards";
import { mayReadFinanceEconomics } from "./utils/financeApplicationProjection";
import type { DealStage, DealStageKey } from "./utils/financingEconomics";
import { getOrgTimeZone } from "./utils/orgBusinessDay";
import { PERMISSIONS, isSystemOwnerRole } from "./utils/permissions";
import { isCashBalanceApprovalDisabled } from "./utils/saleDebtContainment";
import { requireTenantAuth } from "./utils/tenancy";

const mode = v.union(v.literal("ACTIVE"), v.literal("STOPPED"), v.literal("UNWINDING"), v.literal("FINISHED"));
const stepState = v.union(v.literal("COMPLETE"), v.literal("CURRENT"), v.literal("PENDING"), v.literal("STOPPED"));
const journeyStep = v.union(
  v.literal("APPROVAL"), v.literal("DELIVERY"), v.literal("CLOSING"), v.literal("COLLECTION"),
);
const waitingOn = v.union(
  v.literal("CUSTOMER"), v.literal("APPROVER"), v.literal("ACCOUNTING"), v.literal("HANDOVER_STAFF"),
  v.literal("SALES"), v.literal("REVIEWER"), v.literal("FINANCE_COMPANY"), v.literal("DOCUMENT_VERIFIER"),
);
const blocker = v.union(
  v.literal("NOT_APPROVED"), v.literal("ALREADY_HANDED_OVER"), v.literal("DEALER_ECONOMICS_NOT_READY"),
  v.literal("UNSUPPORTED_CURRENCY"), v.literal("APPROVED_AMOUNT_CURRENCY_UNKNOWN"),
  v.literal("DEPOSIT_REQUEST_WAITING"), v.literal("FIRST_PAYMENT_CAPACITY"),
  v.literal("FIRST_PAYMENT_PROOF_MISSING"), v.literal("FIRST_PAYMENT_PROOF_UNAVAILABLE"),
  v.literal("CASH_HANDOVER_BALANCE_UNAPPROVED"), v.literal("HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"),
  v.literal("CLOSED_BY_FINALIZING_ONLY"), v.literal("TRANSITION_NOT_ALLOWED"), v.literal("LEFT_THE_PIPELINE"),
  v.literal("CASH_DEAL_CANNOT_BE_REJECTED"), v.literal("OWN_APPLICATION"), v.literal("VEHICLE_MISSING_OR_DELETED"),
  v.literal("REQUIRED_DOCUMENTS_INCOMPLETE"), v.literal("VEHICLE_COMMITMENT_AMBIGUOUS"),
);
const action = v.union(
  v.literal("HAND_OVER"), v.literal("SEND"), v.literal("START_REVIEW"), v.literal("APPROVE"),
  v.literal("COMPLETE_PAPERS"), v.literal("CLOSE"),
);
const closeBlocker = v.object({
  code: v.string(),
  message: v.string(),
  params: v.optional(v.record(v.string(), v.union(v.string(), v.number()))),
});
/** One shape per kind, so that an impossible combination does not type-check. */
const nowValidator = v.union(
  /** `waitingOn` here: the finance company decides, and this person may record its answer. */
  v.object({ kind: v.literal("DO"), action, waitingOn: v.optional(v.literal("FINANCE_COMPANY")) }),
  /** `since` is when the thing waited for was asked for, where that is recorded. */
  v.object({ kind: v.literal("WAIT"), action, waitingOn, since: v.union(v.number(), v.null()) }),
  v.object({ kind: v.literal("UNKNOWN"), action }),
  v.object({ kind: v.literal("NOT_COVERED") }),
);
const decisionValidator = v.object({
  mode,
  journey: v.array(v.object({ step: journeyStep, state: stepState })),
  now: nowValidator,
  /** The blockers as codes, for every step but the close. */
  blockers: v.array(blocker),
  /** Other actions this person can take now. */
  also: v.array(otherAction),
  /** The close's blockers, answered for the close only: the command's own text, redacted for this person. */
  closeBlockers: v.optional(v.array(closeBlocker)),
});

type Now = typeof nowValidator.type;
/** Named, so that every caller sees `closeBlockers` whichever step answers. */
type StepAnswer = Omit<typeof decisionValidator.type, "mode" | "journey">;
type StepState = typeof stepState.type;

/** The page's steps as groups of rail stages. The close has no rail stage; it is read from the recorded close. */
const STEP_STAGES: Record<"APPROVAL" | "DELIVERY" | "COLLECTION", readonly DealStageKey[]> = {
  APPROVAL: ["APPLICATION", "CREDIT_DECISION", "APPRAISAL", "APPROVED_PURCHASE"],
  DELIVERY: ["DELIVERY_ACTIONS", "HANDOVER"],
  COLLECTION: ["DISBURSEMENT", "SETTLEMENT"],
};

const isDone = (stage: DealStage) => stage.state === "COMPLETE" || stage.state === "NOT_APPLICABLE";
const isCurrent = (stage: DealStage) => stage.state === "CURRENT" || stage.state === "BLOCKED";

function groupState(stages: DealStage[], keys: readonly DealStageKey[]): StepState {
  const group = stages.filter((stage) => keys.includes(stage.key));
  if (group.every(isDone)) return "COMPLETE";
  if (group.some((stage) => stage.state === "STOPPED")) return "STOPPED";
  return group.some(isCurrent) ? "CURRENT" : "PENDING";
}

function journeyOf(stages: DealStage[], app: Doc<"financeApplications">, dealMode: typeof mode.type, stopped: boolean) {
  const closed = app.status === "CLOSED" || app.finalizedSaleId !== undefined;
  const approval = groupState(stages, STEP_STAGES.APPROVAL);
  // On a deal that is over, a car that was handed over was delivered, whatever paperwork the rail leaves unneeded. On
  // a live deal the rail decides, so paperwork required after the handover keeps the step current.
  const over = dealMode === "STOPPED" || dealMode === "UNWINDING";
  const delivery: StepState =
    over && app.vehicleHandoverAt !== undefined ? "COMPLETE" : groupState(stages, STEP_STAGES.DELIVERY);
  const collection = groupState(stages, STEP_STAGES.COLLECTION);
  const readyToClose = approval === "COMPLETE" && delivery === "COMPLETE";
  const closing: StepState = closed ? "COMPLETE" : stopped ? "STOPPED" : readyToClose ? "CURRENT" : "PENDING";
  return [
    { step: "APPROVAL" as const, state: approval },
    { step: "DELIVERY" as const, state: delivery },
    { step: "CLOSING" as const, state: closing },
    // The rail makes settlement live after the handover; nothing is collected on a deal that has not closed.
    { step: "COLLECTION" as const, state: !closed && collection === "CURRENT" ? "PENDING" as const : collection },
  ];
}

const AWAITING_APPROVAL_JOURNEY: ReturnType<typeof journeyOf> = [
  { step: "APPROVAL", state: "CURRENT" },
  { step: "DELIVERY", state: "PENDING" },
  { step: "CLOSING", state: "PENDING" },
  { step: "COLLECTION", state: "PENDING" },
];

// `NOT_APPROVED` is never answered here, because the step is offered only on an approved deal. It stays because the
// code type is the generator's own.
const WAITING_ON: Record<HandoverRefusalCode, typeof waitingOn.type> = {
  NOT_APPROVED: "APPROVER",
  ALREADY_HANDED_OVER: "ACCOUNTING",
  DEALER_ECONOMICS_NOT_READY: "ACCOUNTING",
  UNSUPPORTED_CURRENCY: "ACCOUNTING",
  APPROVED_AMOUNT_CURRENCY_UNKNOWN: "ACCOUNTING",
  DEPOSIT_REQUEST_WAITING: "APPROVER",
  FIRST_PAYMENT_CAPACITY: "ACCOUNTING",
  FIRST_PAYMENT_PROOF_MISSING: "CUSTOMER",
  FIRST_PAYMENT_PROOF_UNAVAILABLE: "ACCOUNTING",
  CASH_HANDOVER_BALANCE_UNAPPROVED: "CUSTOMER",
  HANDOVER_APPROVAL_FIGURES_UNPOSTABLE: "ACCOUNTING",
};

/** Every refusal the command's own checks make, the money group only when the deal is fit (as the command orders them). */
async function handoverRefusalCodes(ctx: QueryCtx, orgId: Id<"organizations">, app: Doc<"financeApplications">) {
  const codes: HandoverRefusalCode[] = [];
  for await (const { code } of handoverFitnessRefusals(app)) codes.push(code);
  if (codes.length > 0) return codes;
  for await (const { code } of handoverMoneyRefusals(ctx, { orgId, app, now: Date.now() })) codes.push(code);
  return codes;
}

/** When the oldest deposit request still waiting on the deal was made. */
async function depositRequestedAt(ctx: QueryCtx, app: Doc<"financeApplications">) {
  const pending = await pendingDepositRequestsForQuote(ctx, app.quoteId);
  const times = pending.filter((request) => request.orgId === app.orgId).map((request) => request.requestedAt);
  return times.length > 0 ? Math.min(...times) : null;
}

/** Whether a request still waiting could be approved now, judged as `decideBalanceApproval` judges it. */
async function canStillBeApproved(
  ctx: QueryCtx,
  app: Doc<"financeApplications">,
  request: Doc<"cashSaleBalanceApprovals">,
) {
  const terms = await applicationCashTerms(ctx, app);
  const timeZone = await getOrgTimeZone(ctx, app.orgId);
  return approvalVerdict({ ...request, status: "APPROVED" }, app, terms, Date.now(), timeZone).valid;
}

/** Whom the first blocker waits on, and since when. */
async function waitingFor(ctx: QueryCtx, app: Doc<"financeApplications">, code: HandoverRefusalCode) {
  // A balance already sent for approval waits on the approver, where approvals are available at all.
  if (code === "CASH_HANDOVER_BALANCE_UNAPPROVED" && !isCashBalanceApprovalDisabled()) {
    const pending = await ctx.db
      .query("cashSaleBalanceApprovals")
      .withIndex("by_org_application_status", (q) =>
        q.eq("orgId", app.orgId).eq("applicationId", app._id).eq("status", "PENDING"))
      .first();
    if (pending && (await canStillBeApproved(ctx, app, pending))) {
      return { waitingOn: "APPROVER" as const, since: pending.requestedAt };
    }
  }
  const since = code === "DEPOSIT_REQUEST_WAITING" ? await depositRequestedAt(ctx, app) : null;
  return { waitingOn: WAITING_ON[code], since };
}

/** Whom a blocker waits on is secondary to the blocker: if it cannot be read, the blockers already read still stand. */
async function waitingForOrDefault(ctx: QueryCtx, app: Doc<"financeApplications">, code: HandoverRefusalCode) {
  try {
    return await waitingFor(ctx, app, code);
  } catch (error) {
    console.error(error);
    return { waitingOn: WAITING_ON[code], since: null };
  }
}

/**
 * Whether cash is owed cannot be worked out on a deal that can be a cash deal. A recorded mode other than `CASH`, or a
 * financed sale plan, rules that out without reading anything.
 */
async function cashTermsUnanswered(ctx: QueryCtx, app: Doc<"financeApplications">) {
  const recordedMode = app.quoteModeAtSubmission;
  if ((recordedMode !== undefined && recordedMode !== "CASH") || app.financedSalePlanVersion !== undefined) return false;
  return (await applicationCashTerms(ctx, app)).kind === "UNDECIDABLE";
}

/** A blocker's code and the text the command would show this person, redacted as the command redacts it. */
function shownBlocker({ code, error }: CloseBlocker): typeof closeBlocker.type {
  const data = error.data;
  if (typeof data === "string") return { code, message: data };
  const { message, params } = data as { message: string; params?: typeof closeBlocker.type.params };
  return params === undefined ? { code, message } : { code, message, params };
}

/** Whom the first thing stopping the close waits on, and since when. */
async function closeWaitingFor(ctx: QueryCtx, app: Doc<"financeApplications">, code: CloseBlocker["code"]) {
  if (code === "DEPOSIT_REQUEST_WAITING") return await waitingForOrDefault(ctx, app, code);
  const waitingOn = code === "DOCUMENTS_OUTSTANDING" ? "CUSTOMER" as const : "ACCOUNTING" as const;
  return { waitingOn, since: null };
}

async function closeAnswer(ctx: QueryCtx, app: Doc<"financeApplications">, { role, user }: StatusViewer["actor"]) {
  const step = { action: "CLOSE" as const };
  const answer = (now: Now, shownBlockers: (typeof closeBlocker.type)[] = []) =>
    ({ now, blockers: [], closeBlockers: shownBlockers });
  try {
    // As at handover: someone who may not close gets one fixed answer and no refusal is evaluated for them.
    if (!(await mayCloseDeal(ctx, { app, role, userId: user._id }))) {
      return answer({ ...step, kind: "WAIT", waitingOn: "ACCOUNTING", since: null });
    }
    const found = await closeBlockers(ctx, { app, mayReadMoney: mayReadFinanceEconomics(role), now: Date.now() });
    if (found === null) return answer({ ...step, kind: "UNKNOWN" });
    if (found.length === 0) return answer({ ...step, kind: "DO" });
    const wait = await closeWaitingFor(ctx, app, found[0].code);
    return answer({ ...step, kind: "WAIT", ...wait }, found.map(shownBlocker));
  } catch (error) {
    console.error(error);
    return answer({ ...step, kind: "UNKNOWN" });
  }
}

/** The handover and the expected payment are recorded on an approved deal, so the close is the step. */
function closeIsNext(app: Doc<"financeApplications">) {
  return app.status === "APPROVED" && app.vehicleHandoverAt !== undefined &&
    app.expectedPaymentMethod !== undefined && app.expectedPaymentDate !== undefined;
}

async function handoverAnswer(ctx: QueryCtx, app: Doc<"financeApplications">, role: Doc<"roles">) {
  const step = { action: "HAND_OVER" as const };
  // Someone who may not hand over gets one fixed answer and nothing is evaluated for them: a list of only the
  // refusals they may read would still let the hidden ones be inferred.
  if (!isSystemOwnerRole(role) && !role.permissions.includes(PERMISSIONS.REGISTER_VEHICLE_HANDOVER)) {
    const now: Now = { ...step, kind: "WAIT", waitingOn: "HANDOVER_STAFF", since: null };
    return { now, blockers: [] };
  }
  try {
    const blockers = await handoverRefusalCodes(ctx, app.orgId, app);
    // The command lets cash terms nobody can work out pass; remove this when its generator covers them (SCRUM-1214).
    if (blockers.length === 0 && (await cashTermsUnanswered(ctx, app))) {
      const now: Now = { ...step, kind: "UNKNOWN" };
      return { now, blockers };
    }
    const now: Now = blockers.length > 0
      ? { ...step, kind: "WAIT", ...(await waitingForOrDefault(ctx, app, blockers[0])) }
      : { ...step, kind: "DO" };
    return { now, blockers };
  } catch (error) {
    console.error(error);
    const now: Now = { ...step, kind: "UNKNOWN" };
    return { now, blockers: [] };
  }
}

const isLive = (stages: DealStage[], keys: readonly DealStageKey[]) =>
  stages.some((stage) => keys.includes(stage.key) && isCurrent(stage));

/** The step of an active deal, from whichever of its parts is answered so far. */
async function stepOf(ctx: QueryCtx, { app, actor, cash }: StatusViewer, stages: DealStage[]): Promise<StepAnswer> {
  const { status } = app;
  // First, ahead of the papers: with the handover recorded the close command is where an outstanding paper is refused.
  if (closeIsNext(app)) {
    const papers = isLive(stages, ["DELIVERY_ACTIONS"]) && (await offersPapers(ctx, app, actor.role));
    return { ...(await closeAnswer(ctx, app, actor)), also: papers ? ["COMPLETE_PAPERS" as const] : [] };
  }
  if (status === "APPROVED" && isLive(stages, ["HANDOVER"])) {
    return { ...(await handoverAnswer(ctx, app, actor.role)), also: [] };
  }
  if (status === "APPROVED" && isLive(stages, ["DELIVERY_ACTIONS"])) {
    return { ...(await papersStepAnswer(ctx, app, actor.role)), also: [] };
  }
  // On a financed deal the rail must agree that the decision is still to come. A cash deal's rail has no such stage.
  if (isBeforeApproval(status) && (cash || isLive(stages, ["APPLICATION", "CREDIT_DECISION"]))) {
    return await statusStepAnswer(ctx, { app, actor, cash }, status);
  }
  return NOT_COVERED;
}

const NOT_COVERED: StepAnswer = { now: { kind: "NOT_COVERED" }, blockers: [], also: [] };

export const decision = query({
  args: {
    orgId: v.id("organizations"),
    applicationId: v.id("financeApplications"),
    /**
     * The viewer's day, `YYYY-MM-DD`. A query does not rerun because time passed, so a new day makes the page ask
     * again. It is never read: the server judges with its own clock.
     */
    asOfDay: v.string(),
  },
  returns: v.union(decisionValidator, v.null()),
  handler: async (ctx, args) => {
    const actor = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES]);
    const app = await ctx.db.get(args.applicationId);
    if (!app || app.orgId !== args.orgId) return null;

    const { stages, settlementFacts } = await readCockpitWorkflow(ctx, app, await ctx.db.get(app.quoteId), actor.role);
    const unwinding = (await activeDealUnwindFor(ctx, args.orgId, app._id)) !== null;
    const stopped = settlementFacts.saleCancelled || stages.some((stage) => stage.state === "STOPPED");
    const dealMode = unwinding ? "UNWINDING" as const
      : stopped ? "STOPPED" as const
        : stages.every(isDone) ? "FINISHED" as const
          : "ACTIVE" as const;
    // A cash deal's rail has no approval stage, so before approval it already points at the handover.
    const cashAwaitingApproval =
      dealMode === "ACTIVE" && isBeforeApproval(app.status) && (await isCashDeal(ctx, app));
    const answer = dealMode === "ACTIVE"
      ? await stepOf(ctx, { app, actor, cash: cashAwaitingApproval }, stages)
      : NOT_COVERED;
    const journey = cashAwaitingApproval ? AWAITING_APPROVAL_JOURNEY : journeyOf(stages, app, dealMode, stopped);
    return { mode: dealMode, journey, ...answer };
  },
});
