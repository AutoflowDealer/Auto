import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { OrgId } from "./approvalItems";
import {
  contentsOf, endOf, FIRST, keyOfPage, leftAfter, nextAsks, sameAnswer, samePages, startOf,
  type Answer, type Ask, type Asked, type Shown,
} from "./decidedPages";

/** Convex keeps a failure while anything subscribes, so a page is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** A page on the screen. One that lacks something can be asked again, alone; `asking` while that is on its way. */
export type HistoryPage = Shown & Readonly<{ key: string; asking: boolean; retry: () => void }>;

/** The decided requests, newest first, in pages that each start where the page above ends. */
export function useDecidedPages(orgId: OrgId) {
  const [asks, setAsks] = useState(FIRST);
  const [letGo, setLetGo] = useState<Ask | null>(null);
  const [kept, setKept] = useState<readonly Asked[]>([]);
  // Each page has the name of its cursor, so that Convex holds on to it when another one is added or dropped. The
  // contract check follows a request map only when its list is built in the same file.
  const queries = useMemo(
    (): RequestForQueries =>
      Object.fromEntries(
        asks
          .filter((ask) => ask !== letGo)
          .map((ask) => [keyOfPage(ask), { query: api.approvalFeed.decided, args: { orgId, ...ask } }]),
      ),
    [orgId, asks, letGo],
  );
  const results: Record<string, Answer> = useQueries(queries);
  const live = asks.map((ask): Asked => ({ ask, answer: results[keyOfPage(ask)] }));

  // Settled while rendering, as each answer decides what is asked next. What was on the screen stays there until
  // every page of the new list has answered; a page that failed has answered too, and says so in its place.
  const next = nextAsks(asks, live, kept);
  if (next !== asks) setAsks(next);
  const settled = next === asks && live.every(({ answer }) => answer !== undefined);
  if (settled && !samePages(kept, live)) setKept(live);
  const shown = settled ? live : kept;

  const failure = live.find(({ answer }) => answer instanceof Error)?.answer;
  const message = failure instanceof Error ? failure.message : undefined;
  useEffect(() => {
    if (message !== undefined) reportWidgetError("approvals-history", new Error(message));
  }, [message]);

  const askAgain = (ask: Ask) => {
    setLetGo(ask);
    setTimeout(() => setLetGo((now) => (now === ask ? null : now)), LET_GO_MS);
  };
  const contents = contentsOf(shown);
  const last = shown.at(-1)?.answer;
  const end = endOf(last);
  const reading = typeof end === "number" && !settled && asks.at(-1)?.before === end;
  return {
    pages: shown.map(({ ask, answer }, index): HistoryPage => ({
      ...contents[index],
      key: keyOfPage(ask),
      asking: contents[index].lacks !== "nothing" && !settled && !sameAnswer(answer, results[keyOfPage(ask)]),
      retry: () => askAgain(ask),
    })),
    end: leftAfter(last),
    /** The name of the first page, or of the one that `older` asked for, until it is shown. */
    loading: shown.length === 0 || reading ? keyOfPage(asks[asks.length - 1]) : null,
    /** Reads one page more, from where the last one on the screen ends. */
    older: () => {
      if (typeof end !== "number") return;
      setAsks((now) => (startOf(now[now.length - 1]) > end ? [...now, { before: end }] : now));
    },
  };
}
