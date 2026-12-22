/**
 * What the deal page should offer next, decided on the server (SCRUM-1206,
 * `docs/adr/2026-12-22-scrum1206-server-decides-the-deal-step.md`). Only the handover step is answered so far; every
 * other situation is `NOT_COVERED` and the current page still answers for it.
 *
 * Read only, and it returns codes and states: no amount, name, reference or free text.
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  handoverFitnessRefusals,
  handoverMoneyRefusals,
  readCockpitWorkflow,
  type HandoverRefusalCode,
} from "./domains/deal";
import { activeDealUnwindFor } from "./utils/dealUnwindGuard";
import { mayReadFinanceEconomics } from "./utils/financeApplicationProjection";
import type { DealStage, DealStageKey } from "./utils/financingEconomics";
import { PERMISSIONS, isSystemOwnerRole, type Permission } from "./utils/permissions";
import { isCashBalanceApprovalDisabled } from "./utils/saleDebtContainment";
import { requireTenantAuth } from "./utils/tenancy";

const mode = v.union(v.literal("ACTIVE"), v.literal("STOPPED"), v.literal("UNWINDING"), v.literal("FINISHED"));
const stepState = v.union(v.literal("COMPLETE"), v.literal("CURRENT"), v.literal("PENDING"), v.literal("STOPPED"));
const journeyStep = v.union(
  v.literal("APPROVAL"), v.literal("DELIVERY"), v.literal("CLOSING"), v.literal("COLLECTION"),
);
const waitingOn = v.union(
  v.literal("CUSTOMER"), v.literal("APPROVER"), v.literal("ACCOUNTING"), v.literal("HANDOVER_STAFF"),
);
const blocker = v.union(
  v.literal("NOT_APPROVED"), v.literal("ALREADY_HANDED_OVER"), v.literal("DEALER_ECONOMICS_NOT_READY"),
  v.literal("UNSUPPORTED_CURRENCY"), v.literal("APPROVED_AMOUNT_CURRENCY_UNKNOWN"),
  v.literal("DEPOSIT_REQUEST_WAITING"), v.literal("FIRST_PAYMENT_CAPACITY"),
  v.literal("FIRST_PAYMENT_PROOF_MISSING"), v.literal("FIRST_PAYMENT_PROOF_UNAVAILABLE"),
  v.literal("CASH_HANDOVER_BALANCE_UNAPPROVED"), v.literal("HANDOVER_APPROVAL_FIGURES_UNPOSTABLE"),
);
const nowValidator = v.object({
  kind: v.union(v.literal("DO"), v.literal("WAIT"), v.literal("UNKNOWN"), v.literal("NOT_COVERED")),
  action: v.union(v.literal("HAND_OVER"), v.null()),
  /** The handover needs no explanation of why it is the step, and no time it began is recorded. */
  reason: v.null(),
  since: v.null(),
  waitingOn: v.union(waitingOn, v.null()),
});
const decisionValidator = v.object({
  mode,
  journey: v.array(v.object({ step: journeyStep, state: stepState })),
  now: nowValidator,
  blockers: v.array(blocker),
});

type Now = typeof nowValidator.type;
type StepState = typeof stepState.type;

/** The page's steps as groups of rail stages. The close has no rail stage; it is read from the recorded close. */
const STEP_STAGES: Record<"APPROVAL" | "DELIVERY" | "COLLECTION", readonly DealStageKey[]> = {
  APPROVAL: ["APPLICATION", "CREDIT_DECISION", "APPRAISAL", "APPROVED_PURCHASE"],
  DELIVERY: ["DELIVERY_ACTIONS", "HANDOVER"],
  COLLECTION: ["DISBURSEMENT", "SETTLEMENT"],
};

const isDone = (stage: DealStage) => stage.state === "COMPLETE" || stage.state === "NOT_APPLICABLE";

function groupState(stages: DealStage[], keys: readonly DealStageKey[]): StepState {
  const group = stages.filter((stage) => keys.includes(stage.key));
  if (group.every(isDone)) return "COMPLETE";
  if (group.some((stage) => stage.state === "STOPPED")) return "STOPPED";
  return group.some((stage) => stage.state === "CURRENT" || stage.state === "BLOCKED") ? "CURRENT" : "PENDING";
}

function journeyOf(stages: DealStage[], app: Doc<"financeApplications">, stopped: boolean) {
  const closed = app.status === "CLOSED" || app.finalizedSaleId !== undefined;
  const approval = groupState(stages, STEP_STAGES.APPROVAL);
  const delivery = groupState(stages, STEP_STAGES.DELIVERY);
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

const holds = (role: Doc<"roles">, permission: Permission) =>
  isSystemOwnerRole(role) || role.permissions.includes(permission);

/** Whether a person who may not hand over can already learn this refusal through another read today. */
type EvidenceReader = (role: Doc<"roles">) => boolean;
const NOBODY_ELSE: EvidenceReader = () => false;
const WITH_DEAL: EvidenceReader = () => true; // `view:sales`, already required to read this query.
const FIRST_PAYMENT: EvidenceReader = (role) => holds(role, PERMISSIONS.VIEW_FINANCE);
const CLOSING_READINESS: EvidenceReader = (role) =>
  holds(role, PERMISSIONS.VIEW_FINANCE_APPLICATIONS) && mayReadFinanceEconomics(role);

const REFUSALS: Record<HandoverRefusalCode, { waitingOn: typeof waitingOn.type; readBy: EvidenceReader }> = {
  NOT_APPROVED: { waitingOn: "APPROVER", readBy: NOBODY_ELSE },
  ALREADY_HANDED_OVER: { waitingOn: "ACCOUNTING", readBy: NOBODY_ELSE },
  DEALER_ECONOMICS_NOT_READY: { waitingOn: "ACCOUNTING", readBy: NOBODY_ELSE },
  UNSUPPORTED_CURRENCY: { waitingOn: "ACCOUNTING", readBy: NOBODY_ELSE },
  APPROVED_AMOUNT_CURRENCY_UNKNOWN: { waitingOn: "ACCOUNTING", readBy: NOBODY_ELSE },
  DEPOSIT_REQUEST_WAITING: { waitingOn: "APPROVER", readBy: WITH_DEAL },
  FIRST_PAYMENT_CAPACITY: { waitingOn: "ACCOUNTING", readBy: FIRST_PAYMENT },
  FIRST_PAYMENT_PROOF_MISSING: { waitingOn: "CUSTOMER", readBy: FIRST_PAYMENT },
  FIRST_PAYMENT_PROOF_UNAVAILABLE: { waitingOn: "ACCOUNTING", readBy: FIRST_PAYMENT },
  CASH_HANDOVER_BALANCE_UNAPPROVED: { waitingOn: "CUSTOMER", readBy: WITH_DEAL },
  HANDOVER_APPROVAL_FIGURES_UNPOSTABLE: { waitingOn: "ACCOUNTING", readBy: CLOSING_READINESS },
};

/** Every refusal the command's own checks make, the money group only when the deal is fit (as the command orders them). */
async function handoverRefusalCodes(ctx: QueryCtx, orgId: Id<"organizations">, app: Doc<"financeApplications">) {
  const codes: HandoverRefusalCode[] = [];
  for await (const { code } of handoverFitnessRefusals(app)) codes.push(code);
  if (codes.length > 0) return codes;
  for await (const { code } of handoverMoneyRefusals(ctx, { orgId, app, now: Date.now() })) codes.push(code);
  return codes;
}

async function waitingFor(ctx: QueryCtx, app: Doc<"financeApplications">, code: HandoverRefusalCode) {
  // A balance already sent for approval waits on the approver, where approvals are available at all.
  if (code === "CASH_HANDOVER_BALANCE_UNAPPROVED" && !isCashBalanceApprovalDisabled()) {
    const pending = await ctx.db
      .query("cashSaleBalanceApprovals")
      .withIndex("by_org_application_status", (q) =>
        q.eq("orgId", app.orgId).eq("applicationId", app._id).eq("status", "PENDING"))
      .first();
    if (pending) return "APPROVER" as const;
  }
  return REFUSALS[code].waitingOn;
}

async function handoverAnswer(ctx: QueryCtx, app: Doc<"financeApplications">, role: Doc<"roles">) {
  const step = { action: "HAND_OVER" as const, reason: null, since: null };
  const permitted = holds(role, PERMISSIONS.REGISTER_VEHICLE_HANDOVER);
  try {
    const all = await handoverRefusalCodes(ctx, app.orgId, app);
    // A refusal the caller may not read is dropped silently, so that the answer about the readable ones is the same
    // whether it exists or not.
    const blockers = permitted ? all : all.filter((code) => REFUSALS[code].readBy(role));
    const now: Now = blockers.length > 0
      ? { ...step, kind: "WAIT", waitingOn: await waitingFor(ctx, app, blockers[0]) }
      : permitted
        ? { ...step, kind: "DO", waitingOn: null }
        : { ...step, kind: "WAIT", waitingOn: "HANDOVER_STAFF" };
    return { now, blockers };
  } catch (error) {
    console.error(error);
    const now: Now = { ...step, kind: "UNKNOWN", waitingOn: null };
    return { now, blockers: [] };
  }
}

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
    const { role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.VIEW_SALES]);
    const app = await ctx.db.get(args.applicationId);
    if (!app || app.orgId !== args.orgId) return null;

    const { stages, settlementFacts } = await readCockpitWorkflow(ctx, app, await ctx.db.get(app.quoteId), role);
    const unwinding = (await activeDealUnwindFor(ctx, args.orgId, app._id)) !== null;
    const stopped = settlementFacts.saleCancelled || stages.some((stage) => stage.state === "STOPPED");
    const dealMode = unwinding ? "UNWINDING" as const
      : stopped ? "STOPPED" as const
        : stages.every(isDone) ? "FINISHED" as const
          : "ACTIVE" as const;
    const handoverIsLive = dealMode === "ACTIVE" && stages.some(
      (stage) => stage.key === "HANDOVER" && (stage.state === "CURRENT" || stage.state === "BLOCKED"),
    );
    const answer = handoverIsLive
      ? await handoverAnswer(ctx, app, role)
      : {
          now: { kind: "NOT_COVERED", action: null, reason: null, since: null, waitingOn: null } satisfies Now,
          blockers: [],
        };
    return { mode: dealMode, journey: journeyOf(stages, app, stopped), ...answer };
  },
});
