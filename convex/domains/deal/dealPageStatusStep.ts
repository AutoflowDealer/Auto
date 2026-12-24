/**
 * SCRUM-1206: what the deal page offers on a deal before approval, where the steps are the ones
 * `applications.updateStatus` moves. An action is offered if and only if that command accepts it from this person, so
 * permissions, order and refusals here are the command's own. The papers beside them are the document commands'
 * (`dealPagePapers.ts`).
 */
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { PERMISSIONS, isSystemOwnerRole, type Permission } from "../../utils/permissions";
import type { TenantAuthContext } from "../../utils/tenancy";
import { offersPapers } from "./dealPagePapers";
import {
  approvalRefusals,
  rejectionRefusals,
  transitionRefusals,
  type StatusRefusal,
  type StatusRefusalCode,
} from "./statusRefusals";

/** What the page may offer beside the step. */
export const otherAction = v.union(v.literal("REJECT"), v.literal("COMPLETE_PAPERS"));
type OtherAction = typeof otherAction.type;

/** The step each status waits for. Sending back from review is deliberately not offered (see the ADR). */
const STEPS = {
  DRAFT: { action: "SEND", target: "PENDING_DOCS", needs: [], next: "SALES" },
  PENDING_DOCS: {
    action: "START_REVIEW", target: "UNDER_REVIEW", needs: [PERMISSIONS.REVIEW_FINANCE_APPLICATION], next: "REVIEWER",
  },
  UNDER_REVIEW: {
    action: "APPROVE", target: "APPROVED", needs: [PERMISSIONS.APPROVE_FINANCE_APPLICATION], next: "APPROVER",
  },
} as const;

export type BeforeApproval = keyof typeof STEPS;
export const isBeforeApproval = (status: Doc<"financeApplications">["status"]): status is BeforeApproval =>
  status in STEPS;

type StatusAction = (typeof STEPS)[BeforeApproval]["action"];
type StatusWaitingOn = "SALES" | "REVIEWER" | "APPROVER" | "FINANCE_COMPANY" | "CUSTOMER" | "ACCOUNTING";
type StatusNow =
  | { kind: "DO"; action: StatusAction; waitingOn?: "FINANCE_COMPANY" }
  | { kind: "WAIT"; action: StatusAction; waitingOn: StatusWaitingOn; since: null }
  | { kind: "UNKNOWN"; action: StatusAction };
type StatusAnswer = { now: StatusNow; blockers: StatusRefusalCode[] };

// The command cannot make the transition refusals on these steps. They are listed because the code type is the
// generators' own.
const BLOCKED_ON: Record<StatusRefusalCode, StatusWaitingOn> = {
  CLOSED_BY_FINALIZING_ONLY: "ACCOUNTING",
  TRANSITION_NOT_ALLOWED: "ACCOUNTING",
  LEFT_THE_PIPELINE: "ACCOUNTING",
  CASH_DEAL_CANNOT_BE_REJECTED: "ACCOUNTING",
  DEPOSIT_REQUEST_WAITING: "APPROVER",
  VEHICLE_COMMITMENT_AMBIGUOUS: "ACCOUNTING",
  OWN_APPLICATION: "APPROVER",
  VEHICLE_MISSING_OR_DELETED: "SALES",
  REQUIRED_DOCUMENTS_INCOMPLETE: "CUSTOMER",
};

export type StatusViewer = {
  app: Doc<"financeApplications">;
  actor: TenantAuthContext;
  cash: boolean;
};

/** The finance applications view, which the command asks of every caller, and then what the step itself asks. */
const may = (role: Doc<"roles">, needs: readonly Permission[]) =>
  isSystemOwnerRole(role) ||
  [PERMISSIONS.VIEW_FINANCE_APPLICATIONS, ...needs].every((permission) => role.permissions.includes(permission));

async function* stepCommandRefusals(
  ctx: QueryCtx,
  viewer: StatusViewer,
  target: (typeof STEPS)[BeforeApproval]["target"],
): AsyncGenerator<StatusRefusal> {
  yield* transitionRefusals(viewer.app, target);
  if (target === "APPROVED") yield* approvalRefusals(ctx, viewer);
}

async function stepAnswer(ctx: QueryCtx, viewer: StatusViewer, status: BeforeApproval): Promise<StatusAnswer> {
  const { action, target, needs, next } = STEPS[status];
  // A financed deal under review is decided by the finance company; a person who may approve records its answer.
  const lenderDecides = target === "APPROVED" && !viewer.cash;
  // Someone without the permission gets one fixed answer and nothing is evaluated for them.
  if (!may(viewer.actor.role, needs)) {
    const waitingOn = lenderDecides ? "FINANCE_COMPANY" as const : next;
    return { now: { kind: "WAIT", action, waitingOn, since: null }, blockers: [] };
  }
  try {
    const blockers: StatusRefusalCode[] = [];
    for await (const { code } of stepCommandRefusals(ctx, viewer, target)) blockers.push(code);
    if (blockers.length > 0) {
      return { now: { kind: "WAIT", action, waitingOn: BLOCKED_ON[blockers[0]], since: null }, blockers };
    }
    const now: StatusNow = { kind: "DO", action, ...(lenderDecides ? { waitingOn: "FINANCE_COMPANY" as const } : {}) };
    return { now, blockers };
  } catch (error) {
    console.error(error);
    return { now: { kind: "UNKNOWN", action }, blockers: [] };
  }
}

async function* rejectCommandRefusals(ctx: QueryCtx, app: Doc<"financeApplications">): AsyncGenerator<StatusRefusal> {
  yield* transitionRefusals(app, "REJECTED");
  yield* rejectionRefusals(ctx, app);
}

/**
 * What else this person can do now. A refused action is left out without a reason, and so is one whose evidence cannot be
 * read: the step beside it was read and stands.
 */
async function otherActions(ctx: QueryCtx, { app, actor }: StatusViewer): Promise<"REJECT"[]> {
  if (app.status !== "PENDING_DOCS" && app.status !== "UNDER_REVIEW") return [];
  if (!may(actor.role, [PERMISSIONS.REVIEW_FINANCE_APPLICATION])) return [];
  try {
    const first = await rejectCommandRefusals(ctx, app).next();
    return first.done ? ["REJECT"] : [];
  } catch (error) {
    console.error(error);
    return [];
  }
}

export async function statusStepAnswer(ctx: QueryCtx, viewer: StatusViewer, status: BeforeApproval) {
  const answer = await stepAnswer(ctx, viewer, status);
  const also: OtherAction[] = await otherActions(ctx, viewer);
  // A cash deal owes no papers, so they are not read for one.
  if (!viewer.cash && (await offersPapers(ctx, viewer.app, viewer.actor.role))) also.push("COMPLETE_PAPERS");
  return { ...answer, also };
}
