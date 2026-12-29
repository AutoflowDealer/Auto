import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Read } from "../front/useAccountingReads";
import { answerOf, askAgain, useReportedFailure } from "../page/answers";

type Settlement = typeof api.openingManagementSettlement;
type Answers = {
  context: FunctionReturnType<Settlement["context"]>;
  plans: FunctionReturnType<Settlement["list"]>;
};
type ReadName = keyof Answers;
export type Plan = Answers["plans"][number];
export type Opening = NonNullable<Answers["context"]["postedOpening"]>;
export type SettlementReads = { [Name in ReadName]: Read<Answers[Name]> };

/** The posted first day, who is looking, and the old settlements. */
export function useSettlementReads(orgId: Id<"organizations">): { reads: SettlementReads; retry: () => void } {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo((): RequestForQueries => {
    const asks = (name: ReadName) => !letGo.includes(name);
    return {
      ...(asks("context") ? { context: { query: api.openingManagementSettlement.context, args: { orgId } } } : {}),
      ...(asks("plans") ? { plans: { query: api.openingManagementSettlement.list, args: { orgId } } } : {}),
    };
  }, [orgId, letGo]);
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-partners-settlement", answers);
  const reads: SettlementReads = { context: answerOf<Answers, "context">(answers, "context"), plans: answerOf<Answers, "plans">(answers, "plans") };
  const failed = (["context", "plans"] as const).filter((name) => reads[name].state === "failed");
  // Only what failed is asked again, so a waiting settlement stays on the page while we find out who is looking.
  return { reads, retry: () => askAgain(setLetGo, failed) };
}

/** The one settlement that counts. The server keeps one at most: a refused one leaves room for another. */
export const activePlan = (plans: readonly Plan[]) => plans.find(({ status }) => status !== "REJECTED") ?? null;
