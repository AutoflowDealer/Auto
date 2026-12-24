import type { ClosingReadinessCheckKey } from "@/lib/closingReadinessReasonCodes";
import type { DealCockpitData } from "../DealStagePresentation";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import { fill, type T } from "./dealPageText";
import type { DealDecision, DealDecisionRead } from "./useDealPageDecision";

export type StopCode = DealDecision["blockers"][number];
export type WaitingOn = Extract<DealDecision["now"], { kind: "WAIT" }>["waitingOn"];

/** Where the person can put it right on this page. */
export type Remedy = "CUSTOMER_PAYMENT" | "FINANCE" | "PAPERS";

type Stop = Readonly<{
  text: string;
  remedy?: Remedy;
  /** Closing checks that say the same thing, so it is not said twice. */
  covers?: readonly ClosingReadinessCheckKey[];
}>;

/** Every reason the server can give, in words. A new code does not compile until it has them. */
const STOPS: Record<StopCode, Stop> = {
  NOT_APPROVED: { text: "DealPageStop_NOT_APPROVED" },
  ALREADY_HANDED_OVER: { text: "DealPageStop_ALREADY_HANDED_OVER" },
  DEALER_ECONOMICS_NOT_READY: { text: "DealPageStop_DEALER_ECONOMICS_NOT_READY", remedy: "FINANCE" },
  UNSUPPORTED_CURRENCY: { text: "DealPageStop_UNSUPPORTED_CURRENCY" },
  APPROVED_AMOUNT_CURRENCY_UNKNOWN: { text: "DealPageStop_APPROVED_AMOUNT_CURRENCY_UNKNOWN", remedy: "FINANCE" },
  DEPOSIT_REQUEST_WAITING: { text: "DealPageStop_DEPOSIT_REQUEST_WAITING" },
  FIRST_PAYMENT_CAPACITY: { text: "DealPageStop_FIRST_PAYMENT_CAPACITY", remedy: "FINANCE" },
  FIRST_PAYMENT_PROOF_MISSING: {
    text: "DealPageStop_FIRST_PAYMENT_PROOF_MISSING",
    remedy: "CUSTOMER_PAYMENT",
    covers: ["FIRST_PAYMENT_RECEIVED"],
  },
  FIRST_PAYMENT_PROOF_UNAVAILABLE: {
    text: "DealPageStop_FIRST_PAYMENT_PROOF_UNAVAILABLE",
    remedy: "FINANCE",
    covers: ["FIRST_PAYMENT_RECEIVED"],
  },
  CASH_HANDOVER_BALANCE_UNAPPROVED: {
    text: "DealPageStop_CASH_HANDOVER_BALANCE_UNAPPROVED",
    remedy: "CUSTOMER_PAYMENT",
    covers: ["CUSTOMER_BALANCE_COVERED"],
  },
  HANDOVER_APPROVAL_FIGURES_UNPOSTABLE: {
    text: "DealPageStop_HANDOVER_APPROVAL_FIGURES_UNPOSTABLE",
    remedy: "FINANCE",
  },
  CLOSED_BY_FINALIZING_ONLY: { text: "DealPageStop_CLOSED_BY_FINALIZING_ONLY" },
  TRANSITION_NOT_ALLOWED: { text: "DealPageStop_TRANSITION_NOT_ALLOWED" },
  LEFT_THE_PIPELINE: { text: "DealPageStop_LEFT_THE_PIPELINE" },
  CASH_DEAL_CANNOT_BE_REJECTED: { text: "DealPageStop_CASH_DEAL_CANNOT_BE_REJECTED" },
  OWN_APPLICATION: { text: "DealPageStop_OWN_APPLICATION" },
  VEHICLE_MISSING_OR_DELETED: { text: "DealPageStop_VEHICLE_MISSING_OR_DELETED" },
  REQUIRED_DOCUMENTS_INCOMPLETE: { text: "DealPageStop_REQUIRED_DOCUMENTS_INCOMPLETE", remedy: "PAPERS" },
  VEHICLE_COMMITMENT_AMBIGUOUS: { text: "DealPageStop_VEHICLE_COMMITMENT_AMBIGUOUS" },
};

const TURNS: Record<WaitingOn, string> = {
  CUSTOMER: "DealPageTurnCustomer",
  APPROVER: "DealPageTurnManager",
  ACCOUNTING: "DealPageTurnAccountant",
  HANDOVER_STAFF: "DealPageTurnSales",
  SALES: "DealPageTurnSales",
  REVIEWER: "DealPageTurnManager",
  FINANCE_COMPANY: "DealPageTurnFinancier",
  DOCUMENT_VERIFIER: "DealPageTurnDocumentVerifier",
};
export const waitingTurn = (t: T, waitingOn: WaitingOn) => t(TURNS[waitingOn]);

export const coveredChecks = (codes: readonly StopCode[]): ReadonlySet<string> =>
  new Set(codes.flatMap((code) => STOPS[code].covers ?? []));

export type StopFacts = Readonly<{
  deal: DealCockpitData;
  summary: FinancialSummaryData | undefined;
  money: ((minor: number) => string) | undefined;
  /** Why the closing check gives no verdict, for someone who may read it. */
  closingReason: string | null | undefined;
}>;

/** What we hold of the first payment, when both figures were served. */
function firstPaymentHeld(summary: FinancialSummaryData | undefined) {
  const first = summary?.customerFirstPaymentMinor ?? null;
  const paid = summary?.customerPaidToDealer?.totalMinor;
  return first === null || first <= 0 || paid === undefined ? null : { paid, first };
}

/**
 * The approved figures cannot be posted only because part of the first payment is not recorded with us. An amount above
 * the approved value is the showroom's and needs no review (SCRUM-1229), so the page asks for the payment instead. Only
 * on a deal paid directly to the car's owner, where the whole first payment must be with us (`approvalExcessLeg.ts`).
 */
function waitsForFirstPayment(code: StopCode, { summary, closingReason }: StopFacts): boolean {
  const held = firstPaymentHeld(summary);
  return code === "HANDOVER_APPROVAL_FIGURES_UNPOSTABLE" && closingReason === "EXCESS_FIRST_PAYMENT_UNPROVEN"
    && summary?.supplier.route === "DIRECT_TO_SUPPLIER" && held !== null && held.paid < held.first;
}

export const stopRemedy = (code: StopCode, facts: StopFacts): Remedy | undefined =>
  waitsForFirstPayment(code, facts) ? "CUSTOMER_PAYMENT" : STOPS[code].remedy;

export const stopTurn = (t: T, waitingOn: WaitingOn, first: StopCode | undefined, facts: StopFacts): string =>
  waitingTurn(t, first !== undefined && waitsForFirstPayment(first, facts) ? "CUSTOMER" : waitingOn);

/** A reason in words, with the figures it is about when the server sent all of them to this person. */
export function stopText(t: T, code: StopCode, facts: StopFacts): string {
  const { deal, summary, money } = facts;
  const plain = t(STOPS[code].text);
  const held = firstPaymentHeld(summary);
  const short = waitsForFirstPayment(code, facts);
  if (!money || !held || !(short || code === "FIRST_PAYMENT_PROOF_MISSING")) return plain;
  const amounts = { paid: money(held.paid), first: money(held.first) };
  const excess = short && deal.money && "forward" in deal.money ? deal.money.forward.approvalExcessMinor : 0;
  return excess > 0
    ? fill(t, "DealPageStop_FIRST_PAYMENT_PROOF_MISSING_excess", { ...amounts, excess: money(excess) })
    : fill(t, "DealPageStop_FIRST_PAYMENT_PROOF_MISSING_of", amounts);
}

/**
 * Whether the car may leave. `READY` comes from one place only: the server saying so. A read that failed or has not
 * arrived is `UNCHECKED`, and a deal the server does not answer for is `NOT_COVERED`.
 */
export type HandoverAnswer =
  | Readonly<{ kind: "READY" | "UNKNOWN" | "NOT_COVERED" }>
  | Readonly<{ kind: "UNCHECKED"; because: "LOADING" | "FAILED" }>
  | Readonly<{ kind: "STOPPED"; waitingOn: WaitingOn; stops: readonly StopCode[] }>;

export function handoverAnswer(read: DealDecisionRead | undefined): HandoverAnswer {
  const answer = answerAbout("HAND_OVER", read);
  if (answer.kind !== "ANSWERED") return answer;
  const { now, blockers } = answer;
  if (now.kind === "UNKNOWN") return { kind: "UNKNOWN" };
  if (now.kind === "WAIT") return { kind: "STOPPED", waitingOn: now.waitingOn, stops: blockers };
  // The two halves of one answer disagree: do not call it ready.
  return blockers.length > 0 ? { kind: "UNKNOWN" } : { kind: "READY" };
}

/** Who has the delivery papers. `DO` is this person, and comes from the server alone, as `READY` does above. */
export type PapersAnswer =
  | Readonly<{ kind: "DO" | "UNKNOWN" }>
  | NoAnswer
  | Readonly<{ kind: "WAIT"; waitingOn: WaitingOn }>
  /** The handover is recorded and the server's next step is the close, which a missing paper still holds. */
  | Readonly<{ kind: "CLOSE_HELD"; waitingOn: WaitingOn; offerPapers: boolean }>
  | Readonly<{ kind: "CLOSE_UNKNOWN" }>;

export function papersAnswer(read: DealDecisionRead | undefined): PapersAnswer {
  const close = answerAbout("CLOSE", read);
  if (close.kind === "ANSWERED") {
    const { now } = close;
    if (now.kind === "UNKNOWN") return { kind: "CLOSE_UNKNOWN" };
    if (now.kind === "WAIT") {
      const offerPapers = close.also.includes("COMPLETE_PAPERS");
      return { kind: "CLOSE_HELD", waitingOn: now.waitingOn, offerPapers };
    }
  }
  const answer = answerAbout("COMPLETE_PAPERS", read);
  if (answer.kind !== "ANSWERED") return answer;
  const { now } = answer;
  return now.kind === "WAIT" ? { kind: "WAIT", waitingOn: now.waitingOn } : { kind: now.kind };
}

type Now = Exclude<DealDecision["now"], { kind: "NOT_COVERED" }>;
type NoAnswer = Readonly<{ kind: "NOT_COVERED" }> | Readonly<{ kind: "UNCHECKED"; because: "LOADING" | "FAILED" }>;

/** What the server said about one action, or why it said nothing about it. */
function answerAbout(
  action: Now["action"],
  read: DealDecisionRead | undefined,
):
  | NoAnswer
  | Readonly<{ kind: "ANSWERED"; now: Now; blockers: DealDecision["blockers"]; also: DealDecision["also"] }> {
  if (!read) return { kind: "NOT_COVERED" };
  if (read.state !== "ANSWERED") return { kind: "UNCHECKED", because: read.state };
  if (!read.decision) return { kind: "NOT_COVERED" };
  const { mode, now, blockers, also } = read.decision;
  if (mode !== "ACTIVE" || now.kind === "NOT_COVERED" || now.action !== action) return { kind: "NOT_COVERED" };
  return { kind: "ANSWERED", now, blockers, also };
}
