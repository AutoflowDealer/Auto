/**
 * What several pages do with the answers of `useQueries`. Each page calls `useQueries` itself, with its reads written
 * out beside it: the contract-skew check cannot follow them into another function.
 */
import { useEffect } from "react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import type { Read } from "../front/useAccountingReads";

/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** Reports the first failure once. */
export function useReportedFailure(page: string, answers: Record<string, unknown>) {
  const failure = Object.values(answers).find((answer) => answer instanceof Error);
  useEffect(() => {
    if (failure) reportWidgetError(page, failure);
  }, [page, failure]);
}

/** One answer as the page reads it. `asked` is false for a read that this person, or this moment, does not need. */
export function answerOf<Answers, Name extends keyof Answers & string>(
  answers: Record<string, unknown>,
  name: Name,
  asked = true,
): Read<Answers[Name]> {
  if (!asked) return { state: "off" };
  const answer = answers[name];
  if (answer === undefined) return { state: "loading" };
  return answer instanceof Error ? { state: "failed" } : { state: "ready", data: answer as Answers[Name] };
}

/** Lets go of some reads, and asks for them again. */
export function askAgain<Name>(setLetGo: (names: readonly Name[]) => void, names: readonly Name[]) {
  setLetGo(names);
  setTimeout(() => setLetGo([]), LET_GO_MS);
}
