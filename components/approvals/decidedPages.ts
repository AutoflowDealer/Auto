import type { Decided, DecidedPage, Kind } from "./approvalItems";

/** What a page of the history is asked with: nothing for the newest, else where the page above it ends. */
export type Ask = Readonly<{ before?: number }>;
export const FIRST: readonly Ask[] = [{}];
/** `undefined` while it is on its way. */
export type Answer = DecidedPage | Error | undefined;

/**
 * The pages to ask for now that these answers are here. The cursor is a plain time, so each page starts where the
 * page above it ends: one new answer moves all of them, and no row falls between two pages. The pages under one
 * that has not said where it ends stay as they are until it does.
 */
export function nextAsks(asks: readonly Ask[], answers: readonly Answer[], wanted: number): readonly Ask[] {
  const next: Ask[] = [];
  let before: number | undefined;
  for (let index = 0; index < wanted; index++) {
    const ask = asks[index];
    const stays = ask !== undefined && ask.before === before;
    next.push(stays ? ask : { before });
    const answer = stays ? answers[index] : undefined;
    if (answer === undefined || answer instanceof Error) {
      next.push(...asks.slice(index + 1));
      break;
    }
    if (answer.olderThan === null) break;
    before = answer.olderThan;
  }
  return next.length === asks.length && next.every((ask, index) => ask === asks[index]) ? asks : next;
}

/** What stands under each other in the history. `page` is the one that `retry` asks again. */
export type Part =
  | Readonly<{ kind: "items"; page: number; items: readonly Decided[] }>
  | Readonly<{ kind: "loading"; page: number }>
  | Readonly<{ kind: "failed"; page: number }>
  | Readonly<{ kind: "unread"; page: number; kinds: readonly Kind[] }>;

export const rowOf = ({ kind, id }: Pick<Decided, "kind" | "id">): string => `${kind}:${id}`;

/** While pages move to new cursors two of them can hold one row, which is then shown where it comes first. */
export function partsOf(answers: readonly Answer[]): Part[] {
  const seen = new Set<string>();
  return answers.flatMap((answer, page): Part[] => {
    if (answer === undefined) return [{ kind: "loading", page }];
    if (answer instanceof Error) return [{ kind: "failed", page }];
    const items = answer.items.filter((item) => !seen.has(rowOf(item)));
    for (const item of items) seen.add(rowOf(item));
    const parts: Part[] = [];
    if (items.length > 0) parts.push({ kind: "items", page, items });
    if (answer.unreadKinds.length > 0) parts.push({ kind: "unread", page, kinds: answer.unreadKinds });
    return parts;
  });
}

/** Whether the last page says that older ones are left; `null` while it has not said. */
export function endOf(answers: readonly Answer[]): "more" | "whole" | null {
  const last = answers.at(-1);
  if (last === undefined || last instanceof Error) return null;
  return last.olderThan === null ? "whole" : "more";
}
