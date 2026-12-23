import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { askAgain, FIRST, nextAsks, readOlder, type Answer, type Ask, type OlderRead } from "./olderPages";
import type { Scope } from "./quoteWords";

const ROWS = 20;

const sameRead = (a: OlderRead, b: OlderRead) =>
  a.state === b.state && a.rows.length === b.rows.length && a.rows.every((row, index) => row === b.rows[index]);

/** The contract check follows a request map only when its list is built in the same file. */
function listed(asks: readonly Ask[]): Ask[] {
  const out: Ask[] = [];
  for (const ask of asks) out.push(ask);
  return out;
}

/** Older quotes, newest first, for one scope: another scope is another component (`key`). */
export function useOlderQuotes(orgId: Id<"organizations">, scope: Scope) {
  const [asks, setAsks] = useState(FIRST);
  const [wanted, setWanted] = useState(ROWS);
  const [held, setHeld] = useState<OlderRead | null>(null);
  const pages = useMemo(() => listed(asks), [asks]);
  const queries = useMemo(
    (): RequestForQueries =>
      Object.fromEntries(
        pages.map((ask, index) => [
          `page${index}`,
          {
            query: api.quoteBoard.older,
            args: {
              orgId,
              mine: scope === "mine" ? true : undefined,
              paginationOpts: { cursor: ask.cursor, numItems: ask.size },
            },
          },
        ]),
      ),
    [orgId, scope, pages],
  );
  const results: Record<string, Answer> = useQueries(queries);
  const answers = asks.map((_, index) => results[`page${index}`]);

  // Settled while rendering, as each answer decides what is asked next.
  const next = nextAsks(asks, answers, wanted);
  if (next !== asks) setAsks(next);

  const read = readOlder(asks, answers);
  const settled = read.state !== "loading" && next === asks;
  if (settled && !(held && sameRead(held, read))) setHeld(read);
  // Pages being asked for again do not take away rows that were already on screen.
  const { rows, currency } = !settled && held && held.rows.length > read.rows.length ? held : read;
  return {
    rows,
    currency,
    state: settled ? read.state : ("loading" as const),
    more: () => setWanted(rows.length + ROWS),
    retry: () => setAsks(askAgain(asks)),
  };
}
