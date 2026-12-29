/** A synthetic bank statement and what was found for its lines, on the server of the cash page. Test-only. */
import type { Id } from "@/convex/_generated/dataModel";
import { ACCOUNTANT, december, MAIN, NOW, server, usualDay } from "../../cash/__fixtures__/cashServer";
import type { Candidate, StatementLine } from "../useMatchReads";

export const CHOSEN = "bankAccounts:getBookBalance";
export const LINES = "bankReconciliation:listStatementLines";
export const FOUND = "bankReconciliation:suggestMatches";
export const REFUND = "openingRefundReturns:archivedRefundRecovery";
export const UPLOAD = "bankReconciliation:uploadStatementLines";
export const MATCH = "bankReconciliation:confirmMatch";
export const SKIP = "bankReconciliation:ignoreLine";
export const UNDO = "bankReconciliation:unmatch";

/** Records money, and approves refunds. */
export const RETURNS = [...ACCOUNTANT, "approve:requests"];

/** The bank that statements are matched on. */
export const chosen = (more: Record<string, unknown> = {}) => ({
  bankAccountId: MAIN, name: "Main account", currency: "JOD", asOf: NOW, balanceMinor: 6_120_500, status: "OK", ...more,
});
export const line = (id: string, amountMinor: number, more: Partial<StatementLine> | Record<string, unknown> = {}): StatementLine => ({
  _id: id, _creationTime: NOW, orgId: "org-a", bankAccountId: MAIN, statementDate: december(20), description: `Line ${id}`, amountMinor,
  status: "UNMATCHED", importBatchId: "batch", createdAt: NOW, createdBy: "me", ...more,
}) as StatementLine;
export const ours = (id: string, memo: string, day = 19): Candidate => ({
  journalLineId: id as Id<"journalLines">, accountingDate: december(day), amountMinor: 0, memo, score: 5,
}) as Candidate;
/**
 * What was found for one line, as `suggestMatches` in convex/bankReconciliation.ts answers it: the nearest day first,
 * five at most, and the first one suggested when no other is as near.
 */
export function found({ _id, statementDate, description, amountMinor }: StatementLine, ...all: Candidate[]) {
  const away = ({ accountingDate }: Candidate) => Math.abs(accountingDate - statementDate);
  const near = [...all].sort((a, b) => away(a) - away(b));
  const [first, second] = near;
  return {
    statementLineId: _id, statementDate, description, amountMinor,
    candidates: near.slice(0, 5),
    suggestedJournalLineId: first && (!second || away(first) < away(second)) ? first.journalLineId : undefined,
  };
}

export const RENT = line("rent", -350_000, { description: "Transfer out 7731" });
export const DEPOSIT = line("deposit", 1_500_000, { description: "Cash deposit" });
export const FEE = line("fee", -2_500, { description: "Account fee" });
export const DONE = line("done", 90_000, { description: "Card sales", status: "MATCHED", matchedJournalLineId: "j-9" });
export const LEFT_OUT = line("other", -1_000, { description: "Stamp", status: "IGNORED", ignoreReason: "Not ours" });

/** Three lines left, of which one has one movement of ours, one has two and one has none; one matched and one skipped. */
export function usualStatement() {
  usualDay();
  server.answers = {
    ...server.answers,
    [CHOSEN]: chosen(),
    [LINES]: [RENT, DEPOSIT, FEE, DONE, LEFT_OUT],
    [FOUND]: [found(RENT, ours("j-1", "Showroom rent")), found(DEPOSIT, ours("j-2", "Sale of a car"), ours("j-3", "", 21)), found(FEE)],
    [REFUND]: null,
  };
}
