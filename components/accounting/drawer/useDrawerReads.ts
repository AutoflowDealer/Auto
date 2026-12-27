import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Read } from "../front/useAccountingReads";
import { answerOf, askAgain, useReportedFailure } from "../page/answers";

type Answers = {
  /** The latest boxes, newest first. */
  sessions: FunctionReturnType<typeof api.cashDrawer.list>;
  /** What went in and out of the box this page follows. */
  moves: FunctionReturnType<typeof api.cashDrawer.listMovements>;
  /** The banks that the counted cash can go into. */
  banks: FunctionReturnType<typeof api.cashDrawer.listDepositBankOptions>;
};
export type ReadName = keyof Answers;
export type DrawerReads = { readonly [Name in ReadName]: Read<Answers[Name]> };
export type Session = Answers["sessions"][number];
export type Movement = Answers["moves"][number];

/** The boxes themselves. `useQueries` hands a failure back where `useQuery` throws it, so one that fails marks only its own part. */
export function useSessions(orgId: Id<"organizations">) {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(letGo.includes("sessions") ? {} : { sessions: { query: api.cashDrawer.list, args: { orgId } } }),
    }),
    [orgId, letGo],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-drawer", answers);
  return { sessions: answerOf<Answers, "sessions">(answers, "sessions"), askAgain: () => askAgain(setLetGo, ["sessions"]) };
}

/** What went in and out of one box, and the banks for one whose approval is open. Neither is asked for without a box. */
export function useSessionReads(orgId: Id<"organizations">, movesOf: Id<"cashDrawerSessions"> | null, banksFor: Id<"cashDrawerSessions"> | null) {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(movesOf && !letGo.includes("moves") ? { moves: { query: api.cashDrawer.listMovements, args: { orgId, sessionId: movesOf } } } : {}),
      ...(banksFor && !letGo.includes("banks") ? { banks: { query: api.cashDrawer.listDepositBankOptions, args: { orgId, sessionId: banksFor } } } : {}),
    }),
    [orgId, movesOf, banksFor, letGo],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-drawer", answers);
  return {
    moves: answerOf<Answers, "moves">(answers, "moves", movesOf !== null),
    banks: answerOf<Answers, "banks">(answers, "banks", banksFor !== null),
    askAgain: (names: readonly ReadName[]) => askAgain(setLetGo, names),
  };
}
