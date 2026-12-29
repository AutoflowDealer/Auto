/**
 * The same synthetic dealership (../../cash/__fixtures__/cashServer) with two costs paid in advance. Test-only. It loads
 * no component, for the reason given there.
 */
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { convexReact, server, usualDay } from "../../cash/__fixtures__/cashServer";
import type { Books, Request, Schedule } from "../usePrepaidReads";

export { ACCOUNTANT, askedFor, BOOKKEEPER, LOOKS_ONLY, NOW, sentTo, server } from "../../cash/__fixtures__/cashServer";

export const COSTS = "prepaidExpenses:listSchedules";
export const REQUESTS = "prepaidExpenses:listPendingCorrectionRequests";
export const COMPARED = "accountingReports:prepaidExpensesReconciliation";
export const FAILURES = "prepaidExpenses:listOpenFailures";
export const CORRECTIONS = "prepaidExpenses:listCorrections";
export const MOST_TAX = "prepaidExpenses:getRemainingRefundableTaxMinor";
export const REFUND_BANKS = "prepaidExpenses:listRefundBankOptions";
export const RECLASS = "openingPrepaidReclassification:prepaidReclassificationStatus";
export const RUN = "prepaidExpenses:runAmortizationNow";
export const RETRY = "prepaidExpenses:retryAmortizationFailure";
export const REDRIVE = "prepaidExpenses:redriveScheduleEvents";
export const CORRECT = "prepaidExpenses:correctSchedule";
export const APPROVE = "prepaidExpenses:approveCorrectionRequest";
export const REJECT = "prepaidExpenses:rejectCorrectionRequest";

const costId = (id: string) => id as Id<"prepaidExpenseSchedules">;
/**
 * A cost as listSchedulesHandler returns it (convex/utils/prepaidExpenses/scheduleReads.ts:68): it works out the same
 * fields from the same others, so a sample cannot say what the server never does.
 */
export function cost({ sourceKind = "EXPENSE", ...more }: Partial<Schedule> = {}): Schedule {
  const known = sourceKind !== "UNAVAILABLE";
  const row = {
    _id: costId("cost-1"), expenseTitle: "Showroom insurance", expenseVendor: "Sample Insurance", currency: "JOD", totalMinor: 1_200_000,
    recognizedMinor: 700_000, pendingMinor: 0, failedMinor: 0, pendingCorrectionMinor: 0, failedCorrectionMinor: 0, openFailureCount: 0,
    termMonths: 12, monthsRecognized: 7, startYearMonth: "2026-06", lastRecognizedYearMonth: "2026-12", status: "ACTIVE" as const,
    createdAt: NOW_CREATED, ...more,
  };
  return {
    postedMinor: row.recognizedMinor - row.pendingMinor - row.failedMinor,
    monthsRemaining: Math.max(row.termMonths - row.monthsRecognized, 0),
    ...row,
    sourceKind,
    sourceTitle: known ? row.expenseTitle : null,
    correctionAllowed: sourceKind === "EXPENSE",
    remainingMinor: known ? Math.max(row.totalMinor - row.recognizedMinor, 0) : null,
    dueMinor: known ? (more.dueMinor ?? row.recognizedMinor) : null,
  } as Schedule;
}
const NOW_CREATED = Date.UTC(2026, 5, 3, 9);
export const SECOND_COST = costId("cost-2");
export const subscription = (more: Partial<Schedule> = {}) => cost({
  _id: SECOND_COST, expenseTitle: "System subscription", expenseVendor: "Sample Software", totalMinor: 600_000, recognizedMinor: 300_000,
  termMonths: 6, monthsRecognized: 3, startYearMonth: "2026-10", ...more,
});
/** Its fields are those of a pending request, with the names that listPendingCorrectionRequestsHandler adds. */
export const request = (more: Partial<Request> = {}): Request => ({
  _id: "request-1", _creationTime: 0, orgId: "org-a", scheduleId: "cost-1", refundMinor: 0, writeOffMinor: 150_000, newTermMonths: 12,
  reason: "We moved out", status: "PENDING", requestedBy: "someone", requestedByName: "Sample Accountant", expenseTitle: "Showroom insurance",
  currency: "JOD", createdAt: Date.UTC(2026, 11, 22, 9), ...more,
}) as Request;
/** Both sides of one currency (convex/accountingReports.ts, prepaidExpensesReconciliation). */
export function compared(here: number, books = here, byHand = 0): Books {
  const discrepancyMinor = books - here;
  const residualMinor = discrepancyMinor - byHand;
  const isReconciled = residualMinor === 0;
  return {
    currencies: ["JOD"], isReconciled,
    byCurrency: { JOD: { subledgerBalanceMinor: here, glBalanceMinor: books, manualMinor: byHand, discrepancyMinor, residualMinor, isReconciled } },
  } as unknown as Books;
}
type Correction = FunctionReturnType<typeof api.prepaidExpenses.listCorrections>[number];
export const correction = (more: Partial<Correction> = {}): Correction => ({
  _id: "correction-1", _creationTime: 0, orgId: "org-a", scheduleId: "cost-1", refundMinor: 120_000, refundTaxMinor: 19_200, writeOffMinor: 0,
  previousTermMonths: 14, newTermMonths: 12, reason: "Two months were returned", reference: "Slip 41", createdAt: Date.UTC(2026, 10, 9, 9), ...more,
}) as Correction;
type Failure = FunctionReturnType<typeof api.prepaidExpenses.listOpenFailures>[number];
/** One record for each try that failed, the newest first. */
export const failure = (id: string, yearMonth: string, reason: string): Failure =>
  ({ _id: id, yearMonth, errorMessage: `Recognition blocked (${reason}).` }) as Failure;

type Result = FunctionReturnType<typeof api.prepaidExpenses.runAmortizationNow>;
export const counted = (more: Partial<Result> = {}): Result => ({ posted: [], blocked: [], failed: [], upToDateCount: 0, scheduleCount: 2, ...more }) as Result;

/** Whether the person looking owns the dealership, and what each command answers. */
export const people = { owner: false };
export const does: Record<string, unknown> = {};

type Args = Record<string, unknown>;
export async function prepaidReact() {
  const { getFunctionName } = await import("convex/server");
  const base = await convexReact();
  return {
    ...base,
    useQuery: (ref: never, args: Args | "skip") => {
      const answered = base.useQuery(ref, args);
      return getFunctionName(ref) === "memberships:getMyMembership" && args !== "skip" ? { ...(answered as object), isSystemOwnerRole: people.owner } : answered;
    },
    useAction: base.useMutation,
  };
}

/** Two costs counted up to today, and nothing that waits. */
export function calmDay() {
  usualDay();
  people.owner = false;
  Object.assign(does, {
    [RUN]: counted({ upToDateCount: 2 }),
    [RETRY]: { monthsPosted: 1 },
    [REDRIVE]: { scheduled: 1, revived: 1, alreadyInFlight: 0 },
    [CORRECT]: { status: "APPLIED", correctionId: "correction-2", requestId: null },
  });
  server.command.mockImplementation(async (name) => does[name] ?? null);
  Object.assign(server.answers, {
    [COSTS]: [cost(), subscription()],
    [REQUESTS]: [],
    [COMPARED]: compared(800_000),
    [FAILURES]: [],
    [CORRECTIONS]: [],
    [MOST_TAX]: 80_000,
    [REFUND_BANKS]: { banks: [{ _id: "bank-main", name: "Main account", currency: "JOD" }], truncated: false },
    [RECLASS]: { eligible: true, pending: null, approved: null, blockedReason: null },
  });
}
