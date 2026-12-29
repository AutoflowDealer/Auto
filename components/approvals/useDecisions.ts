import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { PaymentMethod } from "@/components/payments/PaymentMethodSelect";
import {
  EMPTY_OWNERSHIP_DRAFT,
  type OwnershipDecision,
  type OwnershipDraft,
} from "@/components/vehicles/ApprovalOwnershipChooser";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { getCodedErrorMessage, getErrorMessage, isConvexError } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { canRefuse, keyOf, type Decision, type OrgId, type Request } from "./approvalItems";
/** What someone has typed or chosen for one answer. It outlives the dialog, so closing it loses nothing. */
export type Draft = Readonly<{
  note: string;
  method?: PaymentMethod;
  bank?: Id<"bankAccounts">;
  ownership: OwnershipDraft;
}>;
const EMPTY: Draft = { note: "", ownership: EMPTY_OWNERSHIP_DRAFT };

export type Answer = Readonly<{
  note: string;
  method?: PaymentMethod;
  bankAccountId?: Id<"bankAccounts">;
  ownership?: OwnershipDecision;
  reviewedIntake?: true;
}>;
/** `gone`: the request no longer waits, so it left the list and nothing more can be answered. */
export type Outcome = { saved: true } | { saved: false; why: string; gone: boolean };
/**
 * An answer that was sent. `unknown` once it failed without a refusal: it may or may not have arrived, so the
 * same answer, with the same inputs and retry key, is the only one that may follow it.
 */
export type Sent = Readonly<{ item: Request; status: Decision; answer: Answer; unknown: boolean }>;
export type Receipt = Readonly<{ item: Request; status: Decision; at: number; note?: string }>;

const NOT_PENDING = /_NOT_PENDING$/;
const DECIDED = /already (been )?(resolved|confirmed|approved|rejected|withdrawn|cancelled)|was withdrawn|^((approval|deposit) )?request not found/i;
const DECLARED_AGAIN = /declaration is missing or changed/i;
const NOT_YOURS = /independent approver/i;

/** The server's refusal in the person's own words, and whether the request is still there to be answered. */
export function refusalOf(error: unknown, t: (key: string) => string): Extract<Outcome, { saved: false }> {
  const code: unknown = isConvexError(error) ? (error.data as { code?: unknown } | null | undefined)?.code : undefined;
  const coded = getCodedErrorMessage(error, t);
  if (typeof code === "string" && NOT_PENDING.test(code)) return { saved: false, gone: true, why: t("ApvSettled") };
  if (coded !== null) return { saved: false, gone: false, why: coded };
  // Only what the server meant to say is repeated; anything else is not for the screen.
  const said = isConvexError(error) ? getErrorMessage(error) : "";
  if (DECIDED.test(said)) return { saved: false, gone: true, why: t("ApvSettled") };
  if (DECLARED_AGAIN.test(said)) return { saved: false, gone: true, why: t("ApvChangedSince") };
  if (NOT_YOURS.test(said)) return { saved: false, gone: false, why: t("ApvOwnRefused") };
  const speaks = said !== "" && said !== getErrorMessage(null) && !said.startsWith("Forbidden");
  return { saved: false, gone: false, why: speaks ? interpolate(t("ApvServerSays"), { why: `\u2068${said}\u2069` }) : t("ApvNotSaved") };
}

/**
 * Every decision, each through its own kind's mutation. It is called above anything that reloads, so
 * retry keys and typed text survive a refetch and a move from one request to another and back.
 */
export function useDecisions(orgId: OrgId, t: (key: string) => string) {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [receipts, setReceipts] = useState<readonly Receipt[]>([]);
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});
  const [sent, setSent] = useState<Readonly<Record<string, Sent | undefined>>>({});
  const mark = (key: string, now: Sent | undefined) => setSent((all) => ({ ...all, [key]: now }));
  const busy = useRef(false);
  const command = useCommandIdentity();
  const respondToApproval = useMutation(api.approvals.respondToApproval);
  const confirmNoCosts = useMutation(api.cashDealCloseout.confirmNoCosts);
  const confirmDeposit = useMutation(api.depositRequests.confirm);
  const rejectDeposit = useMutation(api.depositRequests.reject);
  const respondToRefund = useMutation(api.retainedCreditRefunds.respondToRetainedCreditRefund);
  const decideBalance = useMutation(api.cashSaleBalanceApprovals.decideBalanceApproval);
  const resolveEdit = useMutation(api.vehicleEdits.resolve);
  const resolveStatus = useMutation(api.vehicleRequests.resolve);
  const respondToCollection = useMutation(api.collections.respondToApproval);

  async function send(item: Request, status: Decision, answer: Answer): Promise<boolean> {
    const note = answer.note.trim();
    switch (item.kind) {
      case "PROFIT":
        await respondToApproval({ orgId, requestId: item.id as Id<"profitApprovalRequests">, status });
        return true;
      case "NO_COSTS": {
        const { applicationId, declarationVersion: expectedVersion } = item;
        if (!applicationId || expectedVersion === undefined || !Number.isSafeInteger(expectedVersion)) return false;
        await confirmNoCosts({ orgId, applicationId, expectedVersion });
        return true;
      }
      case "DEPOSIT": {
        const requestId = item.id as Id<"depositRequests">;
        if (status === "REJECTED") {
          if (!note) return false;
          await rejectDeposit({ orgId, requestId, reason: note });
          return true;
        }
        const { method, bankAccountId } = answer;
        const { amount } = item;
        if (!method || amount === undefined) return false;
        const intent = `confirm-deposit-request:${requestId}:${amount}:${method}:${bankAccountId ?? ""}`;
        await confirmDeposit({ orgId, requestId, amount, method, bankAccountId, idempotencyKey: command.for(intent) });
        command.retire(intent);
        return true;
      }
      case "REFUND": {
        const requestId = item.id as Id<"retainedCreditRefundRequests">;
        const intent = `retained-refund-decide:${requestId}:${status}`;
        await respondToRefund({ orgId, requestId, status, idempotencyKey: command.for(intent) });
        command.retire(intent);
        return true;
      }
      case "CASH_BALANCE": {
        if (status === "REJECTED" && !note) return false;
        const approvalId = item.id as Id<"cashSaleBalanceApprovals">;
        const intent = `cash-balance-decide:${approvalId}:${status}`;
        try {
          await decideBalance({ orgId, approvalId, status, decisionNotes: note || undefined, idempotencyKey: command.for(intent) });
        } catch (error) {
          // A refusal is an answer, so the next attempt is a new one.
          if (isConvexError(error)) command.retire(intent);
          throw error;
        }
        command.retire(intent);
        return true;
      }
      case "VEHICLE_EDIT": {
        const requestId = item.id as Id<"vehicleEdits">;
        const { ownership, reviewedIntake } = answer;
        // Two calls, not a spread: the contract check reads each call's arguments.
        if (ownership) await resolveEdit({ orgId, requestId, status, ownership, reviewedIntake });
        else await resolveEdit({ orgId, requestId, status, reviewedIntake });
        return true;
      }
      case "VEHICLE_STATUS":
        await resolveStatus({ orgId, requestId: item.id as Id<"vehicleStatusRequests">, status });
        return true;
      case "COLLECTION": {
        const requestId = item.id as Id<"collectionApprovalRequests">;
        const intent = `collection-approval:${requestId}:${status}`;
        await respondToCollection({ orgId, requestId, status, idempotencyKey: command.for(intent) });
        command.retire(intent);
        return true;
      }
      default:
        return false;
    }
  }

  /** Sends the answer; while an earlier one is not known, sends that one again instead, whatever it is given. */
  async function decide(live: Request, wanted: Decision, given: Answer): Promise<Outcome> {
    const key = keyOf(live);
    const now: Sent = sent[key] ?? { item: live, status: wanted, answer: given, unknown: false };
    const { item, status, answer } = now;
    const allowed =
      !busy.current &&
      (now.unknown || (!live.waitsForOther && (status === "APPROVED" ? !live.approvalBlocked : canRefuse(live.kind))));
    if (!allowed) return { saved: false, gone: false, why: t("ApvNotSaved") };
    busy.current = true;
    mark(key, now);
    try {
      if (!(await send(item, status, answer))) {
        mark(key, undefined);
        return { saved: false, gone: false, why: t("ApvNotSaved") };
      }
      const note = item.kind === "CASH_BALANCE" || (item.kind === "DEPOSIT" && status === "REJECTED") ? answer.note.trim() : "";
      setReceipts((all) => [{ item, status, at: Date.now(), note: note || undefined }, ...all]);
      setHidden((all) => new Set(all).add(key));
      return { saved: true };
    } catch (error) {
      const refusal = refusalOf(error, t);
      mark(key, isConvexError(error) ? undefined : { ...now, unknown: true });
      if (refusal.gone) setHidden((all) => new Set(all).add(key));
      return refusal;
    } finally {
      busy.current = false;
    }
  }

  return {
    hidden,
    receipts,
    decide,
    /** The answer that is on its way or was not heard of again; none once the server refused it. */
    sentFor: (item: Request) => sent[keyOf(item)],
    draftOf: (item: Request, status: Decision): Draft => drafts[`${keyOf(item)}:${status}`] ?? EMPTY,
    setDraft: (item: Request, status: Decision, change: Partial<Draft>) =>
      !sent[keyOf(item)] &&
      setDrafts((all) => {
        const place = `${keyOf(item)}:${status}`;
        return { ...all, [place]: { ...(all[place] ?? EMPTY), ...change } };
      }),
  };
}
export type Decisions = ReturnType<typeof useDecisions>;
