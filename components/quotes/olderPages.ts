import type { OlderPage, OlderQuote } from "./quoteWords";

/**
 * The older quotes, a page at a time. `quoteBoard.older` answers `complete: false` with the caller's
 * own cursor when it could not finish a page, and `usePaginatedQuery` cannot ask again from the same
 * place, so the pages are asked for here: each ask is a cursor and a size.
 */
export type Ask = Readonly<{ cursor: string | null; size: number }>;
export type Answer = OlderPage | Error | undefined;

export const PAGE = 25;
export const FIRST: readonly Ask[] = [{ cursor: null, size: PAGE }];

const same = (a: readonly Ask[], b: readonly Ask[]) =>
  a.length === b.length && a.every((ask, index) => ask.cursor === b[index].cursor && ask.size === b[index].size);

/**
 * What to ask for once these answers are here: a page cut short is asked for again, smaller, from the
 * same place; later pages follow the cursor before them, which moves when the quotes do; and one page
 * more is asked for while `wanted` rows are not reached. Returns `asks` itself when nothing changes.
 */
export function nextAsks(asks: readonly Ask[], answers: readonly Answer[], wanted: number): readonly Ask[] {
  const next: Ask[] = [];
  let rows = 0;
  let from: string | null = null;
  for (let index = 0; ; index++) {
    const ask: Ask | undefined = asks[index];
    if (!ask) {
      if (rows >= wanted) break;
      next.push({ cursor: from, size: Math.min(PAGE, (next.at(-1)?.size ?? PAGE) * 2) });
      break;
    }
    if (ask.cursor !== from) {
      // The page before it now ends elsewhere, so what followed it is another page.
      next.push({ cursor: from, size: ask.size });
      break;
    }
    const answer = answers[index];
    if (answer === undefined) {
      // The rest stays asked for until this page says where it ends.
      next.push(...asks.slice(index));
      break;
    }
    if (answer instanceof Error || (!answer.complete && ask.size === 1)) {
      next.push(ask);
      break;
    }
    if (!answer.complete) {
      next.push({ cursor: ask.cursor, size: Math.max(1, Math.floor(ask.size / 4)) });
      break;
    }
    next.push(ask);
    rows += answer.page.length;
    if (answer.isDone || answer.continueCursor === null) break;
    from = answer.continueCursor;
  }
  return same(asks, next) ? asks : next;
}

/** The last ask, changed so that asking again is a new question. */
export const askAgain = (asks: readonly Ask[]): readonly Ask[] =>
  asks.map((ask, index) => (index < asks.length - 1 ? ask : { ...ask, size: ask.size > 1 ? ask.size - 1 : 2 }));

export type OlderRead = {
  rows: OlderQuote[];
  currency: string | null;
  /** Everything was read; failed: the rest could not be; loading: an answer is on its way. */
  state: "loading" | "failed" | "more" | "done";
};

/** The rows the answers hold, each quote once: a page that moved may repeat one for a moment. */
export function readOlder(asks: readonly Ask[], answers: readonly Answer[]): OlderRead {
  const rows = new Map<string, OlderQuote>();
  let currency: string | null = null;
  let state: OlderRead["state"] = "more";
  asks.forEach((ask, index) => {
    const answer = answers[index];
    const last = index === asks.length - 1;
    if (answer === undefined || answer instanceof Error) {
      if (last || answer instanceof Error) state = answer ? "failed" : "loading";
      return;
    }
    currency = answer.currency;
    for (const row of answer.page) rows.set(row.quoteId, rows.get(row.quoteId) ?? row);
    if (!last) return;
    if (!answer.complete) state = ask.size === 1 ? "failed" : "loading";
    else state = answer.isDone ? "done" : "more";
  });
  return { rows: [...rows.values()], currency, state };
}
