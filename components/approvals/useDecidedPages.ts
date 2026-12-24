import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { OrgId } from "./approvalItems";
import { endOf, FIRST, nextAsks, partsOf, type Answer, type Ask, type Part } from "./decidedPages";

/** Convex keeps a failure while anything subscribes, so a page is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** A page that lacks something can be asked again, alone. */
export type HistoryPart = Part & Readonly<{ retry: () => void }>;

/**
 * The questions to put to the server. A page that is let go asks what the page beside it asks, which Convex runs
 * once, so that every other page keeps its place. The contract check follows a request map only when its list is
 * built in the same file.
 */
function listed(asks: readonly Ask[], letGo: number | null): Ask[] {
  const out: Ask[] = [];
  for (const [index, ask] of asks.entries()) {
    const asked = index === letGo ? (asks[index - 1] ?? asks[index + 1]) : ask;
    if (asked) out.push(asked);
  }
  return out;
}

/** The decided requests, newest first, in pages that each start where the page above ends. */
export function useDecidedPages(orgId: OrgId) {
  const [asks, setAsks] = useState(FIRST);
  const [wanted, setWanted] = useState(1);
  const [letGo, setLetGo] = useState<number | null>(null);
  const pages = useMemo(() => listed(asks, letGo), [asks, letGo]);
  const queries = useMemo(
    (): RequestForQueries =>
      Object.fromEntries(
        pages.map((ask, index) => [`page${index}`, { query: api.approvalFeed.decided, args: { orgId, ...ask } }]),
      ),
    [orgId, pages],
  );
  const results: Record<string, Answer> = useQueries(queries);
  const answers = asks.map((_, index) => (index === letGo ? undefined : results[`page${index}`]));

  // Settled while rendering, as each answer decides what is asked next.
  const next = nextAsks(asks, answers, wanted);
  if (next !== asks) setAsks(next);

  const failure = answers.find((answer) => answer instanceof Error)?.message;
  useEffect(() => {
    if (failure !== undefined) reportWidgetError("approvals-history", new Error(failure));
  }, [failure]);

  const askAgain = (page: number) => {
    setLetGo(page);
    setTimeout(() => setLetGo((now) => (now === page ? null : now)), LET_GO_MS);
  };
  return {
    parts: partsOf(answers).map((part): HistoryPart => ({ ...part, retry: () => askAgain(part.page) })),
    end: endOf(answers),
    older: () => setWanted(asks.length + 1),
  };
}
