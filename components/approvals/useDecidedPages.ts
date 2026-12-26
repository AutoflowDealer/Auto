import { useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { api } from "@/convex/_generated/api";
import type { OrgId } from "./approvalItems";
import {
  contentsOf, endOf, FIRST, hasNewer, keyOfPage, leftAfter, nextAsks, sameAnswer, samePages, startOf,
  type Answer, type Ask, type Asked, type Shown,
} from "./decidedPages";

/** Convex keeps a failure while anything subscribes, so a page is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/** A page on the screen. One that lacks something can be asked again, alone; `asking` while that is on its way. */
export type HistoryPage = Shown & Readonly<{ key: string; asking: boolean; retry: () => void }>;

/**
 * The questions to put to the server. A page that is let go asks what the page beside it asks, which Convex runs
 * once, so that every other page keeps its place. The contract check follows a request map only when its list is
 * built in the same file and its keys are places; so when a page is put in, those under it are asked once more.
 */
function listed(asks: readonly Ask[], letGo: ReadonlySet<Ask>): readonly Ask[] {
  const active = asks.find((ask) => !letGo.has(ask));
  const pages: Ask[] = [];
  if (active) {
    for (const ask of asks) pages.push(letGo.has(ask) ? active : ask);
  }
  return pages;
}

/** The decided requests, newest first, in pages that each start where the page above ends. */
export function useDecidedPages(orgId: OrgId) {
  const [asks, setAsks] = useState(FIRST);
  const [letGo, setLetGo] = useState<ReadonlySet<Ask>>(() => new Set());
  const [kept, setKept] = useState<readonly Asked[]>([]);
  const [retried, setRetried] = useState<ReadonlySet<Ask>>(() => new Set());
  const pages = useMemo(() => listed(asks, letGo), [asks, letGo]);
  const queries = useMemo(
    (): RequestForQueries =>
      Object.fromEntries(
        pages.map((ask, index) => [`page${index}`, { query: api.approvalFeed.decided, args: { orgId, ...ask } }]),
      ),
    [orgId, pages],
  );
  const results: Record<string, Answer> = useQueries(queries);
  const live = asks.map((ask, index): Asked => ({ ask, answer: letGo.has(ask) ? undefined : results[`page${index}`] }));

  // Settled while rendering, as each answer decides what is asked next. What was on the screen stays there until
  // every page of the new list has answered; a page that failed has answered too, and says so in its place.
  const next = nextAsks(asks, live, kept);
  if (next !== asks) setAsks(next);
  const settled = next === asks && live.every(({ answer }) => answer !== undefined);
  if (settled && !samePages(kept, live)) setKept(live);
  if (settled && retried.size > 0) setRetried(new Set());
  const shown = settled ? live : kept;

  const failure = live.find(({ answer }) => answer instanceof Error)?.answer;
  const message = failure instanceof Error ? failure.message : undefined;
  useEffect(() => {
    if (message !== undefined) reportWidgetError("approvals-history", new Error(message));
  }, [message]);

  const askAgain = (ask: Ask) => {
    setRetried((now) => new Set(now).add(ask));
    setLetGo((now) => new Set(now).add(ask));
    setTimeout(() => setLetGo((now) => {
      const remaining = new Set(now);
      remaining.delete(ask);
      return remaining;
    }), LET_GO_MS);
  };
  const contents = contentsOf(shown);
  const answerNow = (ask: Ask) => live.find((page) => page.ask === ask)?.answer;
  const last = shown.at(-1)?.answer;
  const end = endOf(last);
  const reading = typeof end === "number" && !settled && asks.at(-1)?.before === end;
  return {
    pages: shown.map(({ ask, answer }, index): HistoryPage => ({
      ...contents[index],
      key: keyOfPage(ask),
      asking: contents[index].lacks !== "nothing" && !settled && !sameAnswer(answer, answerNow(ask)),
      retry: () => askAgain(ask),
    })),
    end: leftAfter(last),
    /** The name of the first page, or of the one that `older` asked for, until it is shown. */
    loading: shown.length === 0 || reading ? keyOfPage(asks[asks.length - 1]) : null,
    /** Newer decisions came, and are shown once the pages under them are read. */
    newer: !settled && hasNewer(live, shown, retried),
    /** Reads one page more, from where the last one on the screen ends. */
    older: () => {
      if (typeof end !== "number") return;
      setAsks((now) => (startOf(now[now.length - 1]) > end ? [...now, { before: end }] : now));
      return keyOfPage({ before: end });
    },
  };
}
