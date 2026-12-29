import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Read } from "../front/useAccountingReads";
import { answerOf, askAgain, useReportedFailure } from "../page/answers";

type Answers = {
  /** Every cost paid in advance, newest first and never cut short. */
  schedules: FunctionReturnType<typeof api.prepaidExpenses.listSchedules>;
  /** Every correction that waits for a decision. */
  requests: FunctionReturnType<typeof api.prepaidExpenses.listPendingCorrectionRequests>;
  /** What is left of these costs, beside the balance of their account in the books. */
  books: FunctionReturnType<typeof api.accountingReports.prepaidExpensesReconciliation>;
};
export type ReadName = keyof Answers;
export type PrepaidReads = { readonly [Name in ReadName]: Read<Answers[Name]> };
export type Schedule = Answers["schedules"][number];
export type Request = Answers["requests"][number];
export type Books = Answers["books"];

type Front = { reads: PrepaidReads; askAgain: (names: readonly ReadName[]) => void };

/** The page's reads. `useQueries` hands a failure back where `useQuery` throws it, so one that fails marks only its own part. */
export function usePrepaidReads(orgId: Id<"organizations">, managesFinance: boolean): Front {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo((): RequestForQueries => {
    const asks = (name: ReadName) => !letGo.includes(name);
    return {
      ...(asks("schedules") ? { schedules: { query: api.prepaidExpenses.listSchedules, args: { orgId } } } : {}),
      // Asked for only by someone who may decide them.
      ...(managesFinance && asks("requests") ? { requests: { query: api.prepaidExpenses.listPendingCorrectionRequests, args: { orgId } } } : {}),
      ...(asks("books") ? { books: { query: api.accountingReports.prepaidExpensesReconciliation, args: { orgId } } } : {}),
    };
  }, [orgId, managesFinance, letGo]);
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-prepaid", answers);
  const read = <Name extends ReadName>(name: Name, allowed = true) => answerOf<Answers, Name>(answers, name, allowed);
  return {
    reads: { schedules: read("schedules"), requests: read("requests", managesFinance), books: read("books") },
    askAgain: (names) => askAgain(setLetGo, names),
  };
}
