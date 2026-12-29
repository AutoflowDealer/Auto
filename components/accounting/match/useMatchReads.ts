import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Read } from "../front/useAccountingReads";
import { answerOf, askAgain, useReportedFailure } from "../page/answers";

type Answers = {
  /** The one account that statements are matched on, or null. */
  chosen: FunctionReturnType<typeof api.bankAccounts.getBookBalance>;
  /** Every line of its statements, whatever became of it. */
  lines: FunctionReturnType<typeof api.bankReconciliation.listStatementLines>;
  /** What the server found among our movements for each line that is left. */
  found: FunctionReturnType<typeof api.bankReconciliation.suggestMatches>;
  /** The refund behind one returned transfer, once its window is open. */
  refund: FunctionReturnType<typeof api.openingRefundReturns.archivedRefundRecovery>;
};
type ReadName = keyof Answers;
export type MatchReads = { readonly [Name in ReadName]: Read<Answers[Name]> };
export type StatementLine = Answers["lines"][number];
export type Candidate = Answers["found"][number]["candidates"][number];

/** Which account statements are matched on. The rest is asked for only once it is known. */
export function useChosenBank(orgId: Id<"organizations">) {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(letGo.includes("chosen") ? {} : { chosen: { query: api.bankAccounts.getBookBalance, args: { orgId } } }),
    }),
    [orgId, letGo],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-match", answers);
  return { chosen: answerOf<Answers, "chosen">(answers, "chosen"), askChosen: () => askAgain(setLetGo, ["chosen"]) };
}

/** The statement of one bank, what was found for it, and one refund while its window is open. */
export function useStatement(orgId: Id<"organizations">, bankAccountId: Id<"bankAccounts"> | null, refundOf: Id<"bankStatementLines"> | null) {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(bankAccountId && !letGo.includes("lines")
        ? { lines: { query: api.bankReconciliation.listStatementLines, args: { orgId, bankAccountId } } }
        : {}),
      ...(bankAccountId && !letGo.includes("found")
        ? { found: { query: api.bankReconciliation.suggestMatches, args: { orgId, bankAccountId } } }
        : {}),
      ...(refundOf && !letGo.includes("refund")
        ? { refund: { query: api.openingRefundReturns.archivedRefundRecovery, args: { orgId, statementLineId: refundOf } } }
        : {}),
    }),
    [orgId, bankAccountId, refundOf, letGo],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-match", answers);
  return {
    lines: answerOf<Answers, "lines">(answers, "lines", bankAccountId !== null),
    found: answerOf<Answers, "found">(answers, "found", bankAccountId !== null),
    refund: answerOf<Answers, "refund">(answers, "refund", refundOf !== null),
    askAgain: (names: readonly ReadName[]) => askAgain(setLetGo, names),
  };
}
