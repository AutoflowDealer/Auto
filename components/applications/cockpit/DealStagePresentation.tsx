import type { api } from "@/convex/_generated/api";

/**
 * The workflow enum is not user-facing copy. Rendered raw, the badge said
 * "APPROVED" and the timeline said "PENDING_DOCS" on an otherwise fully Arabic
 * screen — visible the moment it was rendered, and invisible to every test.
 */
const STATUS_LABEL: Record<string, string> = {
  /** CASH only — `sales.status`, a different enum from the application's. */
  PENDING: "SaleStatusPending",
  COMPLETED: "SaleStatusCompleted",
  DRAFT: "Draft",
  PENDING_DOCS: "PendingDocs",
  UNDER_REVIEW: "UnderReview",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
};

export function dealStatusLabelKey(status: string): string {
  return STATUS_LABEL[status] ?? status;
}

/**
 * The status badge's words. Every application is created PENDING_DOCS, so on a
 * deal the server proved needs no document (DELIVERY_ACTIONS NOT_APPLICABLE) it
 * read "pending documents" for documents that do not exist (SCRUM-629 F-08).
 * Display only: the stored status and its transitions are unchanged.
 */
export function dealStatusBadgeKey(
  status: string,
  stages: ReadonlyArray<Readonly<{ key: string; state: string }>>
): string {
  if (
    status === "PENDING_DOCS" &&
    stages.some((stage) => stage.key === "DELIVERY_ACTIONS" && stage.state === "NOT_APPLICABLE")
  ) {
    return "AppStatusSubmitted";
  }
  return dealStatusLabelKey(status);
}

/**
 * The cockpit's server-shaped read model, whichever query produced it.
 *
 * Pinned to the queries' return types rather than transcribed, so a field the
 * server adds or renames reaches the screen through the compiler. Defined here,
 * beside the stage presentation, because the stage STATE below is derived from
 * it: the rail and the focus row must read the same union the server emits.
 */
export type DealCockpitData =
  | NonNullable<(typeof api.dealWorkspace.financedDealCockpit)["_returnType"]>
  | NonNullable<(typeof api.sales.dealCockpit)["_returnType"]>;

/**
 * A stage's state, exactly as the server classifies it — inferred from the
 * read model, never restated here. `DealCockpit` and `DealStageRail` used to
 * carry their own copies of this union and their own `default:` branches; a
 * state the server added would have compiled cleanly and painted as PENDING in
 * one and as "something neutral" in the other. Every table below is a
 * `Record<DealStageState, …>`: a new server state is a compile error at each
 * of them until somebody decides how it looks and what it is called.
 */
export type DealStageState = DealCockpitData["stages"][number]["state"];

/** The i18n key that states each state to assistive technology. */
export const STAGE_STATE_KEY: Record<DealStageState, string> = {
  COMPLETE: "StageStateComplete",
  CURRENT: "StageStateCurrent",
  BLOCKED: "StageStateBlocked",
  PENDING: "StageStatePending",
  STOPPED: "StageStateStopped",
  NOT_APPLICABLE: "StageStateNotApplicable",
};

const LIVE_STAGE_STATE: Record<DealStageState, boolean> = {
  CURRENT: true,
  BLOCKED: true,
  COMPLETE: false,
  PENDING: false,
  STOPPED: false,
  NOT_APPLICABLE: false,
};

/**
 * Whether the stage is over for the purpose of "is this deal finished".
 * NOT_APPLICABLE counts: a stage the server PROVED will never happen is not
 * outstanding work, so it must not hold a finished deal on the full rail. It is
 * still not COMPLETE, and nothing that reads recorded evidence may treat it as
 * such.
 */
export function isFinishedStageState(state: DealStageState): boolean {
  return state === "COMPLETE" || state === "NOT_APPLICABLE";
}

/** Whether the state is the one the deal is ON — the node the eye must land on. */
export function isLiveStageState(state: DealStageState): boolean {
  return LIVE_STAGE_STATE[state];
}

/**
 * Each stage's i18n key. One map for every screen that names a stage — the
 * deal page and the Deals list's current-step column — so a step is never
 * called two things.
 */
export const STAGE_LABEL_KEY: Record<string, string> = {
  /** CASH only — the cash rail's anchor stage. */
  SALE_AGREED: "StageSaleAgreed",
  APPLICATION: "StageApplication",
  CREDIT_DECISION: "StageCreditDecision",
  APPRAISAL: "StageAppraisal",
  GAP_RESOLUTION: "StageGapResolution",
  APPROVED_PURCHASE: "StageApprovedPurchase",
  DELIVERY_ACTIONS: "StageDeliveryActions",
  /**
   * The stage the backend already emits and this build is the first to name.
   *
   * Until now the map had no entry, so the rail fell through to `t(rawKey)` —
   * covered only by a transitional dictionary entry under the raw key. This
   * entry is what makes that crutch unnecessary going forward; it is
   * deliberately NOT the signal to delete it — see the note on `DISBURSEMENT`
   * in `lib/i18n/domains/sales.ts`.
   */
  DISBURSEMENT: "StageDisbursement",
  HANDOVER: "StageHandover",
  SETTLEMENT: "StageSettlement",
};
