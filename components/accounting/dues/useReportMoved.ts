import { useEffect, useRef } from "react";

/** What is left on a debt as a list shows it: the figure, and its words. */
export type Left = Readonly<{ amount: number; words: string }>;
export const NOTHING_LEFT: Left = { amount: 0, words: "" };
/** Told that a debt moved on a list. `null`: it left the list, and why is not known. */
export type OnMoved = (id: string, now: Left | null) => void;

/**
 * A list tells the open window which of its debts moved since the list last showed them (SCRUM-1207). Each list is only
 * compared with itself: two reads may state one debt differently without anything having moved.
 * `shown` is null while there is no answer. `missing` is what it means that a debt left the list: undefined means
 * nothing. `about` is the question the list answers, and a list with a new question starts again.
 */
export function useReportMoved(onMoved: OnMoved, shown: ReadonlyMap<string, Left> | null, missing: Left | null | undefined, about = "") {
  const last = useRef({ about, shown: new Map<string, Left>() });
  useEffect(() => {
    if (!shown) return;
    const before = last.current.about === about ? last.current.shown : new Map<string, Left>();
    for (const [id, was] of before) {
      const now = shown.get(id) ?? missing;
      if (now !== undefined && now?.amount !== was.amount) onMoved(id, now);
    }
    // A debt that a partial answer left out is remembered: a later full answer may say that it is gone.
    last.current = { about, shown: new Map(missing === undefined ? [...before, ...shown] : shown) };
  });
}
