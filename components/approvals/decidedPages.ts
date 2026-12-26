import type { Decided, DecidedPage, Kind } from "./approvalItems";

/** What a page of the history is asked with: nothing for the newest, else where the page above it ends. */
export type Ask = Readonly<{ before?: number }>;
export const FIRST: readonly Ask[] = [{}];
/** `undefined` while it is on its way. */
export type Answer = DecidedPage | Error | undefined;
export type Asked = Readonly<{ ask: Ask; answer: Answer }>;

export const keyOfPage = ({ before }: Ask): string => `page${before ?? ""}`;
export const startOf = ({ before }: Ask): number => before ?? Infinity;

/**
 * Where a page ends: a time, `null` where the history ends, `undefined` while that is not known. A page that names no
 * older ones but lacks a kind has not shown that the history ends there.
 */
export function endOf(answer: Answer): number | null | undefined {
  if (answer === undefined || answer instanceof Error) return undefined;
  return answer.olderThan === null && answer.unreadKinds.length > 0 ? undefined : answer.olderThan;
}

/** Whether the last page says that older ones are left; `null` while it has not said. */
export function leftAfter(answer: Answer): "more" | "whole" | null {
  if (answer === undefined || answer instanceof Error) return null;
  return answer.olderThan === null ? "whole" : "more";
}

const rowsOf = (answer: Answer): readonly Decided[] =>
  answer === undefined || answer instanceof Error ? [] : answer.items;

/** How far back these pages go. */
function reachOf(pages: readonly Asked[]): number {
  const end = endOf(pages.at(-1)?.answer);
  if (typeof end === "number") return end;
  return Math.min(...pages.flatMap(({ answer }) => rowsOf(answer)).map(({ decidedAt }) => decidedAt));
}

/**
 * The pages to ask for now that these answers are here. A new decision moves the end of the page that holds it, so a
 * page is put into the gap under it; the pages below keep their place and their answers. One that its neighbours cover
 * is dropped. The last page reaches at least as far back as `shown`, and no further by itself.
 */
export function nextAsks(asks: readonly Ask[], pages: readonly Asked[], shown: readonly Asked[]): readonly Ask[] {
  const reach = reachOf(shown);
  const next: Ask[] = [];
  let at = 0;
  while (at < pages.length) {
    const { ask, answer } = pages[at];
    next.push(ask);
    const end = endOf(answer);
    if (end === null) break;
    let below = at + 1;
    if (end !== undefined) {
      while (below + 1 < pages.length && startOf(pages[below + 1].ask) >= end) below++;
      const reached = below < pages.length ? startOf(pages[below].ask) : reach;
      if (reached < end) next.push({ before: end });
    }
    at = below;
  }
  return next.length === asks.length && next.every((ask, index) => ask === asks[index]) ? asks : next;
}

/** Convex makes a new error at every look, so two errors count as the same answer. */
export const sameAnswer = (one: Answer, other: Answer): boolean =>
  one === other || (one instanceof Error && other instanceof Error);
export const samePages = (one: readonly Asked[], other: readonly Asked[]): boolean =>
  one.length === other.length &&
  one.every(({ ask, answer }, index) => ask === other[index].ask && sameAnswer(answer, other[index].answer));

/** What a page shows: its rows, and what it lacks. */
export type Shown = Readonly<{ items: readonly Decided[]; lacks: "nothing" | "everything" | readonly Kind[] }>;

export const rowOf = ({ kind, id }: Pick<Decided, "kind" | "id">): string => `${kind}:${id}`;

/** The server's own order (`newestFirst` in convex/approvalFeed.ts). */
const newestFirst = (one: Decided, other: Decided): number =>
  other.decidedAt - one.decidedAt || one.kind.localeCompare(other.kind) || one.id.localeCompare(other.id);

/**
 * Pages can overlap. A row stands on the last page that starts after it and could be read, so all rows are newest
 * first and each is there once. Where a page starts is always known; where it ends is not.
 */
export function contentsOf(pages: readonly Asked[]): Shown[] {
  const places = pages.map((): Decided[] => []);
  const seen = new Set<string>();
  for (const [index, { answer }] of pages.entries()) {
    for (const item of rowsOf(answer)) {
      if (seen.has(rowOf(item))) continue;
      seen.add(rowOf(item));
      const place = pages.findLastIndex(
        (page) => startOf(page.ask) > item.decidedAt && page.answer !== undefined && !(page.answer instanceof Error),
      );
      places[Math.max(place, index)].push(item);
    }
  }
  for (const items of places) items.sort(newestFirst);
  return pages.map(({ answer }, index): Shown => {
    if (answer === undefined || answer instanceof Error) return { items: [], lacks: "everything" };
    return { items: places[index], lacks: answer.unreadKinds.length > 0 ? answer.unreadKinds : "nothing" };
  });
}

/**
 * Whether a page of the screen now has a decision that the screen does not show. One that is only older than all
 * that is shown does not count.
 */
export function hasNewer(live: readonly Asked[], shown: readonly Asked[], retried: ReadonlySet<Ask>): boolean {
  const visibleRows = shown.flatMap(({ answer }) => rowsOf(answer));
  const known = new Set(visibleRows.map((item) => `${rowOf(item)}:${item.decidedAt}`));
  const reach = reachOf(shown);
  // A retry can fill an old gap. Only its decisions at or above the newest visible instant are news.
  const newest = visibleRows.reduce((at, item) => Math.max(at, item.decidedAt), -Infinity);
  return live
    .filter(({ ask }) => shown.some((page) => page.ask === ask))
    .some(({ ask, answer }) =>
      rowsOf(answer).some((item) =>
        item.decidedAt >= (retried.has(ask) ? Math.max(reach, newest) : reach) &&
        !known.has(`${rowOf(item)}:${item.decidedAt}`),
      ),
    );
}
