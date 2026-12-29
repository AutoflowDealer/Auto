/**
 * A synthetic dealership with partners, on the server of the cash pages' fixture. Test-only, and it loads no component:
 * see cashServer.ts.
 */
import type { FunctionReturnType } from "convex/server";
import { vi } from "vitest";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { managementInstallments } from "@/convex/utils/openingManagementSchedule";
import { convexReact as cashReact, december, forget, MAIN, NOW, server, usualDay as usualCashDay } from "../../cash/__fixtures__/cashServer";

export type Row = FunctionReturnType<typeof api.partnerEquity.list>["page"][number];
export type Tx = FunctionReturnType<typeof api.partnerEquity.listTransactions>[number];
export type Plan = FunctionReturnType<typeof api.openingManagementSettlement.list>[number];
export type Report = FunctionReturnType<typeof api.openingManagementSettlement.report>;

export const PARTNERS = "partnerEquity:list";
export const HISTORY = "partnerEquity:listTransactions";
export const BANKS = "partnerEquity:listBankOptions";
export const RECORD = "partnerEquity:recordEquityMovement";
export const ADD = "partnerEquity:add";
export const CONTEXT = "openingManagementSettlement:context";
export const PLANS = "openingManagementSettlement:list";
export const REPORT = "openingManagementSettlement:report";
export const DRAFT = "openingManagementSettlement:draftFromObservation";
export const APPROVE = "openingManagementSettlement:approve";
export const REFUSE = "openingManagementSettlement:reject";

export const SAMI = "partner-sami" as Id<"partnerEquity">;
export const RANA = "partner-rana" as Id<"partnerEquity">;

/** The shape of convex/partnerEquity.ts `list`: the partner's own document, and what the server works out. */
export const partner = (more: Partial<Row> = {}): Row => ({
  _id: SAMI, _creationTime: NOW, orgId: "org-a", partnerName: "Sami", isDeleted: false, balanceMinor: 75_000_000, balanceStatus: "VERIFIED",
  transactionCount: 2, currency: "JOD", ...more,
}) as Row;
export const rana = (more: Partial<Row> = {}) => partner({ _id: RANA, partnerName: "Rana", balanceMinor: 40_000_000, transactionCount: 0, ...more });
/** The server's own answer for a balance it cannot prove (derivePartnerBalanceMinor). */
export const UNCERTAIN = { balanceMinor: null, balanceStatus: "UNAVAILABLE" } as const;
export const tx = (type: Tx["type"], amountMinor: number, day: number, more: Partial<Tx> = {}): Tx => ({
  _id: `${type}-${amountMinor}-${day}`, _creationTime: NOW, orgId: "org-a", partnerId: SAMI, type, amountMinor, currency: "JOD", paymentMethod: "CASH",
  occurredAt: december(day) + 9 * 3_600_000, actorId: "me", createdAt: NOW, ...more,
}) as Tx;
/** 70,000 on day one, 10,000 put in, 5,000 taken out. */
export const SAMI_MOVES = [tx("DRAW", 5_000_000, 20), tx("CONTRIBUTION", 10_000_000, 3, { paymentMethod: "BANK_TRANSFER", bankAccountId: MAIN, notes: "New lot" })];

export const START = Date.UTC(2026, 10, 9);
const NOVEMBER = Date.UTC(2026, 10, 1);
export const openingOf = (observationVersion = "v1", currency = "JOD") => ({
  actorId: "me" as Id<"users">,
  postedOpening: { id: "opening-1" as Id<"openingBalanceDrafts">, asOfDate: START, currency, observationVersion },
});
/** The seven parts are the server's own division. */
export const plan = (more: Partial<Plan> = {}, totalMinor = 7_000_000): Plan => ({
  _id: "plan-1", _creationTime: NOW, orgId: "org-a", openingDraftId: "opening-1", status: "PENDING_APPROVAL", currency: "JOD", totalMinor,
  supportingReference: "File 12", classificationAttestation: "CONSUMED_BEFORE_OPENING_NOT_PREPAID_NOT_CAPITAL",
  installments: managementInstallments(totalMinor, NOVEMBER), createdBy: "someone", createdAt: NOW, resetGeneration: 0, ...more,
}) as Plan;
/** As convex/openingManagementSettlement.ts `report`: a part counts once it was approved and its month has come, by the time asked about. */
export function report({ throughDate = NOW }: { throughDate?: number } = {}, approvedAt = START, totalMinor = 7_000_000): Report {
  const approvedIn = new Date(approvedAt);
  const installments = managementInstallments(totalMinor, NOVEMBER).map((row) => {
    const recognitionMonth = Math.max(row.effectiveMonth, Date.UTC(approvedIn.getUTCFullYear(), approvedIn.getUTCMonth(), 1));
    const counts = approvedAt <= throughDate && recognitionMonth <= throughDate;
    return { ...row, recognitionMonth, recognition: counts ? "RECOGNISED" as const : "SCHEDULED" as const };
  });
  const recognisedMinor = installments.reduce((sum, row) => sum + (row.recognition === "RECOGNISED" ? row.amountMinor : 0), 0);
  return {
    currency: "JOD", throughDate, openingDate: START, officialNetIncomeMinor: 9_500_000, recognisedMinor,
    managementProfitMinor: 9_500_000 - recognisedMinor, installments, basis: "NATIVE_GL_INCOME_STATEMENT", distributionAvailable: false,
  };
}

/** What the page asked for when it asked for more partners. */
export const loadMore = vi.fn<(count: number) => void>();
/** An answer that has more pages behind it. */
export const page = (rows: Row[], status: "CanLoadMore" | "LoadingMore") => ({ rows, status });

export async function convexReact() {
  const base = await cashReact();
  return {
    ...base,
    usePaginatedQuery: (ref: never, args: Record<string, unknown> | "skip") => {
      const answer = base.useQuery(ref, args) as Row[] | ReturnType<typeof page> | undefined;
      if (answer === undefined) return { results: [], status: "LoadingFirstPage", loadMore };
      return Array.isArray(answer) ? { results: answer, status: "Exhausted", loadMore } : { results: answer.rows, status: answer.status, loadMore };
    },
  };
}

/** A usual day: two partners whose shares are certain, a posted first day, and no old settlement. */
export function usualDay() {
  usualCashDay();
  loadMore.mockReset();
  Object.assign(server.answers, {
    [PARTNERS]: [partner(), rana()],
    [HISTORY]: ({ partnerId }: { partnerId?: string }) => (partnerId === SAMI ? SAMI_MOVES : []),
    [BANKS]: { banks: [{ _id: MAIN, name: "Main account", currency: "JOD" }], truncated: false },
    [CONTEXT]: openingOf(),
    [PLANS]: [],
    [REPORT]: (asked: { throughDate?: number }) => report(asked),
  });
  forget();
}
