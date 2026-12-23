import type { DealCockpitData, DealStageState } from "../DealStagePresentation";
import { isFinishedStageState, isLiveStageState } from "../DealStagePresentation";
import { isCashDealRail } from "../cashDealRail";

export type JourneyStepKey = "APPROVAL" | "DELIVERY" | "CLOSING" | "COLLECTION";
export type JourneyStepState = "DONE" | "NOW" | "LATER" | "STOPPED" | "NEVER";
export type JourneyStep = Readonly<{ key: JourneyStepKey; state: JourneyStepState }>;

/** The same grouping as `convex/dealPage.ts`. The close has no rail stage: it is read from the deal's status. */
const STEP_STAGES: Record<Exclude<JourneyStepKey, "CLOSING">, readonly string[]> = {
  APPROVAL: ["SALE_AGREED", "APPLICATION", "CREDIT_DECISION", "APPRAISAL", "GAP_RESOLUTION", "APPROVED_PURCHASE"],
  DELIVERY: ["DELIVERY_ACTIONS", "HANDOVER"],
  COLLECTION: ["DISBURSEMENT", "SETTLEMENT"],
};
const CLOSED_STATUSES: ReadonlySet<string> = new Set(["CLOSED", "COMPLETED"]);
const BEFORE_APPROVAL: ReadonlySet<string> = new Set(["DRAFT", "PENDING_DOCS", "UNDER_REVIEW"]);

type Stage = Readonly<{ key: string; state: DealStageState }>;

function groupState(stages: readonly Stage[], keys: readonly string[]): JourneyStepState {
  const group = stages.filter((stage) => keys.includes(stage.key));
  if (group.every((stage) => isFinishedStageState(stage.state))) return "DONE";
  if (group.some((stage) => stage.state === "STOPPED")) return "STOPPED";
  return group.some((stage) => isLiveStageState(stage.state)) ? "NOW" : "LATER";
}

/** What a cash or financed deal of this payload is called on this page. */
export function isCashDeal(deal: Pick<DealCockpitData, "dealKind" | "stages">): boolean {
  return deal.dealKind === "CASH" || isCashDealRail(deal.stages);
}

export function isDealClosed(deal: Pick<DealCockpitData, "status">): boolean {
  return CLOSED_STATUSES.has(deal.status);
}

export function isAwaitingApproval(deal: Pick<DealCockpitData, "status">): boolean {
  return BEFORE_APPROVAL.has(deal.status);
}

/**
 * The deal's steps, from the server's stages. Whatever follows a stop will not happen. A cash deal is paid before the
 * car leaves, so it has a collection step only when something is still owed after the close.
 */
export function dealJourney(deal: Pick<DealCockpitData, "dealKind" | "stages" | "status">): JourneyStep[] {
  const { stages } = deal;
  const closed = isDealClosed(deal);
  // A cash deal's rail has no approval stage, so before approval it already points at the handover.
  const cashAwaitingApproval = isCashDealRail(stages) && isAwaitingApproval(deal);
  const approval = cashAwaitingApproval ? "NOW" : groupState(stages, STEP_STAGES.APPROVAL);
  const delivery = cashAwaitingApproval ? "LATER" : groupState(stages, STEP_STAGES.DELIVERY);
  const collection = groupState(stages, STEP_STAGES.COLLECTION);
  const stopped = stages.some((stage) => stage.state === "STOPPED");
  let closing: JourneyStepState = "LATER";
  if (closed) closing = "DONE";
  else if (stopped) closing = "STOPPED";
  else if (approval === "DONE" && delivery === "DONE") closing = "NOW";
  const steps: JourneyStep[] = [
    { key: "APPROVAL", state: approval },
    { key: "DELIVERY", state: delivery },
    { key: "CLOSING", state: closing },
    // The rail makes settlement live after the handover; nothing is collected on a deal that has not closed.
    { key: "COLLECTION", state: !closed && collection === "NOW" ? "LATER" : collection },
  ];
  if (isCashDeal(deal) && !(closed && collection === "NOW")) steps.pop();
  const stoppedAt = steps.findIndex((step) => step.state === "STOPPED");
  if (stoppedAt === -1) return steps;
  return steps.map((step, index) => (index > stoppedAt ? { ...step, state: "NEVER" } : step));
}
